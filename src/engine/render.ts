// Renders the final video: intro card, framed recording with zoom, captions, voice and music, outro card.
// Reads <videoDir>/video.json and build/{voice,timeline}.json; writes <videoDir>/<name>.<format> and an .srt.
// The quality setting picks the size and compression: draft is half size at 30 fps, for a quick look.
// Usage: node render.js <videoDir>
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runMain } from "./main.js";
import { REGISTRY_DIR, REMOTION_CLI as CLI, ROOT } from "../paths.js";
import { cameraShots, cardMs, clock, INTRO_MIN_MS, OUTRO_MIN_MS, loadStyle, renderFps, screenFor, toSrt, validateVideo, zoomsFor, type Format, type Quality, type Settings, type Timeline, type Video, type VoiceMap } from "./plan.js";
import { saveRenderSpeed } from "./speed.js";
import { googleFont } from "./fonts.js";

// Frames are captured as JPEG (high: 95, as Remotion's default 80 smears small text), then encoded with a low CRF.
const LOOK: Record<Quality, { scale: number; jpeg: number; crf: { mp4: number; webm: number } }> = {
  draft: { scale: 0.5, jpeg: 80, crf: { mp4: 26, webm: 34 } },
  standard: { scale: 1, jpeg: 90, crf: { mp4: 18, webm: 24 } },
  high: { scale: 1, jpeg: 95, crf: { mp4: 14, webm: 18 } },
};
const look = (s: Settings, codec: "mp4" | "webm"): string[] => [`--crf=${LOOK[s.quality].crf[codec]}`, `--jpeg-quality=${LOOK[s.quality].jpeg}`, `--scale=${LOOK[s.quality].scale}`];
const CODEC: Record<Format, (s: Settings) => string[]> = {
  mp4: (s) => ["--codec=h264", ...look(s, "mp4")],
  webm: (s) => ["--codec=vp9", ...look(s, "webm")],
  gif: (s) => ["--codec=gif", `--every-nth-frame=${renderFps(s) / 15}`, "--scale=0.5"], // GIFs balloon at full size and frame rate
};

// Each render tab decodes the recording on its own, so more tabs fight over decoding: on a 16-thread machine 4 tabs took
// 60 s where Remotion's default 8 took 86 s and 16 took 172 s. A quarter of the threads, at most 4.
const TABS = Math.min(4, Math.max(1, Math.floor(availableParallelism() / 4)));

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

/** The caption font for the composition: the downloaded font's files copied into the build folder. */
async function fontProps(family: string, weight: number, build: string) {
  const font = await googleFont(family, weight);
  if (font.faces.length) await mkdir(path.join(build, "fonts"), { recursive: true });
  const faces = await Promise.all(
    font.faces.map(async (f) => {
      const name = `fonts/${path.basename(path.dirname(f.file))}-${path.basename(f.file)}`;
      await copyFile(f.file, path.join(build, name));
      return { url: name, unicodeRange: f.unicodeRange };
    }),
  );
  return { family: font.family, weight: font.weight, faces };
}

/** The weights remotion/TitleCard.tsx draws its text in: tagline, link, app name. */
const CARD_WEIGHTS = [500, 600, 800];

/** A bare track name like "wintry.mp3" that is not in the video folder comes from registry/music. */
const musicBase = (file: string, dir: string): string => (existsSync(path.resolve(dir, file)) ? dir : path.join(REGISTRY_DIR, "music"));

/**
 * The recording's timeline with everything that is not the recording itself taken from the script as it is now: captions,
 * callouts, voice clips and zooms. So changing those needs only a new render, not a new recording.
 */
export function fromScript(timeline: Timeline, video: Video, voice: VoiceMap): Timeline {
  const screen = screenFor(video.settings.aspect, video.settings.frame);
  const zooms = timeline.aims ? zoomsFor(timeline.aims, video.steps, screen, video.settings.zoom) : timeline.zooms; // recordings made before aims keep their zooms
  return {
    ...timeline,
    steps: timeline.steps.map((st, i) => ({ ...st, subtitle: video.steps[i]?.subtitle ?? null, position: video.steps[i]?.subtitlePosition ?? null, voice: voice[`step${i + 1}`]?.src ?? null })),
    zooms,
    camera: cameraShots(zooms, screen),
    highlights: timeline.highlights.map((h) => (h.step === undefined ? h : { ...h, callout: video.steps[h.step]?.callout ?? null })),
  };
}

/** What the Remotion composition gets, written to build/props.json. The dashboard's player gets the same props. */
export async function writeProps(dir: string) {
  const build = path.join(dir, "build");
  const video = validateVideo(await readJson(path.join(dir, "video.json")));
  if (!existsSync(path.join(build, "timeline.json"))) throw new Error("build/timeline.json is missing. Run record.js first.");
  const voice = existsSync(path.join(build, "voice.json")) ? await readJson<VoiceMap>(path.join(build, "voice.json")) : {};
  const timeline = fromScript(await readJson<Timeline>(path.join(build, "timeline.json")), video, voice);
  const s = video.settings;

  const out = path.join(dir, `${slug(video.app.name)}.${s.format}`);
  const captionStyle = loadStyle("captions", s.captionStyle);
  const props = {
    output: out, // read by qa.js
    settings: { ...s, fps: renderFps(s) },
    app: video.app,
    url: video.url,
    iconSrc: await asset(video.app.icon, video.source ?? dir, build, "icon"), // the script names it from the app folder, e.g. public/logo.svg
    musicSrc: s.music ? await asset(s.music.file, musicBase(s.music.file, dir), build, "music") : null,
    musicVolume: s.music?.volume ?? 0.18,
    introVoice: voice.intro?.src ?? null,
    outroVoice: voice.outro?.src ?? null,
    introMs: cardMs(voice.intro?.ms ?? 0, INTRO_MIN_MS),
    outroMs: cardMs(voice.outro?.ms ?? 0, OUTRO_MIN_MS),
    captionStyle,
    captionFont: await fontProps(s.font, Number(captionStyle.fontWeight ?? 600), build),
    cardFont: await Promise.all(CARD_WEIGHTS.map((w) => fontProps(s.font, w, build))),
    bgStyle: loadStyle("backgrounds", s.background),
    timeline,
  };
  await writeFile(path.join(build, "props.json"), JSON.stringify(props));
  return { props, video, timeline };
}

export async function render(videoDir: string): Promise<void> {
  if (!videoDir) throw new Error("Usage: node render.js <videoDir>");
  const dir = path.resolve(videoDir);
  const build = path.join(dir, "build");
  const { props, video, timeline } = await writeProps(dir);
  const s = video.settings;
  const out = props.output;
  const total = props.introMs + timeline.durationMs + props.outroMs;
  console.log(`Rendering at ${s.quality} quality, ${renderFps(s)} fps`);

  // cwd is the package root: Remotion downloads its headless browser next to the nearest package.json of cwd.
  const args = [CLI, "render", "remotion/index.ts", "Walkthrough", out, `--public-dir=${build}`, `--props=${path.join(build, "props.json")}`, `--concurrency=${TABS}`, ...CODEC[s.format](s)];
  const started = Date.now();
  const run = spawnSync(process.execPath, args, { cwd: ROOT, stdio: "inherit" });
  if (run.status !== 0) throw new Error("Remotion render failed (see output above)");
  if (s.format !== "gif") saveRenderSpeed(s.quality, ((total / 1000) * renderFps(s)) / ((Date.now() - started) / 1000));

  const captions = timeline.steps.filter((st) => st.subtitle).map((st) => ({ text: st.subtitle as string, startMs: st.startMs, endMs: st.endMs }));
  if (captions.length) await writeFile(out.replace(/\.\w+$/, ".srt"), toSrt(captions, props.introMs));
  console.log(`\nVideo: ${out}  (${clock(total)})`);
  if (s.maxSeconds && total > s.maxSeconds * 1000) console.log(`⚠ ${((total - s.maxSeconds * 1000) / 1000).toFixed(1)} s over the ${s.maxSeconds} s limit`);
}

runMain(import.meta.url, () => render(process.argv[2]));
