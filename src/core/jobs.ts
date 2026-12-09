// Runs engine steps as child processes, one at a time per project, and keeps their status and recent output.
import { spawn } from "node:child_process";
import path from "node:path";
import { ROOT } from "../paths.js";
import { readScript, syncScript, workDir } from "./config.js";
import type { Settings } from "./db.js";
import { envWithKeys } from "./keys.js";
import { isTracked, stepInputs, TRACKED, type StepStatus, type TrackedStep } from "./versions.js";

/** What the dashboard and agents can run. Each maps to one engine script and its arguments. */
export const STEPS = {
  build: { label: "Build the app", script: "app", needsScript: false },
  preview: { label: "Show the script", script: "script", needsScript: true },
  voice: { label: "Make the voice", script: "tts", needsScript: true },
  record: { label: "Record", script: "record", needsScript: true },
  render: { label: "Render", script: "render", needsScript: true },
  qa: { label: "Check stills", script: "qa", needsScript: true },
  snapshot: { label: "Outline a page", script: "snapshot", needsScript: false },
  browser: { label: "Download the built-in recorder", script: "browser-download", needsScript: false },
  make: { label: "Update video", script: "", needsScript: true }, // runs only the out-of-date steps, in order
} as const;

export type StepName = keyof typeof STEPS;
export type JobState = "running" | "done" | "failed";

export type Job = {
  readonly id: string;
  readonly step: StepName;
  state: JobState;
  exitCode: number | null;
  readonly startedAt: number;
  endedAt: number | null;
  /** Last LOG_LINES lines of stdout and stderr. */
  readonly log: string[];
};

export const isStep = (name: unknown): name is StepName => typeof name === "string" && Object.hasOwn(STEPS, name);

const LOG_LINES = 400;
const ANSI = /\x1b\[[0-9;]*m/g; // terminal colours from Remotion's output

const PROGRESS = /\d+\/\d+|\d+(\.\d+)?%/;
// Two lines are the same progress report when they differ only in their numbers.
const progressKey = (line: string) => (PROGRESS.test(line) ? line.replace(/\d+(\.\d+)?/g, "#") : null);

/** Adds output lines to a log. A progress line ("Rendered 41/463") replaces the previous one of its kind, so it never floods the log. */
export function appendLog(log: string[], text: string, max = LOG_LINES): void {
  for (const line of text.replace(ANSI, "").split(/\r\n|\r|\n/)) {
    if (!line.trim()) continue;
    const key = progressKey(line);
    if (key !== null && log.length && progressKey(log[log.length - 1]) === key) log[log.length - 1] = line;
    else log.push(line);
  }
  if (log.length > max) log.splice(0, log.length - max);
}

/** One stage of a render as Remotion reports it: "Rendering frames ━━━ 41/463 3s remaining", "Encoding video ━━━ 40/463". */
export type ProgressStage = { readonly label: string; readonly fraction: number; readonly frames: string | null; readonly remaining: string | null };
/** percent: of the whole export, from the slowest stage so far. */
export type JobProgress = { readonly percent: number; readonly stages: ProgressStage[] };

// "1m 3s remaining" (Remotion now), "time remaining: 7s" (older Remotion).
const REMAINING = /(\d+[hms](?:\s*\d+[hms])*)\s+remaining|time remaining:\s*(\d+[hms](?:\s*\d+[hms])*)/;
// Frames rendered, then encoded. Remotion words the line differently by version and terminal, so the label is fixed.
const STAGES = [
  ["Rendering frames", /^Render(ing|ed)\b/],
  ["Encoding video", /^(Encod|Mux)(ing|ed)\b/],
] as const;

/** A render's progress from its log: the newest line of each stage, frames rendered and encoded. Null before any. */
export function progressOf(log: readonly string[]): JobProgress | null {
  const stages: ProgressStage[] = [];
  for (const [label, pattern] of STAGES) {
    const line = log.findLast((l) => pattern.test(l.trim()))?.trim();
    if (!line) continue;
    const count = /(\d+)\s*\/\s*(\d+)/.exec(line);
    const finished = !count && /^(Rendered|Encoded|Muxed)\b/.test(line); // "Rendered frames ━━━ 4521ms"
    if (!count && !finished) continue;
    const [done, total] = count ? [Number(count[1]), Number(count[2])] : [1, 1];
    stages.push({
      label,
      fraction: total ? Math.min(1, done / total) : 0,
      frames: count ? `${done}/${total}` : null,
      remaining: REMAINING.exec(line)?.slice(1).find(Boolean) ?? null,
    });
  }
  if (!stages.length) return null;
  return { percent: Math.floor(100 * Math.min(...stages.map((s) => s.fraction))), stages };
}

/** force: run a tracked step even when it is up to date. */
export type StepArgs = { readonly aspect?: string; readonly page?: string; readonly force?: boolean };

function argsFor(step: StepName, project: string, extra: StepArgs): string[] {
  if (step === "build") return ["build", project];
  if (step === "snapshot") return [project, extra.aspect ?? "16:9", (extra.page ?? "").replace(/^\/+/, "")];
  if (step === "browser") return [];
  return [workDir(project)];
}

export class JobRunner {
  private readonly jobs = new Map<string, Job>();
  private count = 0;

  /**
   * settings(), browser() and status() are read at each start, so the latest dashboard choices apply.
   * status() says which tracked steps are up to date. finished() gets every job that ends, with what a tracked step
   * ran with (null for the others).
   */
  constructor(
    private readonly project: string,
    private readonly settings: () => Settings,
    private readonly browser: () => string | null,
    private readonly status: () => Record<TrackedStep, StepStatus>,
    private readonly finished: (job: Job, inputs: Settings | null) => void = () => {},
  ) {}

  list(): Job[] {
    return [...this.jobs.values()].sort((a, b) => b.startedAt - a.startedAt);
  }

  get(id: string): Job | undefined {
    return this.jobs.get(id);
  }

  running(): Job | undefined {
    return this.list().find((j) => j.state === "running");
  }

  /**
   * Starts a step. An up-to-date tracked step is not run again unless extra.force. Throws when another step is still
   * running or the step needs a script that does not exist yet.
   */
  start(step: StepName, extra: StepArgs = {}): Job {
    const busy = this.running();
    if (busy) throw new Error(`"${STEPS[busy.step].label}" is still running. Wait for it to finish.`);
    if (step === "make") return this.make();
    return this.launch(step, extra).job;
  }

  private newJob(step: StepName): Job {
    const job: Job = { id: `${Date.now().toString(36)}-${++this.count}`, step, state: "running", exitCode: null, startedAt: Date.now(), endedAt: null, log: [] };
    this.jobs.set(job.id, job);
    return job;
  }

  /** Starts one step's process; done resolves when it has ended. Output also goes to mirror (make's log). */
  private launch(step: StepName, extra: StepArgs, mirror?: string[]): { job: Job; done: Promise<Job> } {
    if (STEPS[step].needsScript) syncScript(this.project, this.settings());
    const status = isTracked(step) ? this.status()[step] : undefined;
    const job = this.newJob(step);
    const say = (text: string) => {
      appendLog(job.log, text);
      if (mirror) appendLog(mirror, text);
    };
    if (status?.state === "ok" && !extra.force) {
      say(`✓ ${STEPS[step].label}: already up to date, nothing to do`);
      Object.assign(job, { state: "done", exitCode: 0, endedAt: Date.now() });
      return { job, done: Promise.resolve(job) };
    }
    const video = readScript(this.project);
    const inputs = isTracked(step) && (step === "build" || video) ? stepInputs(step, video ?? {}, workDir(this.project)) : null;
    // A stale recording is recorded again only from the first step that changed.
    const from = step === "record" && status?.state === "stale" && status.from ? [`--from=${status.from + 1}`] : [];
    let ended: (job: Job) => void = () => {};
    const done = new Promise<Job>((resolve) => (ended = resolve));
    const finish = (code: number | null) => {
      if (job.endedAt) return;
      job.exitCode = code;
      job.state = code === 0 ? "done" : "failed";
      job.endedAt = Date.now();
      this.finished(job, inputs);
      ended(job);
    };
    const script = path.join(ROOT, "dist", "engine", `${STEPS[step].script}.js`);
    const env = { ...envWithKeys((this.settings().voice as { key?: string } | null)?.key), FORCE_COLOR: "0", WALKLAB_BROWSER: this.browser() ?? "" };
    // cwd is the package root: Remotion keeps its downloaded browser next to the nearest package.json.
    const child = spawn(process.execPath, [script, ...argsFor(step, this.project, extra), ...from], { cwd: ROOT, env, windowsHide: true });
    const push = (chunk: Buffer) => say(chunk.toString("utf8"));
    child.stdout.on("data", push);
    child.stderr.on("data", push);
    child.on("error", (err) => {
      say(`✗ ${err.message}`);
      finish(1);
    });
    child.on("close", finish);
    return { job, done };
  }

  /** Runs the out-of-date steps in order (build, voice, record, render) and skips the rest. Each step gets its own job too. */
  private make(): Job {
    syncScript(this.project, this.settings());
    const job = this.newJob("make");
    const end = (code: number) => Object.assign(job, { state: code === 0 ? "done" : "failed", exitCode: code, endedAt: Date.now() });
    void (async () => {
      for (const step of TRACKED) {
        const label = STEPS[step].label;
        if (step === "voice" && (this.settings().voice as { provider?: string } | null)?.provider === "none") {
          appendLog(job.log, `– ${label}: voice is off, skipped`);
          continue;
        }
        const st = this.status()[step]; // read again after each step: a new voice can make the recording too short
        if (st.state === "ok") {
          appendLog(job.log, `✓ ${label}: up to date, skipped`);
          continue;
        }
        appendLog(job.log, `▶ ${label}${st.changed.length ? ` (changed: ${st.changed.join(", ")})` : ""}`);
        const ran = await this.launch(step, {}, job.log).done;
        if (ran.state !== "done") {
          appendLog(job.log, `✗ ${label} failed, so the steps after it did not run`);
          return end(1);
        }
      }
      appendLog(job.log, "✓ The video is up to date");
      end(0);
    })().catch((err: Error) => {
      appendLog(job.log, `✗ ${err.message}`);
      end(1);
    });
    return job;
  }
}
