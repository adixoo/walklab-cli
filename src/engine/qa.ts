// Pulls small still frames from the rendered video for a review: intro, the middle of each step, outro.
// Writes <videoDir>/build/qa/*.jpg (640 px wide, to keep review cheap) and prints what each should show.
// Usage: node qa.js <videoDir>
import { spawnSync } from "node:child_process";
import { mkdir, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "../paths.js";
import type { Timeline, Video } from "./plan.js";

const CLI = path.join(ROOT, "node_modules", "@remotion", "cli", "remotion-cli.js");

export async function qa(videoDir: string): Promise<void> {
  if (!videoDir) throw new Error("Usage: node qa.js <videoDir>");
  const dir = path.resolve(videoDir);
  const props = JSON.parse(await readFile(path.join(dir, "build", "props.json"), "utf8")) as { output: string; introMs: number; outroMs: number; timeline: Timeline };
  const video = JSON.parse(await readFile(path.join(dir, "video.json"), "utf8")) as Video;
  const file = props.output;
  if (!existsSync(file)) throw new Error(`${file} not found. Run render.js first.`);
  const qaDir = path.join(dir, "build", "qa");
  await rm(qaDir, { recursive: true, force: true });
  await mkdir(qaDir, { recursive: true });

  const { introMs, outroMs, timeline } = props;
  const shots: [number, string, string][] = [
    [introMs * 0.7, "intro", `intro card: "${video.app.name}" title${video.app.tagline ? " and tagline" : ""}, icon`],
    ...timeline.steps.map((st, i): [number, string, string] => [introMs + st.endMs - 400, `step${String(i + 1).padStart(2, "0")}`, `${video.steps[i].action} ${video.steps[i].label ?? video.steps[i].target ?? ""}${st.subtitle ? `; caption "${st.subtitle}"` : ""}`]),
    [introMs + timeline.durationMs + outroMs * 0.6, "outro", `outro card: "${video.app.name}"${video.app.link ? `, ${video.app.link}` : ""}`],
  ];
  for (const [ms, name, expect] of shots) {
    const out = path.join(qaDir, `${name}.jpg`);
    const run = spawnSync(process.execPath, [CLI, "ffmpeg", "-loglevel", "error", "-ss", (ms / 1000).toFixed(2), "-i", file, "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "5", "-y", out], { encoding: "utf8" });
    if (run.status !== 0) throw new Error(`Could not grab ${name}: ${run.stderr.trim().split("\n").pop()}`);
    console.log(`${out}\n    should show: ${expect}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  qa(process.argv[2]).catch((err: Error) => {
    console.error(`✗ ${err.message}`);
    process.exitCode = 1;
  });
}
