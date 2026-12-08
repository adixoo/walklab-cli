// Settings resolution (defaults < global < project) and each project's work folder (.walklab/, git-ignored).
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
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
  validateVideo({ url: "/", app: { name: "check" }, steps: [{ action: "goto" }], settings });
}

/** The current script (video.json in the work folder), or null before an agent has written one. */
export function readScript(project: string): Settings | null {
  const file = videoFile(project);
  return existsSync(file) ? (readJson(file) as Settings) : null;
}

/** Saves a script from an agent with the project's settings applied over whatever settings it carried. */
export function writeScript(project: string, script: Settings, settings: Settings): Settings {
  const merged = withSettings(project, { source: project, ...script }, settings);
  validateVideo(merged);
  mkdirSync(workDir(project), { recursive: true });
  writeJson(videoFile(project), merged);
  return merged;
}

/** Re-applies the settings to video.json before each run, so dashboard changes always win. */
export function syncScript(project: string, settings: Settings): void {
  const script = readScript(project);
  if (!script) throw new Error("No script yet. Ask your AI agent to write one (MCP tool save_script).");
  writeJson(videoFile(project), withSettings(project, script, settings));
}

function withSettings(project: string, script: Settings, own: Settings): Settings {
  const settings: Settings = { ...(script.settings as Settings | undefined), ...own };
  // The engine reads relative paths from .walklab/, so a track relative to the project is made absolute; registry names stay bare.
  const music = settings.music as { file?: string } | null | undefined;
  if (music?.file && !path.isAbsolute(music.file) && existsSync(path.join(project, music.file))) {
    settings.music = { ...music, file: path.resolve(project, music.file) };
  }
  return { ...script, settings };
}

/** Adds the work folder to the project's .gitignore once, so recordings and renders never get committed. */
export function ignoreWorkDir(project: string): void {
  const file = path.join(project, ".gitignore");
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (text.split(/\r?\n/).some((line) => line.trim().replace(/\/$/, "") === WORK_DIR)) return;
  const lead = text && !text.endsWith("\n") ? "\n" : "";
  appendFileSync(file, `${lead}# walklab work files\n${WORK_DIR}/\n`);
}
