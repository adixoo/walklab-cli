// Shapes of what the walklab server sends the dashboard (see src/server/server.ts).

export type Settings = Record<string, unknown>;
export type StyleEntry = { id: string; label: string; description: string; style: Record<string, unknown> };
export type Track = { id: string; label: string; credit: string | null; license: string | null };
/** gender null: unknown; genderFrom "name": guessed from the voice's name. languages null: every language. */
export type Voice = { id: string; name: string; gender: string | null; genderFrom?: "name"; style: string | null; languages: string[] | null; model: string | null; group: string };
export type Browser = { id: string; name: string; path: string; chromium: boolean; builtIn: boolean };
export type KeyInfo = { id: string; label: string; hint: string; active: boolean };
export type ProviderKeys = { id: string; label: string; env: string; envHint: string | null; keys: KeyInfo[] };
export type ProjectRow = { id: number; name: string; path: string; missing: boolean; running: string | null; hasScript: boolean; hasVideo: boolean; overrides: number };
export type JobSummary = { id: string; step: string; state: "running" | "done" | "failed"; startedAt: number; endedAt: number | null; last: string | null };
export type Job = JobSummary & { log: string[] };

export type AppState = {
  version: string;
  defaults: Settings;
  frames: Record<string, string[]>;
  registry: { captions: StyleEntry[]; backgrounds: StyleEntry[]; music: Track[]; voices: { sarvam: Voice[]; piper: Voice[] } };
  steps: Record<string, string>;
  browsers: { found: Browser[]; using: Browser | null };
  browser: string | null;
  keys: ProviderKeys[];
  global: Settings;
  projects: ProjectRow[];
};

export type Quality = "draft" | "standard" | "high";

/** ok: up to date. stale: something it depends on changed since it ran (changed says what). from: for record, the first step (0-based) recorded again. */
export type StepStatus = { state: "never" | "ok" | "stale"; at: number | null; changed: string[]; from?: number };
export type VersionRow = { number: number; createdAt: number; note: string; video: boolean; current: boolean };

export type ProjectState = {
  project: { id: number; name: string; path: string };
  overrides: Settings;
  settings: Settings;
  script: { app?: { name?: string; color?: string; link?: string }; url?: string; steps?: unknown[] } | null;
  jobs: JobSummary[];
  output: { name: string; bytes: number; at: number } | null;
  steps: Record<string, StepStatus>;
  versions: VersionRow[];
  files: { bytes: number; videos: number };
  /** basis: where the length comes from, best first: the recording, the voice clips, or per-action guesses. */
  estimate: { lengthMs: number; basis: "recording" | "voice" | "estimate"; renderMs: Record<Quality, number> } | null;
  preview: string | null;
  /** For the live preview: the first caption, and the recording file and time at its step once recorded. */
  look: { caption: string | null; clip: { file: string; ms: number } | null };
};

export type VoiceSetting = { provider: string; voice?: string; language?: string; model?: string; key?: string };
export type MusicSetting = { file: string; volume?: number };
/** A status shown as a coloured dot or badge. */
export type Tone = "" | "ok" | "busy" | "warn" | "bad";
