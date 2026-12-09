// Labels and fixed choices shown in the dashboard.
import type { ProjectRow, Quality } from "./types";

export const DEFAULT_BRAND = "#0b5d7a";
export const POLL_MS = 1500;
export const SAMPLE = "Track every order in one place";
export const MCP_COMMAND = "claude mcp add walklab -- npx -y walklab mcp";

export const ASPECTS: Record<string, string> = { "16:9": "YouTube & web", "9:16": "Shorts, Reels, TikTok", "1:1": "Square posts" };
export const FRAME_LABELS: Record<string, string> = { plain: "No frame", browser: "Browser", app: "App window", laptop: "Laptop", desktop: "Desktop" };
export const ZOOMS: Record<string, string> = { off: "No zoom", subtle: "Subtle", strong: "Close up" };
export const CAPTION_SPOTS: Record<string, string> = { bottom: "Bottom", top: "Top", off: "No captions" };
export const CAPTION_SIZES: [number, string][] = [[0.8, "Small"], [1, "Medium"], [1.2, "Large"], [1.4, "Extra large"]];
export const QUALITY: [Quality, string][] = [["draft", "Draft"], ["standard", "Standard"], ["high", "High"]];
export const LENGTHS: [number | null, string][] = [[null, "Auto"], [30, "30 s"], [60, "60 s"], [90, "90 s"], [120, "2 min"]];

export const VOICES: [string, string][] = [
  ["none", "No voice"],
  ["piper", "Piper · free, offline"],
  ["elevenlabs", "ElevenLabs"],
  ["sarvam", "Sarvam · Indian languages"],
];
export const GENDERS: [string, string][] = [["", "Any"], ["female", "Female"], ["male", "Male"]];
export const DEFAULT_VOICE: Record<string, string> = { sarvam: "shubh", elevenlabs: "JBFqnCBsd6RMkjVDRZzb" };
export const SARVAM_LANGS = ["en-IN", "hi-IN", "bn-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN", "mr-IN", "gu-IN", "pa-IN", "od-IN"];

export const PIPELINE: { step: string; title: string; what: string }[] = [
  { step: "build", title: "Build", what: "A fresh production build of your app, so the video shows what users get." },
  { step: "preview", title: "Script", what: "Every scene, what is said and when. Your agent writes it." },
  { step: "voice", title: "Voice", what: "Each caption read aloud. Skipped when the voice is off." },
  { step: "record", title: "Record", what: "A real browser clicks through your app. Loading waits are cut." },
  { step: "render", title: "Render", what: "Intro, the recording in its frame, captions, sound and outro." },
];

/** Names the project and its folder, so an agent opened somewhere else still knows which app is meant. */
export const agentPrompt = (p: ProjectRow): string => `Make a walkthrough video of my app "${p.name}" (folder: ${p.path}) with walklab.`;
