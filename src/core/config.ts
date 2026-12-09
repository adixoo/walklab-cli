// Settings resolution (defaults < global < project) and each project's work folder (.walklab/, git-ignored).
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withKnownFont } from "../engine/fonts.js";
import { DEFAULT_SETTINGS, validateVideo } from "../engine/plan.js";
import type { Settings, Store } from "./db.js";

export const WORK_DIR = ".walklab";

export const workDir = (project: string): string => path.join(project, WORK_DIR);
const videoFile = (project: string) => path.join(workDir(project), "video.json");

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));
const writeJson = (file: string, data: unknown) => writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);

/** What a project renders with: defaults, then global settings, then its own overrides. Same order the dashboard shows. */
export const effectiveSettings = (store: Store, id: number): Settings => ({ ...DEFAULT_SETTINGS, ...store.settings("global"), ...store.settings(id) });

/**
 * Throws a readable error when settings are invalid. Reuses the engine's video.json validation on a stand-in plan,
 * so the dashboard and the renderer can never disagree about what is allowed.
 */
export function checkSettings(settings: Settings): void {
  const unknown = Object.keys(settings).filter((k) => !(k in DEFAULT_SETTINGS));
  if (unknown.length) throw new Error(`Unknown setting ${unknown.join(", ")}. Settings are: ${Object.keys(DEFAULT_SETTINGS).join(", ")}`);
  validateVideo({ url: "/", app: { name: "check" }, steps: [{ action: "goto" }], settings });
}

/** The current script (video.json in the work folder), or null before an agent has written one. */
export function readScript(project: string): Settings | null {
  const file = videoFile(project);
  if (!existsSync(file)) return null;
  const script = readJson(file) as Settings;
  return script.settings ? { ...script, settings: withKnownFont(script.settings as Settings) } : script; // an older video.json says captionFont
}

/** Saves a script from an agent with the project's settings applied over whatever settings it carried. */
export function writeScript(project: string, script: Settings, settings: Settings): Settings {
  const merged = withSettings(project, { source: project, ...script }, settings);
  validateVideo(merged);
  mkdirSync(workDir(project), { recursive: true });
  writeJson(videoFile(project), merged);
  return merged;
}

/** The script as the next run will see it: video.json with the current settings applied. Null before there is one. */
export function currentScript(project: string, settings: Settings): Settings | null {
  const script = readScript(project);
  return script && withSettings(project, script, settings);
}

/** Re-applies the settings to video.json before each run, so dashboard changes always win. */
export function syncScript(project: string, settings: Settings): void {
  const script = currentScript(project, settings);
  if (!script) throw new Error("No script yet. Ask your AI agent to write one and save it with: walklab script <file>");
  writeJson(videoFile(project), script);
}

function withSettings(project: string, script: Settings, own: Settings): Settings {
  const settings: Settings = withKnownFont({ ...(script.settings as Settings | undefined), ...own }); // drops captionFont from an older video.json
  // The engine reads relative paths from .walklab/, so a track relative to the project is made absolute; registry names stay bare.
  const music = settings.music as { file?: string } | null | undefined;
  if (music?.file && !path.isAbsolute(music.file) && existsSync(path.join(project, music.file))) {
    settings.music = { ...music, file: path.resolve(project, music.file) };
  }
  return { ...script, settings };
}

/** Size of the work folder and how many videos are in it (versions included), for the Remove confirmation. */
export function workFiles(project: string): { bytes: number; videos: number } {
  const dir = workDir(project);
  if (!existsSync(dir)) return { bytes: 0, videos: 0 };
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
  return {
    bytes: files.reduce((sum, f) => sum + statSync(path.join(f.parentPath, f.name)).size, 0),
    videos: files.filter((f) => /\.(mp4|webm|gif)$/i.test(f.name) && f.name !== "recording.mp4").length,
  };
}

/** Deletes the work folder (.walklab) and nothing else: the app's own files stay. */
export function deleteWorkFiles(project: string): void {
  rmSync(workDir(project), { recursive: true, force: true, maxRetries: 3 });
}

/** Adds the work folder to the project's .gitignore once, so recordings and renders never get committed. */
export function ignoreWorkDir(project: string): void {
  const file = path.join(project, ".gitignore");
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (text.split(/\r?\n/).some((line) => line.trim().replace(/\/$/, "") === WORK_DIR)) return;
  const lead = text && !text.endsWith("\n") ? "\n" : "";
  appendFileSync(file, `${lead}# walklab work files\n${WORK_DIR}/\n`);
}
