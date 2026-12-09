// Pure helpers for the walkthrough engine: video.json validation, timing, zoom and subtitle output.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { REGISTRY_DIR, ROOT } from "../paths.js";
import { CAPTION_FONTS, DEFAULT_CAPTION_FONT, isFont } from "./fonts.js";

export type Action = "goto" | "click" | "hover" | "type" | "press" | "scroll" | "scrollTo" | "wait";
export type Format = "mp4" | "webm" | "gif";
export type ZoomLevel = "off" | "subtle" | "strong";
export type Quality = "draft" | "standard" | "high";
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
  /** Id of the saved API key to use (keys.json); empty = the one marked in use. */
  key?: string;
}

export interface Settings {
  maxSeconds: number | null;
  aspect: string;
  fps: number;
  format: Format;
  /** Render quality: draft is half size at 30 fps for a quick look; high is the final copy. */
  quality: Quality;
  frame: string;
  zoom: ZoomLevel;
  captions: CaptionPosition;
  captionStyle: string;
  /** Caption text and padding scale: 0.8 small, 1 as the style draws it, 1.2 large, 1.4 extra large. */
  captionSize: number;
  /** The video's font, for the captions and the intro and outro cards: one of the caption fonts (Google Fonts, downloaded once). */
  font: string;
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
/** step: index of the step it belongs to, so the render can take the callout text from the script. */
export interface Highlight extends Span, Box { dim: boolean; callout: string | null; step?: number }
/** A stretch of a recording file (file: one made by a partial re-record; none: recording.mp4). */
export interface Segment { srcMs: number; outMs: number; lenMs: number; file?: string }
/** What a step pointed at and while the camera may follow it: the render turns it into a zoom at the chosen level. */
export interface Aim extends Span { step: number; box: Box }

/** build/timeline.json. moves and clicks are a log of the pointer, which the recording itself shows. */
export interface Timeline {
  durationMs: number;
  /** Loading time cut in the latest recording pass. */
  cutMs: number;
  segments: Segment[];
  steps: TimelineStep[];
  /** Zooms at the zoom level used when recording; the render recomputes them from aims when there are aims. */
  zooms: Zoom[];
  /** The camera made from zooms, written for the render only. */
  camera?: Shot[];
  aims?: Aim[];
  /** The deepest zoom the recording files stay sharp at. */
  sharpZoom?: number;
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
  quality: "standard",
  frame: "browser",
  zoom: "subtle",
  captions: "bottom",
  captionStyle: "classic",
  captionSize: 1,
  font: DEFAULT_CAPTION_FONT,
  background: "aurora",
  voice: { provider: "none" },
  music: null,
};

const FORMATS: Format[] = ["mp4", "webm", "gif"];
export const QUALITIES: Quality[] = ["draft", "standard", "high"];
const ZOOMS: Record<ZoomLevel, number> = { off: 1, subtle: 1.3, strong: 1.7 };
const CAPTIONS: CaptionPosition[] = ["bottom", "top", "off"];
/** Captions and narration stay short: a viewer reads and hears one quick line, not a paragraph. */
export const SUBTITLE_MAX_WORDS = 12;
const words = (text: string): number => text.trim().split(/\s+/).length;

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
    if (step.subtitle && words(step.subtitle) > SUBTITLE_MAX_WORDS) throw new Error(`Step ${i + 1}: "subtitle" has ${words(step.subtitle)} words; keep it to ${SUBTITLE_MAX_WORDS} or fewer (one short sentence), and leave routine steps without one`);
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
  if (!QUALITIES.includes(s.quality)) throw new Error(`settings.quality must be one of: ${QUALITIES.join(", ")}`);
  if (!(s.zoom in ZOOMS)) throw new Error(`settings.zoom must be one of: ${Object.keys(ZOOMS).join(", ")}`);
  if (!CAPTIONS.includes(s.captions)) throw new Error(`settings.captions must be one of: ${CAPTIONS.join(", ")}`);
  for (const [key, kind] of [["captionStyle", "captions"], ["background", "backgrounds"]] as const) {
    const names = styleNames(kind);
    if (!names.includes(s[key])) throw new Error(`settings.${key} must be one of: ${names.join(", ")}`);
  }
  if (!(Number.isFinite(s.captionSize) && s.captionSize >= 0.6 && s.captionSize <= 2)) throw new Error("settings.captionSize must be 0.6-2 (1 is the style's own size)");
  if (typeof s.font !== "string" || !isFont(s.font)) throw new Error(`settings.font must be one of: ${CAPTION_FONTS.join(", ")}`);
  if (s.maxSeconds !== null && !(Number.isFinite(s.maxSeconds) && s.maxSeconds >= 10 && s.maxSeconds <= 900)) throw new Error("settings.maxSeconds must be null (auto) or 10-900");
  if (!VOICES.includes(s.voice?.provider)) throw new Error(`settings.voice.provider must be one of: ${VOICES.join(", ")}`);
  if (!optString(s.voice.voice) || !optString(s.voice.language) || !optString(s.voice.model) || !optString(s.voice.key)) throw new Error("settings.voice.voice, .language, .model and .key must be text");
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

// Device pixels per CSS pixel in the recording: zooms then shrink a sharp image instead of stretching a small one.
// shortcut: 9:16 (pixelRatio 2) is captured at exactly its screen size, so its zooms still upscale a little; raise to 4 there if that shows.
export const CAPTURE_SCALE = 2;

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

/** Time the result of an action stays on screen before the next step, however long the action took. */
export const AFTER_MS = 600;

/**
 * How long to wait once a step's action is done. Reading time (and the voice) runs from the step's start, so it
 * overlaps the action instead of adding to it. An explicit holdMs stays a pause after the action.
 */
export function restFor(step: Partial<Step>, voiceMs: number, elapsedMs: number): number {
  if (step.holdMs !== undefined) return holdFor(step, voiceMs);
  return Math.max(AFTER_MS, holdFor(step, voiceMs) - elapsedMs);
}

const TYPE_BUDGET_MS = 1200;

/** Ms between keystrokes: any text types in about TYPE_BUDGET_MS, between a fast and a calm typist. */
export const typeDelay = (text: string): number => Math.min(70, Math.max(25, Math.round(TYPE_BUDGET_MS / Math.max(1, text.length))));

/** Length of the intro or outro card: its voice line plus breathing room, never under the animation's minimum. */
export const cardMs = (voiceMs: number, minMs: number): number => Math.max(minMs, voiceMs + 1200);
export const INTRO_MIN_MS = 3500;
export const OUTRO_MIN_MS = 4000;
export const TAIL_MS = 800;

const ACTION_MS: Record<Action, number> = { goto: 1500, click: 1100, hover: 900, type: 1100, press: 200, scroll: 900, scrollTo: 1400, wait: 0 };

/** Predicted time for one step: the action itself plus what is left of its hold. */
export function stepMs(step: Step, voiceMs = 0): number {
  const text = String(step.text ?? "");
  const action = ACTION_MS[step.action] + (step.action === "type" ? text.length * typeDelay(text) : 0) + (step.action === "wait" ? Number(step.ms) : 0);
  return action + restFor(step, voiceMs, action);
}

/**
 * Predicted video length in ms. voice is voice.json's content when clips exist; otherwise speech is estimated from word
 * count. With a recording, its first keep steps (those still valid) count with the time they really took, and the rest
 * are guessed, scaled by how the kept steps compared with their guesses, so the estimate learns this app's pace.
 */
export function estimateMs(video: Video, voice: VoiceMap | null = null, timeline: Timeline | null = null, keep = 0): number {
  const said = (key: string, text: string | undefined): number => voice?.[key]?.ms ?? (video.settings.voice.provider === "none" ? 0 : speakMs(text));
  const cards = cardMs(said("intro", video.intro), INTRO_MIN_MS) + cardMs(said("outro", video.outro), OUTRO_MIN_MS);
  const kept = timeline ? Math.min(keep, timeline.steps.length, video.steps.length) : 0;
  if (timeline && kept === video.steps.length && kept === timeline.steps.length) return cards + timeline.durationMs;
  const guess = (i: number): number => stepMs(video.steps[i], said(`step${i + 1}`, video.steps[i].subtitle));
  let [real, guessed] = [0, 0];
  for (let i = 0; i < kept; i++) [real, guessed] = [real + timeline!.steps[i].endMs - timeline!.steps[i].startMs, guessed + guess(i)];
  const pace = guessed ? Math.min(2, Math.max(0.5, real / guessed)) : 1;
  let steps = real;
  for (let i = kept; i < video.steps.length; i++) steps += guess(i) * pace;
  return Math.round(cards + steps + TAIL_MS);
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

/**
 * Frame rate the capture reached while the pointer moved (the screen changes every frame then, so frames should arrive
 * at the full rate). frameMs are frame times on the recording clock. Null when there were no moves to measure.
 */
export function moveFps(frameMs: number[], moves: Span[]): { avg: number; min: number } | null {
  const rates = moves.filter((m) => m.endMs - m.startMs >= 200).map((m) => (frameMs.filter((t) => t >= m.startMs && t < m.endMs).length * 1000) / (m.endMs - m.startMs));
  if (!rates.length) return null;
  return { avg: rates.reduce((a, b) => a + b, 0) / rates.length, min: Math.min(...rates) };
}

/**
 * Size to save the recording at: the screen's size times the deepest zoom the video uses, never more than was captured.
 * A bigger file only slows the render (each frame decodes it) without looking sharper. Keeps the captured shape, in even pixels.
 */
export function recordingSize(screen: Size, captured: { width: number; height: number }, zooms: { scale: number }[]): { width: number; height: number } {
  const need = screen.w * Math.max(1, ...zooms.map((z) => z.scale));
  const f = Math.min(1, need / captured.width);
  const even = (n: number): number => 2 * Math.round(n / 2);
  return { width: even(captured.width * f), height: even(captured.height * f) };
}

/** Zooms for the steps that pointed at something, at the chosen level. Steps with zoom: false get none. */
export function zoomsFor(aims: Aim[], steps: Partial<Step>[], screen: Size, level: ZoomLevel): Zoom[] {
  if (level === "off") return [];
  return aims.flatMap((a) => {
    const z = steps[a.step]?.zoom === false ? null : zoomFor(a.box, screen, level);
    return z ? [{ startMs: a.startMs, endMs: a.endMs, ...z }] : [];
  });
}

/** A stretch where the camera holds still: scale, and the screen point (cx, cy) it centres on. */
export interface Shot extends Span { scale: number; cx: number; cy: number }

const ZOOM_IN_MS = 650;
const ZOOM_OUT_MS = 500;
/** Zooms closer than this stay in and pan to the next target instead of pulling out and pushing in again. */
const PAN_GAP_MS = 1500;

/**
 * The camera as holds, in time order, for zooms on a screen of this size. Between two holds the render eases from one to
 * the next, so a short gap between zooms becomes a pan. Empty when nothing zooms.
 */
export function cameraShots(zooms: Zoom[], size: Size): Shot[] {
  const sorted = [...zooms].sort((a, b) => a.startMs - b.startMs);
  const wide = (startMs: number, endMs: number): Shot => ({ startMs, endMs, scale: 1, cx: size.w / 2, cy: size.h / 2 });
  // zoomFor's origin keeps the view inside the screen; the point it puts in the middle follows from it.
  const centre = (o: number, full: number, s: number): number => Math.round(o + (full / 2 - o) / s);
  const shots: Shot[] = [];
  sorted.forEach((z, i) => {
    const len = z.endMs - z.startMs;
    const panIn = i > 0 && z.startMs - sorted[i - 1].endMs < PAN_GAP_MS;
    const panOut = i < sorted.length - 1 && sorted[i + 1].startMs - z.endMs < PAN_GAP_MS;
    const last = shots.at(-1)?.endMs ?? 0;
    if (!panIn) shots.push(wide(last, Math.max(last, z.startMs)));
    const startMs = Math.round(Math.max(shots.at(-1)?.endMs ?? 0, z.startMs + Math.min(ZOOM_IN_MS, len * 0.4)));
    const endMs = Math.round(Math.max(startMs, panOut ? z.endMs : z.endMs - Math.min(ZOOM_OUT_MS, len * 0.4)));
    shots.push({ startMs, endMs, scale: z.scale, cx: centre(z.ox, size.w, z.scale), cy: centre(z.oy, size.h, z.scale) });
    if (!panOut) shots.push(wide(z.endMs, z.endMs));
  });
  return shots;
}

/** The deepest zoom a recording of this many pixels across shows sharply on this screen. */
export const sharpZoomOf = (width: number, screen: Size): number => Math.round((width / screen.w) * 100) / 100;

/**
 * Joins a re-recording that started at step from onto the earlier timeline: everything before that step is kept, the
 * new part follows it, with its clips read from file. Both are on the output clock (after loading cuts).
 */
export function spliceTimeline(old: Timeline, part: Timeline, from: number, file: string): Timeline {
  const split = old.steps[from].startMs;
  const before = <T extends Span>(xs: T[] = []): T[] => xs.filter((x) => x.startMs < split).map((x) => ({ ...x, endMs: Math.min(x.endMs, split) }));
  const after = <T extends Span>(xs: T[] = []): T[] => xs.map((x) => ({ ...x, startMs: x.startMs + split, endMs: x.endMs + split }));
  return {
    durationMs: split + part.durationMs,
    cutMs: part.cutMs,
    segments: [
      ...old.segments.filter((g) => g.outMs < split).map((g) => ({ ...g, lenMs: Math.min(g.lenMs, split - g.outMs) })),
      ...part.segments.map((g) => ({ ...g, outMs: g.outMs + split, file })),
    ],
    steps: [...old.steps.slice(0, from), ...after(part.steps)],
    zooms: [...before(old.zooms), ...after(part.zooms)],
    aims: [...before(old.aims), ...after(part.aims)],
    sharpZoom: Math.min(old.sharpZoom ?? Infinity, part.sharpZoom ?? Infinity),
    moves: [...before(old.moves), ...after(part.moves)],
    clicks: [...old.clicks.filter((c) => c.ms < split), ...part.clicks.map((c) => ({ ...c, ms: c.ms + split }))],
    highlights: [...before(old.highlights), ...after(part.highlights)],
  };
}

/** Where output time ms comes from: the recording file and the time in it. */
export function sourceAt(timeline: Timeline, ms: number): { file: string; srcMs: number } | null {
  const g = timeline.segments.find((x) => ms >= x.outMs && ms < x.outMs + x.lenMs);
  return g ? { file: g.file ?? "recording.mp4", srcMs: g.srcMs + (ms - g.outMs) } : null;
}

/** Frame rate a render actually uses: a draft is always 30 fps. */
export const renderFps = (s: Pick<Settings, "fps" | "quality">): number => (s.quality === "draft" ? 30 : s.fps);

/** Frames rendered per second of waiting, per quality, before this computer has rendered once (measured on a 16-thread laptop). */
export const DEFAULT_RENDER_SPEED: Record<Quality, number> = { draft: 23, standard: 18, high: 16 };

/** How long a render of lengthMs takes at speed frames per second. */
export const renderEstimateMs = (lengthMs: number, fps: number, speed: number): number => Math.round(((lengthMs / 1000) * fps * 1000) / speed);

