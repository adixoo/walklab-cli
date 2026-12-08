// Renders the final video: intro card, framed recording with zoom, captions, voice and music, outro card.
// Reads <videoDir>/video.json and build/{voice,timeline}.json; writes <videoDir>/<name>.<format> and an .srt.
// Usage: node render.js <videoDir>
import { spawnSync } from "node:child_process";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { REGISTRY_DIR, ROOT } from "../paths.js";
import { cardMs, clock, INTRO_MIN_MS, OUTRO_MIN_MS, loadStyle, toSrt, validateVideo, type Format, type Timeline, type VoiceMap } from "./plan.js";

const CLI = path.join(ROOT, "node_modules", "@remotion", "cli", "remotion-cli.js");
// Frames are captured as JPEG at 95 quality (Remotion's default 80 smears small text), then encoded with a low CRF.
const QUALITY = ["--jpeg-quality=95"];
const CODEC: Record<Format, (fps: number) => string[]> = {
  mp4: () => ["--codec=h264", "--crf=16", ...QUALITY],
  webm: () => ["--codec=vp9", "--crf=20", ...QUALITY],
  gif: (fps) => ["--codec=gif", `--every-nth-frame=${fps / 15}`, "--scale=0.5"], // GIFs balloon at full size and frame rate
};

const readJson = async <T>(file: string): Promise<T> => JSON.parse(await readFile(file, "utf8")) as T;
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "video";

/** Copies a local file into the build folder (Remotion serves only that folder) and returns its name; passes web URLs through. */
async function asset(ref: string | undefined, base: string, build: string, name: string): Promise<string | null> {
  if (!ref) return null;
  if (/^https?:\/\//i.test(ref)) return ref;
  const file = ref.startsWith("file://") ? fileURLToPath(ref) : path.resolve(base, ref);
  if (!existsSync(file)) throw new Error(`File not found: ${file}`);
  const out = `${name}${path.extname(file).toLowerCase()}`;
  await copyFile(file, path.join(build, out));
  return out;
}

/** A bare track name like "wintry.mp3" that is not in the video folder comes from registry/music. */
const musicBase = (file: string, dir: string): string => (existsSync(path.resolve(dir, file)) ? dir : path.join(REGISTRY_DIR, "music"));

export async function render(videoDir: string): Promise<void> {
  if (!videoDir) throw new Error("Usage: node render.js <videoDir>");
  const dir = path.resolve(videoDir);
  const build = path.join(dir, "build");
  const video = validateVideo(await readJson(path.join(dir, "video.json")));
  if (!existsSync(path.join(build, "timeline.json"))) throw new Error("build/timeline.json is missing. Run record.js first.");
  const timeline = await readJson<Timeline>(path.join(build, "timeline.json"));
  const voice = existsSync(path.join(build, "voice.json")) ? await readJson<VoiceMap>(path.join(build, "voice.json")) : {};
  const s = video.settings;

  const out = path.join(dir, `${slug(video.app.name)}.${s.format}`);
  const props = {
    output: out, // read by qa.js
    settings: s,
    app: video.app,
    url: video.url,
    iconSrc: await asset(video.app.icon, dir, build, "icon"),
    musicSrc: s.music ? await asset(s.music.file, musicBase(s.music.file, dir), build, "music") : null,
    musicVolume: s.music?.volume ?? 0.18,
    introVoice: voice.intro?.src ?? null,
    outroVoice: voice.outro?.src ?? null,
    introMs: cardMs(voice.intro?.ms ?? 0, INTRO_MIN_MS),
    outroMs: cardMs(voice.outro?.ms ?? 0, OUTRO_MIN_MS),
    captionStyle: loadStyle("captions", s.captionStyle),
    bgStyle: loadStyle("backgrounds", s.background),
    timeline,
  };
  await writeFile(path.join(build, "props.json"), JSON.stringify(props));

  // cwd is the package root: Remotion downloads its headless browser next to the nearest package.json of cwd.
  const args = [CLI, "render", "remotion/index.ts", "Walkthrough", out, `--public-dir=${build}`, `--props=${path.join(build, "props.json")}`, ...CODEC[s.format](s.fps)];
  const run = spawnSync(process.execPath, args, { cwd: ROOT, stdio: "inherit" });
  if (run.status !== 0) throw new Error("Remotion render failed (see output above)");

  const captions = timeline.steps.filter((st) => st.subtitle).map((st) => ({ text: st.subtitle as string, startMs: st.startMs, endMs: st.endMs }));
  if (captions.length) await writeFile(out.replace(/\.\w+$/, ".srt"), toSrt(captions, props.introMs));
  const total = props.introMs + timeline.durationMs + props.outroMs;
  console.log(`\nVideo: ${out}  (${clock(total)})`);
  if (s.maxSeconds && total > s.maxSeconds * 1000) console.log(`⚠ ${((total - s.maxSeconds * 1000) / 1000).toFixed(1)} s over the ${s.maxSeconds} s limit`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  render(process.argv[2]).catch((err: Error) => {
    console.error(`\n✗ ${err.message}`);
    process.exitCode = 1;
  });
}
