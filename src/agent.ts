// Commands for AI agents, for the project in the current folder. Each one talks to the dashboard server, so agents and
// people share one state. Agents never see or set API keys: people add them in the dashboard.
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { api, type Lock, openProject } from "./core/daemon.js";
import type { Job } from "./core/jobs.js";

type StepState = { state: "never" | "ok" | "stale"; changed: string[]; from?: number };
type Brief = { id: string; label: string; description: string };
type AppState = { registry: { captions: Brief[]; backgrounds: Brief[] }; keys: unknown; browsers: unknown };
type ProjectState = { steps: Record<string, StepState>; settings: { voice?: { provider?: string } }; jobs: { id: string }[] };

/** What the next "make" will run and what it keeps, from the project state's steps. */
export function rerunPlan(steps: Record<string, StepState>, voiceOff: boolean): string {
  const run: string[] = [];
  const kept: string[] = [];
  for (const [step, st] of Object.entries(steps)) {
    if (step === "voice" && voiceOff) continue;
    if (st.state === "ok") kept.push(step);
    else run.push(st.state === "never" ? `${step} (never run)` : `${step}${step === "record" && st.from ? ` from step ${st.from + 1}` : ""} (${st.changed.join(", ")})`);
  }
  if (!run.length) return "Everything is up to date; nothing to run.";
  return `Out of date: ${run.join("; ")}. Kept as they are: ${kept.join(", ") || "nothing"}. Run "walklab run make" to update only these.`;
}

/** "aspect=9:16" -> ["aspect", "9:16"]. A value that reads as JSON (a number, true, null, an object) is parsed. */
export function parseSetting(arg: string): [string, unknown] {
  const at = arg.indexOf("=");
  if (at < 1) throw new Error(`"${arg}" is not key=value, e.g. aspect=9:16`);
  const raw = arg.slice(at + 1);
  try {
    return [arg.slice(0, at), JSON.parse(raw)];
  } catch {
    return [arg.slice(0, at), raw];
  }
}

/** Removes "--name value" from args and returns the value. */
function option(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args.splice(at, 2)[1];
}

function flag(args: string[], name: string): boolean {
  const at = args.indexOf(name);
  if (at >= 0) args.splice(at, 1);
  return at >= 0;
}

/** Prints a job's output as it comes and waits for it to end. Returns whether it succeeded. */
async function follow(lock: Lock, project: number, id: string): Promise<boolean> {
  let shown = 0;
  for (;;) {
    const job = await api<Job>(lock, `/api/projects/${project}/jobs/${encodeURIComponent(id)}`);
    const done = job.state !== "running";
    // While it runs, the last line can still be replaced by the next progress report ("Rendered 41/463"), so it waits.
    // shortcut: past 400 lines the log drops its oldest lines, so a few lines can be skipped here; only very long runs get there.
    for (const end = done ? job.log.length : job.log.length - 1; shown < end; shown++) console.log(job.log[shown]);
    if (done) {
      console.log(job.state === "done" ? `✓ ${job.step} finished` : `✗ ${job.step} failed (exit code ${job.exitCode})`);
      return job.state === "done";
    }
    await sleep(1000);
  }
}

export async function runAgent(command: string, args: string[]): Promise<void> {
  const { lock, id } = await openProject(process.cwd());
  const call = <T>(route: string, init?: { method?: string; body?: unknown }) => api<T>(lock, route.replace(":project", `/api/projects/${id}`), init);
  const state = () => call<ProjectState>(":project");
  const whatChanged = async (): Promise<string> => {
    const s = await state();
    return rerunPlan(s.steps, s.settings.voice?.provider === "none");
  };

  switch (command) {
    case "state": {
      const app = await call<AppState>("/api/app");
      const brief = (list: Brief[]) => list.map(({ id, label, description }) => ({ id, label, description }));
      console.log(JSON.stringify({ ...(await state()), styles: { captions: brief(app.registry.captions), backgrounds: brief(app.registry.backgrounds) }, keys: app.keys, browsers: app.browsers }, null, 2));
      return;
    }
    case "set": {
      const global = flag(args, "--global");
      if (!args.length) throw new Error("Give settings as key=value, e.g. walklab set aspect=9:16 captionSize=1.2");
      await call(global ? "/api/settings" : ":project/settings", { method: "PUT", body: { settings: Object.fromEntries(args.map(parseSetting)) } });
      console.log(`Saved to the ${global ? "global" : "project"} settings. ${await whatChanged()}`);
      return;
    }
    case "script": {
      const file = args[0];
      if (!file) throw new Error('Give the script file, e.g. walklab script script.json, or "-" to read it from stdin');
      let script: unknown;
      try {
        script = JSON.parse(readFileSync(file === "-" ? 0 : file, "utf8"));
      } catch (err) {
        throw new Error(`Could not read the script from ${file === "-" ? "stdin" : file}: ${(err as Error).message}`);
      }
      await call(":project/script", { method: "PUT", body: script });
      console.log(`Saved. For a new script, run "walklab run preview" to see it timed, and show it to the user before voice or record. ${await whatChanged()}`);
      return;
    }
    case "run": {
      const page = option(args, "--page");
      const aspect = option(args, "--aspect");
      const force = flag(args, "--force");
      if (!args[0]) throw new Error("Give the step to run, e.g. walklab run make");
      const job = await call<Job>(":project/jobs", { method: "POST", body: { step: args[0], page, aspect, force } });
      console.log(`▶ ${job.step} (job ${job.id}). If this command is stopped, the step keeps running: "walklab job ${job.id}" waits for it again.`);
      if (!(await follow(lock, id, job.id))) process.exitCode = 1;
      return;
    }
    case "job": {
      const jobId = args[0] ?? (await state()).jobs[0]?.id;
      if (!jobId) throw new Error("No step has run in this project yet.");
      if (!(await follow(lock, id, jobId))) process.exitCode = 1;
      return;
    }
    case "restore": {
      const number = Number(args[0]?.replace(/^v/, ""));
      if (!Number.isInteger(number) || number < 1) throw new Error("Give the version number, e.g. walklab restore 3");
      await call(`:project/versions/${number}/restore`, { method: "POST" });
      console.log(`Restored v${number}'s script and settings. ${await whatChanged()}`);
      return;
    }
  }
}
