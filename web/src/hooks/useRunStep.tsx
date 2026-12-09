// What a project's steps need to show: whether the voice is off, which steps are out of date, and each step's badge.
import { useStore } from "@/app/store";
import type { ProjectState, Tone } from "@/lib/types";

/** Whether the voice is off for this project, from its settings, the global ones or the defaults. */
export function useVoiceOff(state: ProjectState): boolean {
  const { app } = useStore();
  return ((state.overrides.voice ?? app.global.voice ?? app.defaults.voice) as { provider?: string } | null)?.provider === "none";
}

/** The steps that are out of date. Settings-only changes need no agent. */
export const outOfDate = (state: ProjectState, voiceOff: boolean) =>
  (["build", "voice", "record", "render"] as const).filter((s) => state.steps[s] && state.steps[s].state !== "ok" && !(s === "voice" && voiceOff));

/** A step's badge: its tone and label. */
export function stepState(state: ProjectState, step: string, voiceOff: boolean): [Tone, string] {
  const job = state.jobs.find((j) => j.step === step);
  if (job?.state === "running") return ["busy", "Running"];
  if (job?.state === "failed") return ["bad", "Failed"];
  if (step === "voice" && voiceOff) return ["", "Off"];
  if (step === "preview" && state.script) return ["ok", `${state.script.steps?.length ?? 0} scene${state.script.steps?.length === 1 ? "" : "s"}`];
  const status = state.steps[step]?.state;
  if (status === "stale") return ["warn", "Out of date"];
  if (status === "ok") return ["ok", "Done"];
  if (step === "render" && state.output) return ["ok", "Done"];
  if (job?.state === "done") return ["ok", "Done"];
  return ["", "Not run"];
}
