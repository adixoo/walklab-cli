// Prints video.json as a plain-text script for the user to approve: what is shown, what is said, and when.
// Usage: node script.js <videoDir>
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { cardMs, clock, estimateMs, INTRO_MIN_MS, OUTRO_MIN_MS, speakMs, stepMs, validateVideo, wantsHighlight, type Action, type Step, type Video, type VoiceMap } from "./plan.js";

const DOES: Record<Action, (s: Step) => string> = {
  goto: (s) => `Open ${s.url ?? "the page"}`,
  click: (s) => `Click ${s.label ?? s.target}`,
  hover: (s) => `Point at ${s.label ?? s.target}`,
  type: (s) => `Type "${s.text}" into ${s.label ?? s.target}`,
  press: (s) => `Press ${s.key}`,
  scroll: (s) => `Scroll ${(s.by ?? 0) > 0 ? "down" : "up"}`,
  scrollTo: (s) => `Scroll to ${s.label ?? s.target}`,
  wait: () => "Pause",
};

/** Builds the script text. voice is voice.json's content, or null before clips exist. */
export function scriptText(video: Video, voice: VoiceMap | null = null): string {
  const s = video.settings;
  const voiced = s.voice.provider !== "none";
  const said = (key: string, text: string | undefined): number => voice?.[key]?.ms ?? (voiced ? speakMs(text) : 0);
  const lineLabel = voiced ? (s.captions === "off" ? "Voice" : "Voice + caption") : "Caption";
  const total = estimateMs(video, voice);
  const out = [
    `VIDEO SCRIPT: ${video.app.name}`,
    `${s.aspect} · ${s.fps} fps · ${s.frame} frame · zoom ${s.zoom} · ${s.format} · voice: ${voiced ? `${s.voice.provider}${s.voice.voice ? ` (${s.voice.voice})` : ""}` : "none"} · music: ${s.music ? path.basename(s.music.file) : "none"}`,
    `Length: about ${clock(total)}${s.maxSeconds ? ` (limit ${clock(s.maxSeconds * 1000)})` : " (auto)"}${voice ? "" : ", estimated before voice is made"}`,
    "",
  ];
  let t = 0;
  const intro = cardMs(said("intro", video.intro), INTRO_MIN_MS);
  out.push(`${clock(t).padStart(5)}  INTRO (${(intro / 1000).toFixed(1)} s)`, `       Shows: ${video.app.icon ? "app icon, " : "monogram, "}"${video.app.name}"${video.app.tagline ? `, "${video.app.tagline}"` : ""}`);
  if (video.intro) out.push(`       ${voiced ? "Voice" : "(not spoken)"}: "${video.intro}"`);
  t += intro;
  out.push("", `${clock(t).padStart(5)}  WALKTHROUGH`);
  video.steps.forEach((step, i) => {
    const zoom = step.zoom === false || s.zoom === "off" || !["hover", "click", "type"].includes(step.action) ? "" : " (zoom in)";
    const lit = wantsHighlight(step) ? ` [highlight${step.callout ? `: "${step.callout}"` : ""}]` : "";
    out.push(`${clock(t).padStart(5)}  ${i + 1}. ${DOES[step.action](step)}${zoom}${lit}`);
    if (step.subtitle) out.push(`       ${lineLabel}: "${step.subtitle}"`);
    t += stepMs(step, said(`step${i + 1}`, step.subtitle));
  });
  out.push("", `${clock(total - cardMs(said("outro", video.outro), OUTRO_MIN_MS)).padStart(5)}  OUTRO`, `       Shows: "${video.app.name}"${video.app.tagline ? `, "${video.app.tagline}"` : ""}${video.app.link ? `, ${video.app.link}` : ""}`);
  if (video.outro) out.push(`       ${voiced ? "Voice" : "(not spoken)"}: "${video.outro}"`);
  out.push(`${clock(total).padStart(5)}  END`);
  return out.join("\n");
}

/** Reads <videoDir>/video.json (and build/voice.json when present) and returns the script text. */
export function script(videoDir: string): string {
  const dir = path.resolve(videoDir ?? "");
  const video = validateVideo(JSON.parse(readFileSync(path.join(dir, "video.json"), "utf8")));
  const voiceFile = path.join(dir, "build", "voice.json");
  return scriptText(video, existsSync(voiceFile) ? (JSON.parse(readFileSync(voiceFile, "utf8")) as VoiceMap) : null);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(script(process.argv[2]));
  } catch (err) {
    console.error(`✗ ${(err as Error).message}`);
    process.exitCode = 1;
  }
}
