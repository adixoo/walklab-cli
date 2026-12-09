/// <reference lib="dom" />
// Native capture (Windows): walklab-capture records the app's window with the OS capture API. The capture's clock is not the
// page's clock (the lag varies 50-120 ms per run), so each run flashes the page a colour no app uses before t0 and finds the
// first captured frame showing it: that frame and Date.now() at the flash give the exact offset.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import readline from "node:readline";
import type { Page } from "playwright-core";
import { ROOT } from "../paths.js";
import { recordingBrowser } from "./browser.js";
import { RECORDING_FPS, TAB_TITLE, toMp4, type Capture, type Pixels } from "./capture.js";

const FLASH = "#ff00ff";
const STEADY_MS = 1000; // the first frame arrives late and the encoder needs a moment before timing is steady
const START_TIMEOUT_MS = 15000;
const STOP_TIMEOUT_MS = 30000;

type Client = { x: number; y: number; width: number; height: number };
type Event = { event: string; message?: string; width?: number; height?: number; client?: Client; frames?: number };

const isFlash = (rgb: string): boolean => parseInt(rgb.slice(0, 2), 16) >= 0xe0 && parseInt(rgb.slice(2, 4), 16) <= 0x30 && parseInt(rgb.slice(4, 6), 16) >= 0xe0;

/**
 * Where in the capture the recording starts, in ms: the first frame that shows the flash is the page's flashAt, so t0 is
 * t0 - flashAt after it. csv is the recorder's "ms,rgb" file; flashAt and t0 are Date.now() values.
 */
export function trimStartMs(csv: string, flashAt: number, t0: number): number {
  const row = csv.trim().split("\n").slice(1).map((l) => l.split(",")).find(([, rgb]) => isFlash(rgb));
  if (!row) throw new Error("The capture never showed the sync flash, so its timing is unknown. The page may be minimized, or a browser dialog may cover it.");
  return Number(row[0]) + (t0 - flashAt);
}

/** Covers the page in the flash colour for a few frames; returns Date.now() in the frame where it was put on. */
const flash = (page: Page): Promise<number> => page.evaluate((color) => new Promise<number>((finish) => {
  const cover = document.createElement("div");
  cover.style.cssText = `position:fixed;inset:0;z-index:2147483647;background:${color}`;
  let frame = 0;
  let at = 0;
  const tick = (): void => {
    if (frame++ === 0) { document.documentElement.append(cover); at = Date.now(); }
    else if (frame > 3) { cover.remove(); finish(at); return; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}), FLASH);

const captureBin = (): string => process.env.WALKLAB_CAPTURE ?? path.join(ROOT, "capture", "bin", "walklab-capture.exe"); // shipped in the npm package; npm run build:capture makes it

/** Why native capture cannot record here, or null when it can. desktopApp: the video records a desktop (Tauri) app's own window. */
export function nativeProblem(desktopApp: boolean): string | null {
  if (process.platform !== "win32") return "native capture is Windows-only for now";
  if (desktopApp) return "native capture does not record desktop app windows yet";
  if (!existsSync(captureBin())) return `the native recorder is missing (${captureBin()}; run npm run build:capture, or set WALKLAB_CAPTURE)`;
  if (!recordingBrowser(true)) return "native capture needs Chrome, Edge or Brave installed";
  return null;
}

const PAGE_SLACK_PX = 3; // the recorder drops Chrome's 1 px frame line on each edge, and fractional scales round by a pixel

/** Why the captured page area cannot be the page (a browser bar or dialog took part of it), or null when it is. */
export function pageAreaProblem(client: { width: number; height: number }, expected: Pixels): string | null {
  if (Math.abs(client.width - expected.width) <= PAGE_SLACK_PX && Math.abs(client.height - expected.height) <= PAGE_SLACK_PX) return null;
  return `The recording window shows the page at ${client.width}x${client.height}, not ${expected.width}x${expected.height}: a browser bar or dialog is taking part of the window. Pick another recording browser in the dashboard (Google Chrome works best) and record again.`;
}

/**
 * Records the page's window (set page title -> find window) with walklab-capture. The page must be in a headed app window.
 * expected: the page's size in captured pixels; anything else stops the recording instead of saving a cropped, stretched one.
 */
export async function startNativeCapture(page: Page, dir: string, expected: Pixels): Promise<Capture> {
  const bin = captureBin();
  if (!existsSync(bin)) throw new Error(`Native capture needs ${bin}. Build it with npm run build:capture, or set WALKLAB_CAPTURE.`);
  const mp4 = path.join(dir, "native.mp4");
  const title = await page.title();
  await page.evaluate((t) => { document.title = t; }, TAB_TITLE);
  await page.waitForTimeout(300); // the window title follows the page title asynchronously
  const proc = spawn(bin, ["record", "--title", TAB_TITLE, "--out", mp4], { stdio: ["pipe", "pipe", "inherit"] });
  // One promise per event; the recorder's error event, an early exit or a failed spawn rejects whichever is still waiting.
  const lines = readline.createInterface({ input: proc.stdout });
  let stopping = false;
  const exited = new Promise<number | null>((ok) => proc.once("exit", ok));
  proc.stdin.on("error", () => {}); // a recorder that already died is reported by its exit, not by the write
  const waitFor = (name: string, timeoutMs?: number): Promise<Event> => {
    const p = new Promise<Event>((ok, no) => {
      const timer = timeoutMs ? setTimeout(() => { proc.kill(); no(new Error(`walklab-capture did not report "${name}" in ${timeoutMs / 1000} s`)); }, timeoutMs) : undefined;
      const end = <A extends unknown[]>(f: (...a: A) => void) => (...a: A): void => { clearTimeout(timer); f(...a); };
      lines.on("line", (l) => {
        const e = JSON.parse(l) as Event;
        if (e.event === "warning" && name === "done") console.log(`walklab-capture: ${e.message}`);
        if (e.event === "error") end(no)(new Error(`walklab-capture: ${e.message}`));
        if (e.event === "done" && !stopping) end(no)(new Error("walklab-capture finished before it was told to stop"));
        else if (e.event === name) end(ok)(e);
      });
      proc.once("exit", (code) => end(no)(new Error(`walklab-capture exited (${code}) before "${name}"`)));
      proc.once("error", end(no));
    });
    p.catch(() => {}); // rejections are reported where the promise is awaited, which may be later
    return p;
  };
  const started = waitFor("started", START_TIMEOUT_MS);
  const done = waitFor("done");
  const first = await started.catch(async (err: Error) => { await page.evaluate((t) => { document.title = t; }, title); throw err; });
  const client = first.client as Client;
  const wrong = pageAreaProblem(client, expected);
  if (wrong) {
    proc.kill();
    throw new Error(wrong);
  }
  await page.waitForTimeout(STEADY_MS);
  await page.evaluate((t) => { document.title = t; }, title);
  const flashAt = await flash(page);
  console.log(`Native capture at ${first.width}x${first.height}, page area ${client.width}x${client.height} at ${client.x},${client.y}`);
  return {
    stop: async () => {
      stopping = true;
      proc.stdin.write("stop\n");
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("walklab-capture did not finish")), STOP_TIMEOUT_MS); });
      try {
        await Promise.race([done, late]);
        const code = await exited;
        if (code !== 0) throw new Error(`walklab-capture exited with code ${code}`);
      } finally {
        clearTimeout(timer);
      }
    },
    save: (t0, durationMs, out, size) => {
      console.log("Encoding the native capture...");
      const sec = (ms: number): string => (Math.max(0, ms) / 1000).toFixed(3);
      const ss = trimStartMs(readFileSync(`${mp4}.csv`, "utf8"), flashAt, t0);
      toMp4(["-i", mp4, "-ss", sec(ss), "-t", sec(durationMs)], RECORDING_FPS, size, out, client);
    },
  };
}
