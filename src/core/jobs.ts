// Runs engine steps as child processes, one at a time per project, and keeps their status and recent output.
import { spawn } from "node:child_process";
import path from "node:path";
import { ROOT } from "../paths.js";
import { syncScript, workDir } from "./config.js";
import type { Settings } from "./db.js";
import { envWithKeys } from "./keys.js";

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

export type SnapshotArgs = { readonly aspect?: string; readonly page?: string };

function argsFor(step: StepName, project: string, extra: SnapshotArgs): string[] {
  if (step === "build") return ["build", project];
  if (step === "snapshot") return [project, extra.aspect ?? "16:9", (extra.page ?? "").replace(/^\/+/, "")];
  if (step === "browser") return [];
  return [workDir(project)];
}

export class JobRunner {
  private readonly jobs = new Map<string, Job>();
  private count = 0;

  /** settings() and browser() are read at each start, so the latest dashboard choices apply. */
  constructor(
    private readonly project: string,
    private readonly settings: () => Settings,
    private readonly browser: () => string | null,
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

  /** Starts a step. Throws when another step is still running or the step needs a script that does not exist yet. */
  start(step: StepName, extra: SnapshotArgs = {}): Job {
    const busy = this.running();
    if (busy) throw new Error(`"${STEPS[busy.step].label}" is still running. Wait for it to finish.`);
    if (STEPS[step].needsScript) syncScript(this.project, this.settings());

    const job: Job = { id: `${Date.now().toString(36)}-${++this.count}`, step, state: "running", exitCode: null, startedAt: Date.now(), endedAt: null, log: [] };
    this.jobs.set(job.id, job);
    const push = (chunk: Buffer) => {
      const lines = chunk.toString("utf8").replace(ANSI, "").split(/\r?\n/);
      job.log.push(...lines.filter((line) => line.trim()));
      if (job.log.length > LOG_LINES) job.log.splice(0, job.log.length - LOG_LINES);
    };
    const finish = (code: number | null) => {
      if (job.endedAt) return;
      job.exitCode = code;
      job.state = code === 0 ? "done" : "failed";
      job.endedAt = Date.now();
    };
    const script = path.join(ROOT, "dist", "engine", `${STEPS[step].script}.js`);
    const env = { ...envWithKeys(), FORCE_COLOR: "0", WALKLAB_BROWSER: this.browser() ?? "" };
    // cwd is the package root: Remotion keeps its downloaded browser next to the nearest package.json.
    const child = spawn(process.execPath, [script, ...argsFor(step, this.project, extra)], { cwd: ROOT, env, windowsHide: true });
    child.stdout.on("data", push);
    child.stderr.on("data", push);
    child.on("error", (err) => {
      job.log.push(`✗ ${err.message}`);
      finish(1);
    });
    child.on("close", finish);
    return job;
  }
}
