// Versions and stale steps: what each step last ran with, what changed since, and a saved copy of every rendered video,
// so a fix only reruns the steps it affects (a script fix: record and render; a new caption style: render only).
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { CAPTURE_SCALE, FRAMES, holdFor, recordingSize, screenFor, zoomsFor, type Step, type Timeline, type VoiceMap, type ZoomLevel } from "../engine/plan.js";
import type { Settings, StepRun } from "./db.js";

/** Steps whose results are kept between runs. Their status survives a restart of the dashboard. */
export const TRACKED = ["build", "voice", "record", "render"] as const;
export type TrackedStep = (typeof TRACKED)[number];
export const isTracked = (step: string): step is TrackedStep => (TRACKED as readonly string[]).includes(step);

/** from: for record, the first step (0-based) to record again; the steps before it keep their recording. */
export type StepStatus = { readonly state: "never" | "ok" | "stale"; readonly at: number | null; readonly changed: string[]; readonly from?: number };

type Script = { app?: { name?: unknown }; url?: unknown; intro?: unknown; outro?: unknown; steps?: Partial<Step>[]; settings?: Settings };

/** What a step's recording depends on: what it does, not what it says (captions, callouts and zoom come in at render). */
const ACTION_FIELDS = ["action", "url", "target", "text", "key", "by", "ms", "holdMs", "highlight"] as const;
const actionOf = (step: Partial<Step>): Settings => Object.fromEntries(ACTION_FIELDS.filter((k) => step[k] !== undefined).map((k) => [k, step[k]]));

/** Record's inputs, also from inputs saved before they were narrowed, so an upgrade does not force a new recording. */
const recordView = (x: Settings): Settings => ({ url: x.url, steps: ((x.steps as Partial<Step>[] | undefined) ?? []).map(actionOf), aspect: x.aspect, frame: x.frame });

const LABELS: Record<string, string> = { lines: "spoken lines", voiceClips: "voice clips", recording: "the recording", steps: "step" };

/** JSON with sorted keys, so two equal objects always compare equal. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));
export const same = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);

const fileHash = (file: string): string | null => (existsSync(file) ? createHash("sha1").update(readFileSync(file)).digest("hex").slice(0, 12) : null);

/**
 * What a step's result depends on, given the script with its settings applied and the work folder.
 * Build depends on the app's code, which is not tracked: once built, it stays built.
 */
export function stepInputs(step: TrackedStep, script: Script, work: string): Settings {
  const s = script.settings ?? {};
  const voiceClips = fileHash(path.join(work, "build", "voice.json"));
  if (step === "build") return {};
  if (step === "voice") return { intro: script.intro ?? null, outro: script.outro ?? null, lines: (script.steps ?? []).map((x) => x.subtitle ?? null), voice: s.voice ?? null };
  if (step === "record") return recordView({ url: script.url, steps: script.steps, aspect: s.aspect, frame: s.frame });
  return { ...script, recording: fileHash(path.join(work, "build", "timeline.json")), voiceClips };
}

/** What differs between two input sets, in words: "step 3, 5", "captionStyle", "the recording". */
export function changes(before: Settings, after: Settings): string[] {
  const out: string[] = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const [a, b] = [before[key], after[key]];
    if (same(a, b)) continue;
    if (Array.isArray(a) && Array.isArray(b)) {
      const at = Array.from({ length: Math.max(a.length, b.length) }, (_, i) => i).filter((i) => !same(a[i], b[i]));
      out.push(`${LABELS[key] ?? key} ${at.map((i) => i + 1).join(", ")}`);
    } else if (key === "settings" && a && b && typeof a === "object" && typeof b === "object") {
      out.push(...changes(a as Settings, b as Settings));
    } else out.push(LABELS[key] ?? key);
  }
  return out;
}

export function stepStatus(last: StepRun | undefined, now: Settings | null): StepStatus {
  if (!last) return { state: "never", at: null, changed: [] };
  const changed = now ? changes(last.inputs, now) : [];
  return { state: changed.length ? "stale" : "ok", at: last.at, changed };
}

const readJson = <T>(file: string): T | null => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : null);

/**
 * Record's status: stale from the first step whose action changed, or that now needs more time on screen than it got
 * (a longer voice line or caption), or from the start when the screen changed or a deeper zoom needs a sharper recording.
 */
export function recordStatus(last: StepRun | undefined, script: Script, work: string): StepStatus {
  if (!last) return { state: "never", at: null, changed: [] };
  const [was, now] = [recordView(last.inputs), stepInputs("record", script, work)];
  const changed = changes(was, now);
  const steps = script.steps ?? [];
  let from = steps.length;
  if (!same(was.url, now.url) || !same(was.aspect, now.aspect) || !same(was.frame, now.frame)) from = 0;
  const [a, b] = [was.steps as Settings[], now.steps as Settings[]];
  const firstDiff = Array.from({ length: Math.max(a.length, b.length) }, (_, i) => i).find((i) => !same(a[i], b[i]));
  if (firstDiff !== undefined) from = Math.min(from, firstDiff);

  const timeline = readJson<Timeline>(path.join(work, "build", "timeline.json"));
  const voice = readJson<VoiceMap>(path.join(work, "build", "voice.json")) ?? {};
  const s = script.settings ?? {};
  if (timeline && FRAMES[s.aspect as string]?.screens[s.frame as string]) {
    const short = timeline.steps.flatMap((st, i) => (i < steps.length && holdFor(steps[i], voice[`step${i + 1}`]?.ms ?? 0) > st.endMs - st.startMs + 100 ? [i] : []));
    if (short.length) {
      changed.push(`step ${short.map((i) => i + 1).join(", ")} needs more time`);
      from = Math.min(from, short[0]);
    }
    const screen = screenFor(s.aspect as string, s.frame as string);
    const captured = { width: screen.viewport.width * CAPTURE_SCALE, height: screen.viewport.height * CAPTURE_SCALE };
    const level = (s.zoom ?? "subtle") as ZoomLevel;
    const needs = timeline.aims ? recordingSize(screen, captured, zoomsFor(timeline.aims, steps, screen, level)).width / screen.w : 0;
    // Recordings made before aims were logged have their zoom built in.
    const legacyZoom = !timeline.aims && last.inputs.zoom !== undefined && last.inputs.zoom !== level;
    if (legacyZoom || needs > (timeline.sharpZoom ?? captured.width / screen.w) + 0.01) {
      changed.push("zoom needs a sharper recording");
      from = 0;
    }
  }
  if (!changed.length) return { state: "ok", at: last.at, changed };
  return { state: "stale", at: last.at, changed, from: Math.max(0, Math.min(from, steps.length - 1)) };
}

type VoiceSetting = { provider?: string; voice?: string; language?: string };
export type VersionDetail = {
  readonly app: string | null;
  readonly url: string | null;
  readonly intro: string | null;
  readonly outro: string | null;
  /** The script's steps as written: what each does, and what it says. */
  readonly scenes: Partial<Step>[];
  readonly voice: VoiceSetting | null;
  readonly aspect: string | null;
  readonly frame: string | null;
  /** Whether the version's voice clips and recording are still the ones in the build folder (now: the current render inputs). */
  readonly voiceOnDisk: boolean;
  readonly recordingOnDisk: boolean;
};

/** What a version was made from, step by step: the app it built, its scenes, its voice and how it was recorded. */
export function versionDetail(script: Script, inputs: Settings | null, now: Settings | null): VersionDetail {
  const s = script.settings ?? {};
  const voice = (s.voice ?? null) as VoiceSetting | null;
  const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
  return {
    app: text(script.app?.name),
    url: text(script.url),
    intro: text(script.intro),
    outro: text(script.outro),
    scenes: script.steps ?? [],
    voice: voice?.provider && voice.provider !== "none" ? voice : null,
    aspect: text(s.aspect),
    frame: text(s.frame),
    voiceOnDisk: !!inputs?.voiceClips && inputs.voiceClips === now?.voiceClips,
    recordingOnDisk: !!inputs?.recording && inputs.recording === now?.recording,
  };
}

/** The note for a new version: what changed since the one before. */
export const versionNote = (before: Settings | undefined, script: Settings): string => (before ? changes(before, script).join(" · ") || "Same script and settings" : "First version");

const versionsDir = (work: string) => path.join(work, "versions");

/** Copies a rendered video into the versions folder as v<number>.<ext> and returns its file name. */
export function keepVideo(work: string, output: string, number: number): string {
  const name = `v${number}${path.extname(output)}`;
  mkdirSync(versionsDir(work), { recursive: true });
  copyFileSync(output, path.join(versionsDir(work), name));
  return name;
}

export const videoPath = (work: string, name: string): string => path.join(versionsDir(work), path.basename(name));

export function dropVideo(work: string, name: string | null): void {
  if (name) rmSync(videoPath(work, name), { force: true });
}

/**
 * Project overrides that bring back a version's settings: every setting that differs from what the project
 * would get anyway (defaults plus global settings). Current overrides not listed are removed (null).
 */
export function restoredOverrides(versionSettings: Settings, inherited: Settings, current: Settings): Settings {
  const keep = Object.fromEntries(Object.entries(versionSettings).filter(([k, v]) => !same(v, inherited[k])));
  return { ...Object.fromEntries(Object.keys(current).map((k) => [k, null])), ...keep };
}
