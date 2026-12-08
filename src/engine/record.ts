/// <reference lib="dom" />
// Plays a video.json in a real browser like a person would and records the screen through Chrome's screencast
// (sharp JPEG frames at up to 60 fps, timestamped), then encodes them at high quality.
// Writes <videoDir>/build/recording.mp4 and timeline.json (step times, captions, voice clips, zooms, pointer moves, clicks).
// The pointer and click ripples are not in the recording: the renderer draws them from the timeline.
// Usage: node record.js <videoDir> [--headed]
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { BrowserContext, Page } from "playwright-core";
import { ROOT } from "../paths.js";
import { startApp } from "./app.js";
import { openPage } from "./browser.js";
import { PAGE_SCRIPT } from "./page.js";
import { applyCuts, highlightFor, holdFor, screenFor, TAIL_MS, validateVideo, wantsHighlight, zoomFor, type Highlight, type Move, type Click, type Span, type Step, type TimelineStep, type VoiceMap, type Zoom } from "./plan.js";

const CLI = path.join(ROOT, "node_modules", "@remotion", "cli", "remotion-cli.js");
const TARGET_TIMEOUT_MS = 10000;
const SCROLL_MAX_MS = 2500;
const JPEG_QUALITY = 95;
const CRF = 12; // near-lossless; the final render compresses again
// Fixed: the output frame rate (settings.fps) is Remotion's job; it samples this file at 30 or 60.
const RECORDING_FPS = 60;
const LOAD_ACTIONS = new Set(["goto", "click", "type", "press"]); // actions that can start loading
const COUNTED = new Set(["document", "script", "stylesheet", "fetch", "xhr", "image", "font"]); // not websockets or event streams
const QUIET_MS = 400; // no requests for this long = loaded
const SETTLE_MAX_MS = 15000;
const MIN_CUT_MS = 800; // shorter waits stay in the video
const KEEP_MS = 250; // keep the start of the wait so the viewer sees the click land

interface Net { quietSince: number; busy: () => boolean }
interface Pointer { x: number; y: number; scale: number; t0: number; moves: Move[]; clicks: Click[] }
interface Target { box: { x: number; y: number; width: number; height: number }; hand: boolean }
interface Frame { file: string; at: number }

/** Counts the page's requests in flight, so the recorder knows when loading is over. */
function trackNetwork(page: Page): Net {
  const live = new Set<unknown>();
  const net: Net = { quietSince: Date.now(), busy: () => live.size > 0 };
  page.on("request", (r) => { if (COUNTED.has(r.resourceType())) live.add(r); });
  const done = (r: unknown): void => { if (live.delete(r) && live.size === 0) net.quietSince = Date.now(); };
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  return net;
}

/** Waits until the page stops loading; returns when it went quiet (ms epoch), or null if nothing loaded. */
async function settle(page: Page, net: Net, since: number): Promise<number | null> {
  await page.waitForTimeout(120); // let the action's requests start
  const until = Date.now() + SETTLE_MAX_MS;
  while (Date.now() < until && (net.busy() || Date.now() - net.quietSince < QUIET_MS)) await page.waitForTimeout(50);
  return net.quietSince > since ? Math.min(Date.now(), net.quietSince + 150) : null; // +150 ms lets the result paint
}

/** Saves every screencast frame to disk with its capture time. Frames only arrive when the screen changes. */
async function startCapture(context: BrowserContext, page: Page, dir: string): Promise<{ frames: Frame[]; stop: () => Promise<void> }> {
  const cdp = await context.newCDPSession(page);
  const frames: Frame[] = [];
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const file = path.join(dir, `${String(frames.length).padStart(6, "0")}.jpg`);
    writeFileSync(file, Buffer.from(data, "base64"));
    frames.push({ file, at: (metadata.timestamp ?? 0) * 1000 });
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {}); // fails only once the page is closing
  });
  // shortcut: a navigation to another site can end the screencast in some Chrome versions; walkthroughs stay on one app.
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: JPEG_QUALITY, everyNthFrame: 1 });
  return { frames, stop: async () => { await cdp.send("Page.stopScreencast"); } };
}

/** Turns timestamped frames into a constant-frame-rate MP4 starting at t0. */
function encode(frames: Frame[], t0: number, durationMs: number, fps: number, out: string, listFile: string): void {
  const first = Math.max(0, frames.findLastIndex((f) => f.at <= t0));
  const kept = frames.slice(first).map((f, i) => ({ file: f.file, ms: i === 0 ? 0 : Math.max(0, f.at - t0) }));
  if (!kept.length) throw new Error("The browser sent no frames to record");
  const q = (f: string): string => `file '${f.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`;
  const lines = kept.flatMap((f, i) => [q(f.file), `duration ${(((kept[i + 1]?.ms ?? durationMs) - f.ms) / 1000).toFixed(4)}`]);
  writeFileSync(listFile, [...lines, q(kept[kept.length - 1].file)].join("\n")); // concat needs the last file twice to honour its duration
  const args = ["ffmpeg", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listFile, "-fps_mode", "cfr", "-r", String(fps), "-c:v", "libx264", "-preset", "medium", "-crf", String(CRF), "-pix_fmt", "yuv420p", "-y", out];
  const run = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`Encoding the recording failed: ${run.stderr.trim().split("\n").pop()}`);
}

const easeInOut = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Moves the real mouse (for hover effects) along an eased path and logs the move for the drawn pointer. */
async function glide(page: Page, ptr: Pointer, x: number, y: number, hand: boolean): Promise<void> {
  const from = { x: ptr.x, y: ptr.y };
  const ms = Math.min(900, Math.max(350, Math.hypot(x - from.x, y - from.y) * 0.6));
  const start = Date.now();
  for (let t = 0; t < 1; ) {
    t = Math.min(1, (Date.now() - start) / ms);
    const e = easeInOut(t);
    await page.mouse.move(from.x + (x - from.x) * e, from.y + (y - from.y) * e);
    if (t < 1) await page.waitForTimeout(16);
  }
  ptr.moves.push({ startMs: start - ptr.t0, endMs: Date.now() - ptr.t0, x0: from.x * ptr.scale, y0: from.y * ptr.scale, x1: x * ptr.scale, y1: y * ptr.scale, hand });
  ptr.x = x;
  ptr.y = y;
}

/** Brings the target on screen; returns its box (viewport pixels) and whether it shows a hand pointer. */
async function locate(page: Page, selector: string): Promise<Target> {
  const el = page.locator(selector).first();
  await el.waitFor({ state: "visible", timeout: TARGET_TIMEOUT_MS });
  await el.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  const box = await el.boundingBox();
  if (!box) throw new Error(`"${selector}" has no visible box`);
  const hand = await el.evaluate((e) => getComputedStyle(e).cursor === "pointer" || !!e.closest("a[href], button, [role=button], label, summary"));
  return { box, hand };
}

const center = (b: Target["box"]): { x: number; y: number } => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

async function clickAt(page: Page, ptr: Pointer, { box, hand }: Target): Promise<void> {
  const p = center(box);
  await glide(page, ptr, p.x, p.y, hand);
  await page.waitForTimeout(150);
  ptr.clicks.push({ ms: Date.now() - ptr.t0, x: p.x * ptr.scale, y: p.y * ptr.scale });
  await page.mouse.down();
  await page.waitForTimeout(90);
  await page.mouse.up();
}

/** Runs one step. Returns the target box for steps that point at something (used for auto zoom). */
async function runStep(page: Page, ptr: Pointer, step: Step, startUrl: string): Promise<Target["box"] | null> {
  const target = step.target ?? "";
  switch (step.action) {
    case "goto":
      await page.goto(step.url ? new URL(step.url, startUrl).href : startUrl, { waitUntil: "load" });
      return null;
    case "hover": {
      const t = await locate(page, target);
      await glide(page, ptr, center(t.box).x, center(t.box).y, t.hand);
      return t.box;
    }
    case "click": {
      const t = await locate(page, target);
      await clickAt(page, ptr, t);
      return t.box;
    }
    case "type": {
      const t = await locate(page, target);
      await clickAt(page, ptr, { ...t, hand: false }); // text fields show a text caret, not a hand
      await page.keyboard.type(String(step.text), { delay: 80 });
      return t.box;
    }
    case "press":
      await page.keyboard.press(step.key ?? "");
      return null;
    case "scroll":
      await page.evaluate((by) => window.scrollBy({ top: by, behavior: "smooth" }), Number(step.by));
      await page.waitForTimeout(700);
      return null;
    case "scrollTo":
      // Glide the section to the top of the screen, like a presenter scrolling down.
      await page.locator(target).first().waitFor({ state: "attached", timeout: TARGET_TIMEOUT_MS });
      await page.locator(target).first().evaluate((el, maxMs) => new Promise<void>((done) => {
        window.addEventListener("scrollend", () => done(), { once: true });
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        setTimeout(done, maxMs); // no scrollend fires when it is already in place
      }), SCROLL_MAX_MS);
      await page.waitForTimeout(200);
      return null;
    case "wait":
      await page.waitForTimeout(Number(step.ms));
      return null;
  }
}

export async function record(videoDir: string, headed = false): Promise<void> {
  if (!videoDir) throw new Error("Usage: node record.js <videoDir>");
  const dir = path.resolve(videoDir);
  const build = path.join(dir, "build");
  const video = validateVideo(JSON.parse(await readFile(path.join(dir, "video.json"), "utf8")));
  const voiceFile = path.join(build, "voice.json");
  const voice: VoiceMap = existsSync(voiceFile) ? JSON.parse(await readFile(voiceFile, "utf8")) : {};
  if (video.settings.voice.provider !== "none" && !existsSync(voiceFile)) throw new Error("Voice is on but build/voice.json is missing. Run tts.js first.");
  // The screencast sends CSS-pixel frames whatever the device scale, so the tall layout is captured at phone size and
  // scaled up 2x by the renderer. shortcut: text is a little soft on 9:16; upgrade to per-frame screenshots if that matters.
  const screen = screenFor(video.settings.aspect, video.settings.frame);
  const framesDir = path.join(build, ".frames");

  await rm(framesDir, { recursive: true, force: true });
  await mkdir(framesDir, { recursive: true });

  // An app folder is served from its production build; a plain url is used as it is.
  const app = video.source ? await startApp(path.resolve(dir, video.source)) : null;
  const startUrl = app ? new URL(video.url, app.url).href : video.url;
  if (app) console.log(`Serving the production build (${app.kind}) at ${app.url}`);
  const { browser, context, page } = await openPage(app, screen.viewport, { headless: !headed }).catch((err) => { app?.stop(); throw err; });
  const steps: TimelineStep[] = [];
  const zooms: Zoom[] = [];
  const cuts: Span[] = [];
  const highlights: Highlight[] = [];
  const ptr: Pointer = { x: screen.viewport.width / 2, y: screen.viewport.height / 2, scale: screen.pixelRatio, t0: 0, moves: [], clicks: [] };
  let durationMs = 0;
  let capture: Awaited<ReturnType<typeof startCapture>>;
  try {
    await context.addInitScript({ content: PAGE_SCRIPT });
    const net = trackNetwork(page);

    // Load the first page before the clock starts so the video does not open on a blank or loading screen.
    if (video.steps[0].action === "goto") {
      const since = Date.now();
      await page.goto(video.steps[0].url ? new URL(video.steps[0].url, startUrl).href : startUrl, { waitUntil: "load" });
      await settle(page, net, since);
    }
    await page.mouse.move(ptr.x, ptr.y);
    capture = await startCapture(context, page, framesDir);
    await page.waitForTimeout(100);
    const t0 = Date.now();
    ptr.t0 = t0;

    for (const [i, step] of video.steps.entries()) {
      const key = `step${i + 1}`;
      const startMs = Date.now() - t0;
      let box: Target["box"] | null = null;
      try {
        if (!(i === 0 && step.action === "goto")) {
          const actionStart = Date.now();
          box = await runStep(page, ptr, step, startUrl);
          if (LOAD_ACTIONS.has(step.action)) {
            // Loading after the action is cut from the video and bridged with a transition.
            const loadFrom = step.action === "goto" ? actionStart : Date.now();
            const loadedAt = await settle(page, net, loadFrom);
            if (loadedAt && loadedAt - loadFrom > MIN_CUT_MS) {
              cuts.push({ startMs: loadFrom + KEEP_MS - t0, endMs: loadedAt - t0 });
              console.log(`  ✂ cut ${((loadedAt - loadFrom - KEEP_MS) / 1000).toFixed(1)} s of loading`);
            }
          }
        }
      } catch (err) {
        throw new Error(`Step ${i + 1} (${step.action}${step.target ? ` ${step.target}` : ""}) failed: ${(err as Error).message.split("\n")[0]}`);
      }
      const shownMs = Date.now() - t0;
      await page.waitForTimeout(holdFor(step, voice[key]?.ms ?? 0));
      const endMs = Date.now() - t0;
      steps.push({ startMs, endMs, subtitle: step.subtitle ?? null, position: step.subtitlePosition ?? null, voice: voice[key]?.src ?? null });
      const zoom = box && video.settings.zoom !== "off" && step.zoom !== false
        ? zoomFor({ x: box.x * screen.pixelRatio, y: box.y * screen.pixelRatio, w: box.width * screen.pixelRatio, h: box.height * screen.pixelRatio }, screen, video.settings.zoom)
        : null;
      if (zoom) zooms.push({ startMs: shownMs, endMs, ...zoom });
      if (wantsHighlight(step) && step.target) {
        // Sections are measured after the scroll has settled; parts were measured when the pointer went to them.
        const b = box ?? (await page.locator(step.target).first().boundingBox());
        const lit = b && highlightFor({ x: b.x * screen.pixelRatio, y: b.y * screen.pixelRatio, w: b.width * screen.pixelRatio, h: b.height * screen.pixelRatio }, screen);
        if (lit) highlights.push({ startMs: shownMs, endMs, ...lit, callout: step.callout ?? null });
      }
      console.log(`✓ ${i + 1}/${video.steps.length} ${step.action}${step.subtitle ? `  "${step.subtitle}"` : ""}`);
    }
    await page.waitForTimeout(TAIL_MS);
    durationMs = Date.now() - t0;
    await capture.stop();
  } finally {
    await browser.close();
    app?.stop();
  }

  console.log(`Encoding ${capture.frames.length} frames...`);
  encode(capture.frames, ptr.t0, durationMs, RECORDING_FPS, path.join(build, "recording.mp4"), path.join(framesDir, "list.txt"));
  await rm(framesDir, { recursive: true, force: true });
  await rm(path.join(build, "recording.webm"), { force: true }); // from older engine versions

  const timeline = applyCuts({ durationMs, steps, zooms, cuts, moves: ptr.moves, clicks: ptr.clicks, highlights });
  const pointerStart = { x: screen.viewport.width / 2 * screen.pixelRatio, y: screen.viewport.height / 2 * screen.pixelRatio };
  await writeFile(path.join(build, "timeline.json"), JSON.stringify({ pointerStart, ...timeline }, null, 2));
  console.log(`\nRecorded ${(timeline.durationMs / 1000).toFixed(1)} s of walkthrough${timeline.cutMs ? ` (${(timeline.cutMs / 1000).toFixed(1)} s of loading cut)` : ""} -> ${path.join(build, "recording.mp4")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  record(process.argv[2], process.argv.includes("--headed")).catch((err: Error) => {
    console.error(`\n✗ ${err.message}`);
    process.exitCode = 1;
  });
}
