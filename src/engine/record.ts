/// <reference lib="dom" />
// Plays a video.json in a real browser like a person would and records it, then encodes it at high quality.
// Writes <videoDir>/build/recording.mp4 and timeline.json (step times, captions, voice clips, zooms, pointer moves, clicks).
// The pointer and click ripples are drawn in the page (page.ts) as the mouse moves, so they are part of the recording.
// By default (Windows) it records the app's own window with walklab-capture (OS window capture, capture/): a steady 60 fps
// from a headed Chrome or Edge window with no tab strip, on the real monitor, at the largest device scale that fits it
// (up to 2x). Build capture/ first (WALKLAB_CAPTURE overrides the path).
// --screencast, or when native capture cannot run here (not Windows, recorder not built, no Chrome/Edge, a desktop app, a
// screen smaller than the page), records through Chrome's screencast instead: sharp JPEG frames at up to 60 fps and twice the
// screen's CSS size, timestamped.
// --tab-capture (prototype) records with Chrome's own tab capture and MediaRecorder instead: a steady 60 fps, like browser
// screen recorders. It needs Chrome, Edge or Brave (set WALKLAB_BROWSER), not the headless shell, and always runs headless.
// --from=N keeps the recording of the steps before step N and records from step N on: the earlier steps are replayed
// quickly, off camera, to bring the app to the same screen, and the new part is joined on. If the screen there does not match
// the earlier recording (an app whose data changed), it records everything instead.
// Usage: node record.js <videoDir> [--headed] [--screencast | --tab-capture] [--from=N]
import { spawnSync } from "node:child_process";
import { createWriteStream, existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { runMain } from "./main.js";
import type { BrowserContext, Page } from "playwright-core";
import { REMOTION_CLI as CLI } from "../paths.js";
import { startApp, tauriApp } from "./app.js";
import { openPage, pickScale } from "./browser.js";
import { RECORDING_FPS, TAB_TITLE, toMp4, type Capture, type Pixels } from "./capture.js";
import { nativeProblem, startNativeCapture } from "./capture-native.js";
import { arc, PAGE_SCRIPT } from "./page.js";
import { applyCuts, CAPTURE_SCALE, highlightFor, moveFps, recordingSize, restFor, screenFor, sharpZoomOf, sourceAt, spliceTimeline, TAIL_MS, typeDelay, validateVideo, wantsHighlight, zoomsFor, type Aim, type Highlight, type Move, type Click, type Span, type Step, type Timeline, type TimelineStep, type Video, type VoiceMap } from "./plan.js";

const TARGET_TIMEOUT_MS = 10000;
const SCROLL_MAX_MS = 2500;
const JPEG_QUALITY = 90; // smaller frames keep the screencast at full rate; the render compresses again anyway
const LOAD_ACTIONS = new Set(["goto", "click", "type", "press"]); // actions that can start loading
const COUNTED = new Set(["document", "script", "stylesheet", "fetch", "xhr", "image", "font"]); // not websockets or event streams
const QUIET_MS = 400; // no requests for this long = loaded
const SETTLE_MAX_MS = 15000;
const MIN_CUT_MS = 800; // shorter waits stay in the video
const KEEP_MS = 250; // keep the start of the wait so the viewer sees the click land
const SAME_SCREEN_MAX = 0.02; // a partial re-record continues only if under 2 % of the screen differs where it joins
const HOVER_STEP_MS = 40; // real mouse moves during a glide: enough for hover effects, few enough not to slow the capture
const DWELL_MS = 250; // the pointer rests on the target before pressing, so the viewer sees where it landed
const CLICK_ZOOM_MS = 600; // a click that replaces the screen pulls the zoom out this soon after, to show the new screen whole
const BUSY = '[aria-busy="true"]'; // pages that mark loading this way get it cut even without network requests
const RECORDER_URL = "http://walklab-recorder.localhost/"; // served by the recorder itself: *.localhost is a secure context
const TAB_BITRATE = 40e6;
// VP9 first: Chrome's H.264 MediaRecorder ignores the bitrate and leaves smudges where the pointer moved.
const TAB_TYPES = ["video/webm;codecs=vp9", "video/webm;codecs=vp8"];
/** Browser flags for tab capture: pick the tab by title and skip the share prompt. */
export const TAB_CAPTURE_ARGS = [`--auto-select-tab-capture-source-by-title=${TAB_TITLE}`, "--auto-accept-this-tab-capture"];

interface Net { quietSince: number; busy: () => boolean }
/** The recording's pointer and what it logged: moves, clicks and the waits to cut, on the clock that starts at t0. */
interface Pointer { x: number; y: number; scale: number; t0: number; moves: Move[]; clicks: Click[]; cuts: Span[] }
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
  let busyUntil = 0;
  while (Date.now() < until) {
    if (await page.locator(BUSY).count().catch(() => 1)) busyUntil = Date.now(); // a page mid-navigation counts as busy
    else if (!net.busy() && Date.now() - net.quietSince >= QUIET_MS) break;
    await page.waitForTimeout(50);
  }
  const doneAt = Math.max(net.quietSince > since ? net.quietSince : 0, busyUntil);
  return doneAt ? Math.min(Date.now(), doneAt + 150) : null; // +150 ms lets the result paint
}

/** Saves every screencast frame to disk with its capture time. Frames only arrive when the screen changes. */
async function startCapture(context: BrowserContext, page: Page, dir: string): Promise<Capture> {
  const cdp = await context.newCDPSession(page);
  const frames: Frame[] = [];
  const writes: Promise<void>[] = [];
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    // Ack first: Chrome sends the next frame only after the ack, so a slow disk write must not hold it up.
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {}); // fails only once the page is closing
    const file = path.join(dir, `${String(frames.length).padStart(6, "0")}.jpg`);
    frames.push({ file, at: (metadata.timestamp ?? 0) * 1000 });
    writes.push(writeFile(file, Buffer.from(data, "base64")));
  });
  // shortcut: a navigation to another site can end the screencast in some Chrome versions; walkthroughs stay on one app.
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: JPEG_QUALITY, everyNthFrame: 1 });
  return {
    stop: async () => {
      await cdp.send("Page.stopScreencast");
      await Promise.all(writes);
    },
    save: (t0, durationMs, out, size, moves) => {
      const rate = moveFps(frames.map((f) => f.at - t0), moves);
      if (rate) console.log(`Pointer moves captured at ${rate.avg.toFixed(0)} fps on average, ${rate.min.toFixed(0)} fps at the slowest (${RECORDING_FPS} is perfectly smooth)`);
      console.log(`Encoding ${frames.length} frames...`);
      encode(frames, t0, durationMs, RECORDING_FPS, size, out, path.join(dir, "list.txt"));
    },
  };
}

/**
 * Prototype: a second tab records the app tab with getDisplayMedia and MediaRecorder, the way browser screen recorders do.
 * Chrome's capture pipeline delivers every frame the tab paints at a steady rate, with no per-frame round trip.
 */
async function startTabCapture(context: BrowserContext, page: Page, dir: string, size: Pixels): Promise<Capture> {
  const rec = await context.newPage();
  await rec.route(RECORDER_URL, (r) => r.fulfill({ contentType: "text/html", body: "<title>walklab recorder</title>" }));
  await rec.goto(RECORDER_URL);
  const file = path.join(dir, "tab.webm");
  const out = createWriteStream(file);
  await rec.exposeFunction("__walklabChunk", (b64: string) => { out.write(Buffer.from(b64, "base64")); });
  await page.bringToFront();
  const title = await page.title();
  await page.evaluate((t) => { document.title = t; }, TAB_TITLE);
  const cdp = await context.newCDPSession(rec);
  // getDisplayMedia needs a user gesture; Runtime.evaluate can grant one.
  const res = await cdp.send("Runtime.evaluate", {
    userGesture: true,
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: ${RECORDING_FPS}, width: ${size.width}, height: ${size.height} }, audio: false, selfBrowserSurface: "exclude" });
      const track = stream.getVideoTracks()[0];
      track.contentHint = "detail";
      const mimeType = ${JSON.stringify(TAB_TYPES)}.find((m) => MediaRecorder.isTypeSupported(m));
      if (!mimeType) throw new Error("this browser cannot record VP9 or VP8 video");
      const r = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: ${TAB_BITRATE} });
      let sent = Promise.resolve(); // chunks go out one at a time, in order
      r.ondataavailable = (e) => { sent = sent.then(async () => {
        const b = new Uint8Array(await e.data.arrayBuffer());
        let s = "";
        for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
        await window.__walklabChunk(btoa(s));
      }); };
      window.__walklabStop = () => new Promise((done) => { r.onstop = () => sent.then(done); r.stop(); });
      return new Promise((started) => { r.onstart = () => started({ startedAt: Date.now(), width: track.getSettings().width, height: track.getSettings().height }); r.start(1000); });
    })()`,
  });
  await page.evaluate((t) => { document.title = t; }, title);
  if (res.exceptionDetails) throw new Error(`Tab capture failed: ${res.exceptionDetails.exception?.description ?? res.exceptionDetails.text}. It needs Chrome, Edge or Brave (WALKLAB_BROWSER), not the headless shell.`);
  const { startedAt, width, height } = res.result.value as { startedAt: number; width: number; height: number };
  // A visible window (e.g. a desktop app) is clamped to the monitor; capturing it would crop the page and change its shape.
  if (width !== size.width || height !== size.height) throw new Error(`Tab capture came out ${width}x${height}, not ${size.width}x${size.height}: the window is smaller than the video. Record without --tab-capture.`);
  console.log(`Tab capture at ${width}x${height}`);
  return {
    stop: async () => {
      await rec.evaluate(() => (window as unknown as { __walklabStop: () => Promise<void> }).__walklabStop());
      await new Promise((done) => out.end(done));
    },
    save: (t0, durationMs, mp4, size) => {
      console.log("Encoding the tab capture...");
      const sec = (ms: number): string => (Math.max(0, ms) / 1000).toFixed(3);
      toMp4(["-i", file, "-ss", sec(t0 - startedAt), "-t", sec(durationMs)], RECORDING_FPS, size, mp4);
    },
  };
}

/** Turns timestamped frames into a constant-frame-rate MP4 starting at t0. */
function encode(frames: Frame[], t0: number, durationMs: number, fps: number, size: Pixels, out: string, listFile: string): void {
  const first = Math.max(0, frames.findLastIndex((f) => f.at <= t0));
  const kept = frames.slice(first).map((f, i) => ({ file: f.file, ms: i === 0 ? 0 : Math.max(0, f.at - t0) }));
  if (!kept.length) throw new Error("The browser sent no frames to record");
  const q = (f: string): string => `file '${f.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`;
  const lines = kept.flatMap((f, i) => [q(f.file), `duration ${(((kept[i + 1]?.ms ?? durationMs) - f.ms) / 1000).toFixed(4)}`]);
  writeFileSync(listFile, [...lines, q(kept[kept.length - 1].file)].join("\n")); // concat needs the last file twice to honour its duration
  toMp4(["-f", "concat", "-safe", "0", "-i", listFile], fps, size, out);
}

/**
 * Moves the pointer to (x, y). The page draws the move on its own frame clock (page.ts), so it is smooth in the recording;
 * the real mouse follows the same arc a little less often, only so hover effects fire along the way.
 */
async function glide(page: Page, ptr: Pointer, x: number, y: number, hand: boolean): Promise<void> {
  const from = { x: ptr.x, y: ptr.y };
  const ms = Math.min(1200, Math.max(650, 450 + Math.hypot(x - from.x, y - from.y) * 0.5)); // slow enough to follow on video
  const start = Date.now();
  // A page without the recorder's script (it navigated mid-move) falls back to drawing the pointer at real mouse moves.
  const drawn = page.evaluate(([x1, y1, d]) => (window as unknown as { __walklabGlide: (x: number, y: number, ms: number) => Promise<void> }).__walklabGlide(x1, y1, d), [x, y, ms]).catch(() => {});
  for (let t = 0; t < 1; ) {
    t = Math.min(1, (Date.now() - start) / ms);
    const p = arc(from.x, from.y, x, y, t);
    await page.mouse.move(p.x, p.y);
    if (t < 1) await page.waitForTimeout(HOVER_STEP_MS);
  }
  await drawn;
  await page.mouse.move(x, y); // after the glide, so the page takes the final position and pointer shape from the real mouse
  ptr.moves.push({ startMs: start - ptr.t0, endMs: Date.now() - ptr.t0, x0: from.x * ptr.scale, y0: from.y * ptr.scale, x1: x * ptr.scale, y1: y * ptr.scale, hand });
  ptr.x = x;
  ptr.y = y;
}

/** Brings the target on screen; returns its box (viewport pixels) and whether it shows a hand pointer. A long wait for it to appear is cut. */
async function locate(page: Page, ptr: Pointer, selector: string): Promise<Target> {
  const el = page.locator(selector).first();
  const from = Date.now();
  await el.waitFor({ state: "visible", timeout: TARGET_TIMEOUT_MS });
  if (Date.now() - from > MIN_CUT_MS) ptr.cuts.push({ startMs: from - ptr.t0, endMs: Date.now() - ptr.t0 }); // the app was still working
  await el.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  const box = await el.boundingBox();
  if (!box) throw new Error(`"${selector}" has no visible box`);
  const hand = await el.evaluate((e) => getComputedStyle(e).cursor === "pointer" || !!e.closest("a[href], button, [role=button], label, summary"));
  return { box, hand };
}

const center = (b: Target["box"]): { x: number; y: number } => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

async function clickAt(page: Page, ptr: Pointer, { box, hand }: Target, p = center(box)): Promise<void> {
  await glide(page, ptr, p.x, p.y, hand);
  await page.waitForTimeout(DWELL_MS);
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
      const t = await locate(page, ptr, target);
      await glide(page, ptr, center(t.box).x, center(t.box).y, t.hand);
      return t.box;
    }
    case "click": {
      const t = await locate(page, ptr, target);
      await clickAt(page, ptr, t);
      return t.box;
    }
    case "type": {
      const t = await locate(page, ptr, target);
      // Text fields show a caret, not a hand, and text starts at their first line, not the middle of a tall editor.
      await clickAt(page, ptr, { ...t, hand: false }, { x: t.box.x + Math.min(t.box.width / 2, 24), y: t.box.y + Math.min(t.box.height / 2, 16) });
      await page.keyboard.type(String(step.text), { delay: typeDelay(String(step.text)) });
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

/** Runs a step without the show (no glide, no pauses): brings the app to where a partial re-record starts. */
async function replayStep(page: Page, step: Step, startUrl: string): Promise<void> {
  const el = page.locator(step.target ?? "").first();
  const opts = { timeout: TARGET_TIMEOUT_MS };
  switch (step.action) {
    case "goto":
      await page.goto(step.url ? new URL(step.url, startUrl).href : startUrl, { waitUntil: "load" });
      return;
    case "hover":
      await el.hover(opts);
      return;
    case "click":
      await el.click(opts);
      return;
    case "type": {
      await el.waitFor({ state: "visible", ...opts });
      const b = await el.boundingBox();
      await el.click({ ...opts, position: b ? { x: Math.min(b.width / 2, 24), y: Math.min(b.height / 2, 16) } : undefined });
      await page.keyboard.type(String(step.text));
      return;
    }
    case "press":
      await page.keyboard.press(step.key ?? "");
      return;
    case "scroll":
      await page.evaluate((by) => window.scrollBy({ top: by, behavior: "instant" }), Number(step.by));
      return;
    case "scrollTo":
      await el.evaluate((e) => e.scrollIntoView({ behavior: "instant", block: "start" }));
      return;
    case "wait":
      return;
  }
}

/** Share of the screen that clearly differs between two images (PNG or JPEG), compared small in a blank page. */
async function difference(context: BrowserContext, a: Buffer, b: Buffer): Promise<number> {
  const page = await context.newPage();
  try {
    const url = (buf: Buffer) => `data:image/${buf[0] === 0x89 ? "png" : "jpeg"};base64,${buf.toString("base64")}`;
    return await page.evaluate(async ([srcA, srcB]) => {
      const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const img = new Image(); img.onload = () => ok(img); img.onerror = no; img.src = src; });
      const [x, y] = await Promise.all([load(srcA), load(srcB)]);
      const w = 320, h = Math.round((w * x.height) / x.width);
      const pixels = (img: HTMLImageElement) => {
        const g = new OffscreenCanvas(w, h).getContext("2d")!;
        g.drawImage(img, 0, 0, w, h);
        return g.getImageData(0, 0, w, h).data;
      };
      const [p, q] = [pixels(x), pixels(y)];
      let differ = 0;
      for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 90) differ++;
      return differ / (w * h);
    }, [url(a), url(b)]);
  } finally {
    await page.close();
  }
}

/** One frame of a recording file, as PNG. */
function frameAt(file: string, ms: number, out: string): Buffer {
  const run = spawnSync(process.execPath, [CLI, "ffmpeg", "-loglevel", "error", "-ss", (Math.max(0, ms) / 1000).toFixed(3), "-i", file, "-frames:v", "1", "-y", out], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`Could not read the earlier recording: ${run.stderr.trim().split("\n").pop()}`);
  return readFileSync(out);
}

/** The earlier recording to continue from step from (0-based), or null when there is none to continue. */
async function resumePoint(build: string, from: number): Promise<{ from: number; old: Timeline } | null> {
  if (from <= 0) return null;
  const file = path.join(build, "timeline.json");
  if (!existsSync(file)) return null;
  const old = JSON.parse(await readFile(file, "utf8")) as Timeline;
  if (old.steps.length <= from) return null;
  if (!old.segments.every((g) => existsSync(path.join(build, g.file ?? "recording.mp4")))) return null;
  return { from, old };
}

/** Deletes recording files the timeline no longer plays. */
async function dropUnused(build: string, timeline: Timeline): Promise<void> {
  const used = new Set(timeline.segments.map((g) => g.file ?? "recording.mp4"));
  for (const f of await readdir(build)) if (/^recording(-\w+)?\.mp4$/.test(f) && !used.has(f)) await rm(path.join(build, f), { force: true });
}

/**
 * Records the video, or from step `from` (0-based) on when an earlier recording of the steps before it exists.
 * Returns false when a partial re-record found a different screen where it would join, so nothing was written.
 */
async function recordPass(dir: string, video: Video, voice: VoiceMap, headed: boolean, tabCapture: boolean, nativeScale: number | null, resume: { from: number; old: Timeline } | null): Promise<boolean> {
  const build = path.join(dir, "build");
  const screen = screenFor(video.settings.aspect, video.settings.frame);
  const framesDir = path.join(build, ".frames");
  const native = nativeScale !== null;
  const scale = nativeScale ?? CAPTURE_SCALE;
  const captured: Pixels = { width: Math.round(screen.viewport.width * scale), height: Math.round(screen.viewport.height * scale) };
  const from = resume?.from ?? 0;

  await rm(framesDir, { recursive: true, force: true });
  await mkdir(framesDir, { recursive: true });

  // An app folder is served from its production build; a plain url is used as it is.
  const app = video.source ? await startApp(path.resolve(dir, video.source)) : null;
  const startUrl = app ? new URL(video.url, app.url).href : video.url;
  if (app) console.log(`Serving the production build (${app.kind}) at ${app.url}`);
  const { browser, context, page } = await openPage(app, screen.viewport, { headless: !native && (tabCapture || !headed), scale, native, args: tabCapture ? TAB_CAPTURE_ARGS : [] }).catch((err) => { app?.stop(); throw err; });
  const steps: TimelineStep[] = [];
  const aims: Aim[] = [];
  const highlights: Highlight[] = [];
  const toScreen = (b: Target["box"]) => ({ x: b.x * screen.pixelRatio, y: b.y * screen.pixelRatio, w: b.width * screen.pixelRatio, h: b.height * screen.pixelRatio });
  const ptr: Pointer = { x: screen.viewport.width / 2, y: screen.viewport.height / 2, scale: screen.pixelRatio, t0: 0, moves: [], clicks: [], cuts: [] };
  let durationMs = 0;
  let capture: Capture;
  try {
    await context.addInitScript({ content: PAGE_SCRIPT });
    const net = trackNetwork(page);

    if (resume) {
      console.log(`Replaying steps 1-${from} off camera, then recording from step ${from + 1}`);
      for (const [i, step] of video.steps.slice(0, from).entries()) {
        const since = Date.now();
        await replayStep(page, step, startUrl).catch((err: Error) => { throw new Error(`Replaying step ${i + 1} (${step.action}${step.target ? ` ${step.target}` : ""}) failed: ${err.message.split("\n")[0]}`); });
        if (LOAD_ACTIONS.has(step.action)) await settle(page, net, since);
      }
      // The pointer goes back to where the earlier recording left it, hidden if it was typing.
      const split = resume.old.steps[from].startMs;
      const last = resume.old.moves.filter((m) => m.startMs < split).at(-1);
      if (last) [ptr.x, ptr.y] = [last.x1 / ptr.scale, last.y1 / ptr.scale];
      await page.mouse.move(ptr.x, ptr.y);
      if (["type", "press"].includes(video.steps[from - 1].action)) await page.keyboard.press("Shift"); // any key hides the pointer
      await page.waitForTimeout(400);
      const src = sourceAt(resume.old, split - 20);
      if (!src) return false;
      const share = await difference(context, await page.screenshot({ type: "png" }), frameAt(path.join(build, src.file), src.srcMs, path.join(framesDir, "join.png")));
      if (share > SAME_SCREEN_MAX) {
        console.log(`The app looks different where the new part would join (${(share * 100).toFixed(1)} % of the screen changed), so everything is recorded again.`);
        return false;
      }
      console.log(`The app matches the earlier recording where they join (${(share * 100).toFixed(1)} % differs)`);
    } else if (video.steps[0].action === "goto") {
      // Load the first page before the clock starts so the video does not open on a blank or loading screen.
      const since = Date.now();
      await runStep(page, ptr, video.steps[0], startUrl);
      await settle(page, net, since);
      await page.mouse.move(ptr.x, ptr.y);
    } else {
      await page.mouse.move(ptr.x, ptr.y);
    }
    capture = native ? await startNativeCapture(page, framesDir)
      : tabCapture ? await startTabCapture(context, page, framesDir, captured)
      : await startCapture(context, page, framesDir);
    await page.waitForTimeout(100);
    const t0 = Date.now();
    ptr.t0 = t0;

    for (let i = from; i < video.steps.length; i++) {
      const step = video.steps[i];
      const key = `step${i + 1}`;
      const startMs = Date.now() - t0;
      let box: Target["box"] | null = null;
      const firstMove = ptr.moves.length;
      const firstClick = ptr.clicks.length;
      try {
        if (!(i === 0 && step.action === "goto")) {
          const actionStart = Date.now();
          box = await runStep(page, ptr, step, startUrl);
          if (LOAD_ACTIONS.has(step.action)) {
            // Loading after the action is cut from the video and bridged with a transition.
            const loadFrom = step.action === "goto" ? actionStart : Date.now();
            const loadedAt = await settle(page, net, loadFrom);
            if (loadedAt && loadedAt - loadFrom > MIN_CUT_MS) {
              ptr.cuts.push({ startMs: loadFrom + KEEP_MS - t0, endMs: loadedAt - t0 });
              console.log(`  ✂ cut ${((loadedAt - loadFrom - KEEP_MS) / 1000).toFixed(1)} s of loading`);
            }
          }
        }
      } catch (err) {
        throw new Error(`Step ${i + 1} (${step.action}${step.target ? ` ${step.target}` : ""}) failed: ${(err as Error).message.split("\n")[0]}`);
      }
      const shownMs = Date.now() - t0;
      // The camera travels with the pointer. After a click that replaced the screen it pulls out at once: its target is gone.
      const click = ptr.clicks[firstClick];
      const after = box && click && step.target ? await page.locator(step.target).first().boundingBox({ timeout: 200 }).catch(() => null) : null;
      const gone = !!click && !!box && (!after || Math.abs(after.x - box.x) > 4 || Math.abs(after.y - box.y) > 4);
      const cutMs = ptr.cuts.filter((c) => c.startMs >= startMs).reduce((sum, c) => sum + c.endMs - c.startMs, 0);
      await page.waitForTimeout(restFor(step, voice[key]?.ms ?? 0, Date.now() - t0 - startMs - cutMs)); // reading time counts what the viewer saw
      const endMs = Date.now() - t0;
      steps.push({ startMs, endMs, subtitle: step.subtitle ?? null, position: step.subtitlePosition ?? null, voice: voice[key]?.src ?? null });
      if (box) aims.push({ step: i, startMs: ptr.moves[firstMove]?.startMs ?? shownMs, endMs: gone ? Math.min(endMs, click.ms + CLICK_ZOOM_MS) : endMs, box: toScreen(box) });
      if (wantsHighlight(step) && step.target) {
        // Sections are measured after the scroll has settled; parts were measured when the pointer went to them.
        const b = box ?? (await page.locator(step.target).first().boundingBox());
        const lit = b && highlightFor(toScreen(b), screen);
        if (lit) highlights.push({ startMs: shownMs, endMs, ...lit, callout: step.callout ?? null, step: i });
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

  // Sized for every zoom the finished video will show, the kept part's included.
  const allAims = [...(resume?.old.aims ?? []).filter((a) => a.step < from), ...aims];
  const size = recordingSize(screen, captured, zoomsFor(allAims, video.steps, screen, video.settings.zoom));
  const file = resume ? `recording-${Date.now().toString(36)}.mp4` : "recording.mp4";
  console.log(`Saving the recording at ${size.width}x${size.height} (captured at ${captured.width}x${captured.height}), enough for the deepest zoom`);
  capture.save(ptr.t0, durationMs, path.join(build, file), size, ptr.moves);
  await rm(framesDir, { recursive: true, force: true });
  await rm(path.join(build, "recording.webm"), { force: true }); // from older engine versions

  const cut = applyCuts({ durationMs, steps, zooms: aims, cuts: ptr.cuts, moves: ptr.moves, clicks: ptr.clicks, highlights });
  const part: Timeline = { ...cut, aims: cut.zooms, zooms: zoomsFor(cut.zooms, video.steps, screen, video.settings.zoom), sharpZoom: sharpZoomOf(size.width, screen) };
  const timeline = resume ? spliceTimeline(resume.old, part, from, file) : part;
  await writeFile(path.join(build, "timeline.json"), JSON.stringify(timeline, null, 2));
  await dropUnused(build, timeline);
  console.log(`\nRecorded ${(part.durationMs / 1000).toFixed(1)} s${resume ? ` from step ${from + 1} on (steps before it kept), ${(timeline.durationMs / 1000).toFixed(1)} s in all` : " of walkthrough"}${part.cutMs ? ` (${(part.cutMs / 1000).toFixed(1)} s of loading cut)` : ""} -> ${path.join(build, file)}`);
  return true;
}

/** Records the walkthrough. from (1-based) keeps the earlier recording of the steps before it when it can. */
export async function record(videoDir: string, headed = false, tabCapture = false, from = 1, screencast = false): Promise<void> {
  if (!videoDir) throw new Error("Usage: node record.js <videoDir>");
  const dir = path.resolve(videoDir);
  const build = path.join(dir, "build");
  const video = validateVideo(JSON.parse(await readFile(path.join(dir, "video.json"), "utf8")));
  const voiceFile = path.join(build, "voice.json");
  const voice: VoiceMap = existsSync(voiceFile) ? JSON.parse(await readFile(voiceFile, "utf8")) : {};
  if (video.settings.voice.provider !== "none" && !existsSync(voiceFile)) throw new Error("Voice is on but build/voice.json is missing. Run tts.js first.");
  const resume = await resumePoint(build, Math.min(from, video.steps.length) - 1);
  if (from > 1 && !resume) console.log("No earlier recording to continue from, so everything is recorded.");
  // Native window capture unless the screencast or tab capture was asked for, or native cannot record here.
  let why = screencast || tabCapture ? null : nativeProblem(!!video.source && !!tauriApp(path.resolve(dir, video.source)));
  const fit = screencast || tabCapture || why ? null : await pickScale(screenFor(video.settings.aspect, video.settings.frame).viewport);
  if (fit !== null && fit < 1) why = "the screen is too small to show this video's page at full size";
  if (why) console.log(`Recording with the screencast: ${why}.`);
  const nativeScale = fit !== null && fit >= 1 ? fit : null;
  if (await recordPass(dir, video, voice, headed, tabCapture, nativeScale, resume)) return;
  if (!(await recordPass(dir, video, voice, headed, tabCapture, nativeScale, null))) throw new Error("Recording failed");
}

runMain(import.meta.url, () => {
  const from = Number(process.argv.find((a) => a.startsWith("--from="))?.slice(7) ?? 1);
  return record(process.argv[2], process.argv.includes("--headed"), process.argv.includes("--tab-capture"), Number.isInteger(from) && from > 0 ? from : 1, process.argv.includes("--screencast"));
});
