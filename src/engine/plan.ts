// Pure helpers for the walkthrough engine: video.json validation, timing, zoom and subtitle output.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { REGISTRY_DIR, ROOT } from "../paths.js";

export type Action = "goto" | "click" | "hover" | "type" | "press" | "scroll" | "scrollTo" | "wait";
export type Format = "mp4" | "webm" | "gif";
export type ZoomLevel = "off" | "subtle" | "strong";
export type CaptionPosition = "bottom" | "top" | "off";
export type VoiceProvider = "none" | "elevenlabs" | "sarvam" | "piper";
export type StyleKind = "captions" | "backgrounds";

export interface Step {
  action: Action;
  url?: string;
  target?: string;
  text?: string;
  key?: string;
  by?: number;
  ms?: number;
  subtitle?: string;
  subtitlePosition?: "top" | "bottom";
  label?: string;
  highlight?: boolean;
  callout?: string;
  zoom?: boolean;
  holdMs?: number;
}

export interface VoiceSettings {
  provider: VoiceProvider;
  voice?: string;
  language?: string;
  model?: string;
}

export interface Settings {
  maxSeconds: number | null;
  aspect: string;
  fps: number;
  format: Format;
  frame: string;
  zoom: ZoomLevel;
  captions: CaptionPosition;
  captionStyle: string;
  background: string;
  voice: VoiceSettings;
  music: { file: string; volume?: number } | null;
}

export interface AppInfo {
  name: string;
  tagline?: string;
  icon?: string;
  link?: string;
  color?: string;
}

export interface Video {
  url: string;
  app: AppInfo;
  steps: Step[];
  settings: Settings;
  source?: string;
  intro?: string;
  outro?: string;
}

/** voice.json: one entry per spoken line (intro, step1.., outro). */
export type VoiceMap = Record<string, { src?: string; ms: number }>;

export interface Span { startMs: number; endMs: number }
export interface Box { x: number; y: number; w: number; h: number }
export interface Size { w: number; h: number }
export interface TimelineStep extends Span { subtitle: string | null; position: "top" | "bottom" | null; voice: string | null }
export interface Zoom extends Span { scale: number; ox: number; oy: number }
export interface Move extends Span { x0: number; y0: number; x1: number; y1: number; hand: boolean }
export interface Click { ms: number; x: number; y: number }
export interface Highlight extends Span, Box { dim: boolean; callout: string | null }
export interface Segment { srcMs: number; outMs: number; lenMs: number }

/** build/timeline.json minus pointerStart, which record adds. */
export interface Timeline {
  durationMs: number;
  cutMs: number;
  segments: Segment[];
  steps: TimelineStep[];
  zooms: Zoom[];
  moves: Move[];
  clicks: Click[];
  highlights: Highlight[];
}

export interface CaptionStyle { fontSize: number; fontWeight: number; animation: string; color: string; background: unknown; [key: string]: unknown }
export interface BackgroundStyle { glows: number; pattern: string; color?: string; [key: string]: unknown }
interface StyleByKind { captions: CaptionStyle; backgrounds: BackgroundStyle }

interface FrameLayout { canvas: [number, number]; pixelRatio: number; screens: Record<string, [number, number, number, number]> }

/** Screen rectangles per aspect and frame, shared with the Remotion side. */
export const FRAMES: Record<string, FrameLayout> = JSON.parse(readFileSync(path.join(ROOT, "remotion", "frames.json"), "utf8"));

/** Preset names of one kind: its JSON file names. */
export const styleNames = (kind: StyleKind, dir: string = REGISTRY_DIR): string[] =>
  readdirSync(`${dir}/${kind}`).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));

/** Reads one preset. Call only with a name validateVideo accepted. */
export const loadStyle = <K extends StyleKind>(kind: K, name: string, dir: string = REGISTRY_DIR): StyleByKind[K] =>
  JSON.parse(readFileSync(`${dir}/${kind}/${name}.json`, "utf8"));

/** Required fields per action. */
export const ACTIONS: Record<Action, (keyof Step)[]> = {
  goto: [],
  click: ["target"],
  hover: ["target"],
  type: ["target", "text"],
  press: ["key"],
  scroll: ["by"],
  scrollTo: ["target"],
  wait: ["ms"],
};

export const DEFAULT_SETTINGS: Settings = {
  maxSeconds: null, // null = auto length
  aspect: "16:9",
  fps: 30,
  format: "mp4",
  frame: "browser",
  zoom: "subtle",
  captions: "bottom",
  captionStyle: "classic",
  background: "aurora",
  voice: { provider: "none" },
  music: null,
};

const FORMATS: Format[] = ["mp4", "webm", "gif"];
const ZOOMS: Record<ZoomLevel, number> = { off: 1, subtle: 1.3, strong: 1.7 };
const CAPTIONS: CaptionPosition[] = ["bottom", "top", "off"];
const VOICES: VoiceProvider[] = ["none", "elevenlabs", "sarvam", "piper"];
const HEX = /^#[0-9a-f]{6}$/i;
const optString = (v: unknown): boolean => v === undefined || typeof v === "string";

/* The validators read untrusted JSON, so they work on `any` and check every field they use. */

/** Throws a readable error for the first bad step; returns the plan unchanged. */
export function validatePlan<T>(input: T): T {
  const plan = input as any;
  if (!plan || typeof plan.url !== "string" || !plan.url) throw new Error('video.json needs a "url" string');
  if (!Array.isArray(plan.steps) || plan.steps.length === 0) throw new Error('video.json needs a non-empty "steps" array');
  plan.steps.forEach((step: any, i: number) => {
    const need: string[] | undefined = (ACTIONS as Record<string, string[]>)[step?.action];
    if (!need) throw new Error(`Step ${i + 1}: unknown action "${step?.action}". Use one of: ${Object.keys(ACTIONS).join(", ")}`);
    for (const key of need) {
      if (step[key] === undefined || step[key] === "") throw new Error(`Step ${i + 1} (${step.action}): missing "${key}"`);
    }
    if (!optString(step.subtitle)) throw new Error(`Step ${i + 1}: "subtitle" must be text`);
    if (!optString(step.label)) throw new Error(`Step ${i + 1}: "label" must be text`);
    if (step.subtitlePosition !== undefined && !["top", "bottom"].includes(step.subtitlePosition)) throw new Error(`Step ${i + 1}: "subtitlePosition" must be "top" or "bottom"`);
    if (step.highlight !== undefined && typeof step.highlight !== "boolean") throw new Error(`Step ${i + 1}: "highlight" must be true or false`);
    if (step.callout !== undefined && !(typeof step.callout === "string" && step.callout.length <= 40)) throw new Error(`Step ${i + 1}: "callout" must be text of 40 characters or fewer`);
    if (step.zoom !== undefined && typeof step.zoom !== "boolean") throw new Error(`Step ${i + 1}: "zoom" must be true or false`);
    if (step.holdMs !== undefined && !(Number.isFinite(step.holdMs) && step.holdMs >= 0)) throw new Error(`Step ${i + 1}: "holdMs" must be a number of milliseconds`);
  });
  return input;
}

/** Validates a whole video.json and returns it with settings defaults filled in. */
export function validateVideo(input: unknown): Video {
  validatePlan(input);
  const video = input as any;
  const s = { ...DEFAULT_SETTINGS, ...video.settings } as Settings;
  const layout = FRAMES[s.aspect];
  if (!layout) throw new Error(`settings.aspect must be one of: ${Object.keys(FRAMES).join(", ")}`);
  if (!layout.screens[s.frame]) throw new Error(`settings.frame "${s.frame}" is not available for ${s.aspect}. Use one of: ${Object.keys(layout.screens).join(", ")}`);
  if (![30, 60].includes(s.fps)) throw new Error("settings.fps must be 30 or 60");
  if (!FORMATS.includes(s.format)) throw new Error(`settings.format must be one of: ${FORMATS.join(", ")}`);
  if (!(s.zoom in ZOOMS)) throw new Error(`settings.zoom must be one of: ${Object.keys(ZOOMS).join(", ")}`);
  if (!CAPTIONS.includes(s.captions)) throw new Error(`settings.captions must be one of: ${CAPTIONS.join(", ")}`);
  for (const [key, kind] of [["captionStyle", "captions"], ["background", "backgrounds"]] as const) {
    const names = styleNames(kind);
    if (!names.includes(s[key])) throw new Error(`settings.${key} must be one of: ${names.join(", ")}`);
  }
  if (s.maxSeconds !== null && !(Number.isFinite(s.maxSeconds) && s.maxSeconds >= 10 && s.maxSeconds <= 900)) throw new Error("settings.maxSeconds must be null (auto) or 10-900");
  if (!VOICES.includes(s.voice?.provider)) throw new Error(`settings.voice.provider must be one of: ${VOICES.join(", ")}`);
  if (!optString(s.voice.voice) || !optString(s.voice.language) || !optString(s.voice.model)) throw new Error("settings.voice.voice, .language and .model must be text");
  if (s.voice.provider === "piper" && !s.voice.voice) throw new Error('settings.voice.voice must name the Piper voice model (e.g. "en_US-lessac-medium")');
  if (s.music !== null && (typeof s.music?.file !== "string" || !s.music.file || !(s.music.volume === undefined || (s.music.volume >= 0 && s.music.volume <= 1)))) {
    throw new Error('settings.music must be null or { "file": "path", "volume": 0-1 }');
  }
  const app = video.app;
  if (!app || typeof app.name !== "string" || !app.name) throw new Error('video.json needs "app": { "name": "..." }');
  if (!optString(app.tagline) || !optString(app.icon) || !optString(app.link)) throw new Error("app.tagline, app.icon and app.link must be text");
  if (app.color !== undefined && !HEX.test(app.color)) throw new Error('app.color must be a hex colour like "#0b5d7a"');
  if (!optString(video.source)) throw new Error('"source" must be the app folder path');
  if (!optString(video.intro) || !optString(video.outro)) throw new Error('"intro" and "outro" must be the spoken line as text');
  return { ...video, settings: s };
}

/** Screen rectangle, recording viewport and pixel ratio for an aspect + frame. */
export function screenFor(aspect: string, frame: string): { x: number; y: number; w: number; h: number; pixelRatio: number; viewport: { width: number; height: number } } {
  const { pixelRatio, screens } = FRAMES[aspect];
  const [x, y, w, h] = screens[frame];
  return { x, y, w, h, pixelRatio, viewport: { width: w / pixelRatio, height: h / pixelRatio } };
}

/** Spoken time for text when no audio exists yet: ~150 words a minute. */
export const speakMs = (text: string | undefined): number => (text ? Math.round((text.trim().split(/\s+/).length / 2.5) * 1000) : 0);

/** How long to pause after a step: long enough to read the subtitle, and never shorter than its voice clip. */
export function holdFor(step: Partial<Step>, voiceMs = 0): number {
  if (step.holdMs !== undefined) return Math.max(step.holdMs, voiceMs ? voiceMs + 300 : 0);
  const read = step.subtitle ? Math.max(1500, step.subtitle.trim().split(/\s+/).length * 350) : 600;
  return Math.max(read, voiceMs ? voiceMs + 300 : 0);
}

/** Length of the intro or outro card: its voice line plus breathing room, never under the animation's minimum. */
export const cardMs = (voiceMs: number, minMs: number): number => Math.max(minMs, voiceMs + 1200);
export const INTRO_MIN_MS = 3500;
export const OUTRO_MIN_MS = 4000;
export const TAIL_MS = 800;

const ACTION_MS: Record<Action, number> = { goto: 1500, click: 1100, hover: 900, type: 1100, press: 200, scroll: 900, scrollTo: 1400, wait: 0 };

/** Predicted time for one step: the action itself plus its hold. */
export const stepMs = (step: Step, voiceMs?: number): number =>
  ACTION_MS[step.action] + (step.action === "type" ? String(step.text).length * 80 : 0) + (step.action === "wait" ? Number(step.ms) : 0) + holdFor(step, voiceMs);

/** Predicted video length in ms. voice is voice.json's content when clips exist; otherwise speech is estimated from word count. */
export function estimateMs(video: Video, voice: VoiceMap | null = null): number {
  const said = (key: string, text: string | undefined): number => voice?.[key]?.ms ?? (video.settings.voice.provider === "none" ? 0 : speakMs(text));
  const steps = video.steps.reduce((sum, step, i) => sum + stepMs(step, said(`step${i + 1}`, step.subtitle)), 0);
  return cardMs(said("intro", video.intro), INTRO_MIN_MS) + steps + TAIL_MS + cardMs(said("outro", video.outro), OUTRO_MIN_MS);
}

/**
 * Zoom that keeps a target box in view: scale is capped so the box still fits, and the transform origin is placed
 * so the zoomed view stays inside the screen. box/screen sizes in the same pixels. Returns null when not worth zooming.
 */
export function zoomFor(box: Box, size: Size, level: ZoomLevel): { scale: number; ox: number; oy: number } | null {
  const want = ZOOMS[level] ?? 1;
  const scale = Math.min(want, (0.8 * size.w) / box.w, (0.8 * size.h) / box.h);
  if (scale < 1.08) return null;
  const origin = (center: number, full: number): number => Math.min(full, Math.max(0, (scale * center - full / 2) / (scale - 1)));
  return { scale: Math.round(scale * 100) / 100, ox: Math.round(origin(box.x + box.w / 2, size.w)), oy: Math.round(origin(box.y + box.h / 2, size.h)) };
}

export interface CutInput<S extends Span, Z extends Span, M extends Span, C extends { ms: number }, H extends Span> {
  durationMs: number;
  steps: S[];
  zooms: Z[];
  /** [startMs, endMs) ranges on the recording clock. */
  cuts: Span[];
  moves?: M[];
  clicks?: C[];
  highlights?: H[];
}

/**
 * Removes loading time from a recorded timeline. cuts are [startMs, endMs) ranges on the recording clock.
 * Returns the timeline on the output clock plus the recording segments to play back to back.
 */
export function applyCuts<S extends Span, Z extends Span, M extends Span = Move, C extends { ms: number } = Click, H extends Span = Highlight>(
  { durationMs, steps, zooms, cuts, moves = [], clicks = [], highlights = [] }: CutInput<S, Z, M, C, H>,
): { durationMs: number; cutMs: number; segments: Segment[]; steps: S[]; zooms: Z[]; moves: M[]; clicks: C[]; highlights: H[] } {
  const sorted = [...cuts].sort((a, b) => a.startMs - b.startMs);
  const map = (t: number): number => t - sorted.reduce((sum, c) => sum + Math.max(0, Math.min(t, c.endMs) - c.startMs), 0);
  const segments: Segment[] = [];
  let src = 0;
  for (const c of [...sorted, { startMs: durationMs, endMs: durationMs }]) {
    if (c.startMs > src) segments.push({ srcMs: src, outMs: map(src), lenMs: c.startMs - src });
    src = Math.max(src, c.endMs);
  }
  const span = <T extends Span>(x: T): T => ({ ...x, startMs: map(x.startMs), endMs: map(x.endMs) });
  return {
    durationMs: map(durationMs),
    cutMs: durationMs - map(durationMs),
    segments,
    steps: steps.map(span),
    zooms: zooms.map(span),
    moves: moves.map(span),
    clicks: clicks.map((c) => ({ ...c, ms: map(c.ms) })),
    highlights: highlights.map(span),
  };
}

/** Steps that spotlight their target unless told otherwise: pointing at a part, or scrolling to a section. */
export const wantsHighlight = (step: Partial<Step>): boolean => step.highlight ?? (!!step.target && ["hover", "scrollTo"].includes(step.action as string));

/**
 * Spotlight rectangle for a target box, padded and clipped to the screen (sections are often taller than it).
 * dim is false when the box fills most of the screen, where darkening the rest would only flash the edges.
 */
export function highlightFor(box: Box, size: Size, pad = 12): (Box & { dim: boolean }) | null {
  const x = Math.max(0, box.x - pad);
  const y = Math.max(0, box.y - pad);
  const w = Math.min(size.w, box.x + box.w + pad) - x;
  const h = Math.min(size.h, box.y + box.h + pad) - y;
  if (w < 24 || h < 16) return null;
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), dim: (w * h) / (size.w * size.h) < 0.6 };
}

/** Duration of a PCM WAV file in ms, read from its header. */
export function wavDurationMs(buf: Buffer): number {
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw new Error("not a WAV file");
  let byteRate = 0;
  for (let p = 12; p + 8 <= buf.length; ) {
    const id = buf.toString("ascii", p, p + 4);
    const size = buf.readUInt32LE(p + 4);
    if (id === "fmt ") byteRate = buf.readUInt32LE(p + 16);
    if (id === "data") {
      if (!byteRate) throw new Error("WAV has no fmt chunk before data");
      const bytes = size === 0xffffffff || p + 8 + size > buf.length ? buf.length - p - 8 : size; // streamed WAVs leave the size unset
      return Math.round((bytes / byteRate) * 1000);
    }
    p += 8 + size + (size % 2);
  }
  throw new Error("WAV has no data chunk");
}

/** Wraps raw 16-bit mono PCM in a WAV header. */
export function pcmToWav(pcm: Buffer, sampleRate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "ascii");
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVEfmt ", 8, "ascii");
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36, "ascii");
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

const pad = (n: number, w = 2): string => String(n).padStart(w, "0");

/** 3723004 -> "01:02:03,004" */
export function srtTime(ms: number): string {
  const t = Math.max(0, Math.round(ms));
  return `${pad(Math.floor(t / 3600000))}:${pad(Math.floor(t / 60000) % 60)}:${pad(Math.floor(t / 1000) % 60)},${pad(t % 1000, 3)}`;
}

/** Captions -> SubRip text, shifted by offsetMs (the intro). */
export function toSrt(captions: { text: string; startMs: number; endMs: number }[], offsetMs = 0): string {
  return captions.map((c, i) => `${i + 1}\n${srtTime(c.startMs + offsetMs)} --> ${srtTime(c.endMs + offsetMs)}\n${c.text.trim()}\n`).join("\n");
}

/** 75300 -> "1:15" */
export const clock = (ms: number): string => `${Math.floor(ms / 60000)}:${pad(Math.floor(ms / 1000) % 60)}`;
