// Labels and fixed choices shown in the dashboard.
import type { Format, ProjectRow, Quality } from "./types";

export const DEFAULT_BRAND = "#0b5d7a";
export const POLL_MS = 1500;
/** The versions panel's width in px: what it starts at, and how far it can be dragged. */
export const VERSIONS_PANEL = { width: 360, min: 280, max: 640, step: 16 };
export const SAMPLE = "Track every order in one place";

export const ASPECTS: Record<string, string> = { "16:9": "YouTube & web", "9:16": "Shorts, Reels, TikTok", "1:1": "Square posts" };
export const FRAME_LABELS: Record<string, string> = { plain: "No frame", browser: "Browser", app: "App window", laptop: "Laptop", desktop: "Desktop" };
export const ZOOMS: Record<string, string> = { off: "No zoom", subtle: "Subtle", strong: "Close up" };
export const CAPTION_SPOTS: Record<string, string> = { bottom: "Bottom", top: "Top", off: "No captions" };
export const CAPTION_SIZES: [number, string][] = [[0.8, "Small"], [1, "Medium"], [1.2, "Large"], [1.4, "Extra large"]];
/** The qualities the dashboard offers: draft is left out. */
export const QUALITY: [Quality, string][] = [["standard", "Standard"], ["high", "High"]];
export const FORMATS: [Format, string][] = [["mp4", "MP4"], ["webm", "WebM"], ["gif", "GIF"]];
export const LENGTHS: [number | null, string][] = [[null, "Auto"], [30, "30 s"], [60, "60 s"], [90, "90 s"], [120, "2 min"]];
/** The length limits, in seconds, that the engine accepts (validateVideo in src/engine/plan.ts). */
export const LENGTH_RANGE = { min: 10, max: 900 };

export const VOICES: [string, string][] = [
  ["none", "No voice"],
  ["piper", "Piper · free, offline"],
  ["elevenlabs", "ElevenLabs"],
  ["sarvam", "Sarvam · Indian languages"],
];
export const GENDERS: [string, string][] = [["", "Any"], ["female", "Female"], ["male", "Male"]];
export const DEFAULT_VOICE: Record<string, string> = { sarvam: "shubh", elevenlabs: "JBFqnCBsd6RMkjVDRZzb" };
export const SARVAM_LANGS: [string, string][] = [
  ["en-IN", "English"], ["hi-IN", "Hindi"], ["bn-IN", "Bengali"], ["ta-IN", "Tamil"], ["te-IN", "Telugu"], ["kn-IN", "Kannada"],
  ["ml-IN", "Malayalam"], ["mr-IN", "Marathi"], ["gu-IN", "Gujarati"], ["pa-IN", "Punjabi"], ["od-IN", "Odia"],
];

/** Names the project and its folder, so an agent opened somewhere else still knows which app is meant. */
export const agentPrompt = (p: ProjectRow): string => `Make a walkthrough video of my app "${p.name}" (folder: ${p.path}) with walklab. Run "walklab help" first if you have no walklab skill.`;
