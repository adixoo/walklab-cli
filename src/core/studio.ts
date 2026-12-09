// Remotion Studio previews of a project's video: cheap to open, since nothing is encoded, and live as settings change.
// One per project. The studio watches build/props.json, so a change only rewrites that file.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { freePort, killTree, waitReady } from "../engine/app.js";
import { writeProps } from "../engine/render.js";
import { REMOTION_CLI as CLI, ROOT } from "../paths.js";
import { syncScript, workDir } from "./config.js";
import type { Settings } from "./db.js";

const open = new Map<string, { child: ChildProcess; url: string }>();

/** Writes what the preview shows, from the script and settings as they are now. */
async function writeLatest(project: string, settings: Settings): Promise<void> {
  if (!existsSync(path.join(workDir(project), "build", "timeline.json"))) throw new Error("Record the video first: the preview plays the recording.");
  syncScript(project, settings);
  await writeProps(workDir(project));
}

/** The address of the project's open preview, or null. */
export const studioUrl = (project: string): string | null => open.get(project)?.url ?? null;

/** Opens the preview (or reuses the open one) and returns its address. */
export async function openStudio(project: string, settings: Settings): Promise<string> {
  await writeLatest(project, settings);
  const running = open.get(project);
  if (running) return running.url;
  const build = path.join(workDir(project), "build");
  const port = await freePort();
  // cwd is the package root, where remotion.config.ts is.
  const args = [CLI, "studio", "remotion/index.ts", `--props=${path.join(build, "props.json")}`, `--public-dir=${build}`, `--port=${port}`, "--no-open"];
  const child = spawn(process.execPath, args, { cwd: ROOT, stdio: "ignore", windowsHide: true, detached: process.platform !== "win32" });
  await waitReady(`http://localhost:${port}`, child, "The preview");
  const url = `http://localhost:${port}/Walkthrough`;
  open.set(project, { child, url });
  child.on("exit", () => {
    if (open.get(project)?.child === child) open.delete(project);
  });
  return url;
}

/** Shows the latest script and settings in an open preview. Does nothing when none is open. */
export async function refreshStudio(project: string, settings: Settings): Promise<void> {
  if (!open.has(project)) return;
  await writeLatest(project, settings).catch((err: Error) => console.error(`Preview of ${project} not updated: ${err.message}`));
}

export function closeStudio(project: string): void {
  const running = open.get(project);
  if (!running) return;
  open.delete(project);
  killTree(running.child);
}

export function closeAllStudios(): void {
  for (const project of [...open.keys()]) closeStudio(project);
}
