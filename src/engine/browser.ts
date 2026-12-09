// Opens a page in a local Chromium browser for Playwright to drive.
import type { Browser, BrowserContext, Page } from "playwright-core";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { listBrowsers, pickBrowser, type BrowserInfo } from "../core/browsers.js";
import { CAPTURE_SCALE } from "./plan.js";

/** The browser to record with, if any. headed: a real Chrome/Edge, never the headless shell. */
export function recordingBrowser(headed = false): BrowserInfo | undefined {
  const picked = pickBrowser(process.env.WALKLAB_BROWSER);
  return (headed && picked?.builtIn ? listBrowsers().find((b) => b.chromium && !b.builtIn) : picked) ?? undefined;
}

/** Path of the browser to record with; throws when there is none. */
function browserPath(headed = false): string {
  const found = recordingBrowser(headed);
  if (!found) throw new Error(headed ? "Native capture needs Chrome, Edge or Brave installed (the built-in recorder is headless); set WALKLAB_BROWSER to pick one." : "No browser to record with. Open the dashboard to download the built-in recorder, or install Chrome, Edge or Brave.");
  return found.path;
}

export interface OpenedPage { browser: Pick<Browser, "close">; context: BrowserContext; page: Page }

/**
 * Chrome flags for a window nobody looks at: keep painting at full rate when covered or off-screen, and no sign-in or sync
 * dialog over the page (Edge signs a fresh profile in to the Windows account and dims the page with one).
 */
const NATIVE_ARGS = ["--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-sync", "--disable-features=CalculateNativeWinOcclusion,msImplicitSignin"];
/** A fresh profile's Local State that skips Brave's first-run analytics bar, which pushes the page down. Other browsers ignore it. */
const LOCAL_STATE = JSON.stringify({ brave: { p3a: { notice_acknowledged: true, enabled: false } } });
/**
 * Where the recording window sits: off every monitor, so the user cannot click or cover it while it records. Windows Graphics
 * Capture still gets every frame of a window off-screen (not of a minimized one).
 * shortcut: assumes no monitors 20000 px left of the main one; upgrade: read the virtual screen bounds if that ever happens.
 */
const HIDDEN_X = -20000;

/**
 * A headed app-mode window (no tab strip or address bar) in a throwaway profile; closing the returned browser deletes the profile.
 * Started by hand and attached over CDP: Playwright's persistent launch always adds a blank tab, which turns app mode off.
 * visible puts it on the screen (for --headed); otherwise it opens off-screen.
 */
async function launchAppWindow(scale: number, size?: { width: number; height: number }, visible = false): Promise<{ browser: Pick<Browser, "close">; context: BrowserContext; page: Page }> {
  const { chromium } = await import("playwright-core");
  const dir = await mkdtemp(path.join(os.tmpdir(), "walklab-profile-"));
  await writeFile(path.join(dir, "Local State"), LOCAL_STATE);
  const left = visible ? 0 : HIDDEN_X;
  // The forced scale sets the pixel density (physical px = CSS px x scale); no viewport emulation, so the window keeps its own size.
  const proc = spawn(browserPath(true), ["--app=data:text/html,", `--user-data-dir=${dir}`, "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check", `--force-device-scale-factor=${scale}`, `--window-position=${left},0`, ...NATIVE_ARGS], { stdio: "ignore" });
  const exited = new Promise<void>((done) => proc.once("exit", () => done()));
  let browser: Browser | undefined;
  // Chrome is not Playwright's child here, so Ctrl+C or a crash of this process must close it ourselves.
  const onExit = (): void => { proc.kill(); };
  const onSignal = (): void => { void close().finally(() => process.exit(130)); };
  process.once("exit", onExit);
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  const close = async (): Promise<void> => {
    process.off("exit", onExit);
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    await browser?.newBrowserCDPSession().then((s) => s.send("Browser.close")).catch(() => {});
    proc.kill();
    await exited;
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch((err: Error) => console.warn(`Could not delete the temporary browser profile ${dir}: ${err.message}`)); // Chrome releases its profile files a moment after exiting
  };
  try {
    const portFile = path.join(dir, "DevToolsActivePort");
    for (let i = 0; !existsSync(portFile); i++) {
      if (i > 150 || proc.exitCode !== null) throw new Error("The browser window did not start.");
      await new Promise((r) => setTimeout(r, 100));
    }
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${readFileSync(portFile, "utf8").split(/\r?\n/)[0]}`);
    const context = browser.contexts()[0];
    const page = context.pages()[0] ?? (await context.waitForEvent("page"));
    await (await context.newCDPSession(page)).send("Page.setBypassCSP", { enabled: true }); // the page script adds inline styles
    return await fitWindow({ browser: { close }, context, page }, left, size);
  } catch (err) {
    await close();
    throw err;
  }
}

/** Grows the window by what the page falls short of size (title bar, borders), so the page area is exactly size. */
async function fitWindow(opened: OpenedPage, left: number, size?: { width: number; height: number }): Promise<OpenedPage> {
  const { context, page } = opened;
  if (!size) return opened;
  const cdp = await context.newCDPSession(page);
  const { windowId } = await cdp.send("Browser.getWindowForTarget");
  const resize = async (width: number, height: number): Promise<void> => {
    await cdp.send("Browser.setWindowBounds", { windowId, bounds: { left, top: 0, width, height } });
    await page.waitForTimeout(300);
  };
  // A fractional device scale rounds the window to whole device pixels, so some page sizes can't be hit and a correction can
  // overshoot: measure and correct a few times, and keep the closest.
  let best = { off: Infinity, width: 0, height: 0, got: { width: 0, height: 0 } };
  for (let i = 0; i < 6 && best.off > 0; i++) {
    const { bounds } = await cdp.send("Browser.getWindowBounds", { windowId });
    const got = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    const off = Math.max(Math.abs(got.width - size.width), Math.abs(got.height - size.height));
    if (off < best.off) best = { off, width: bounds.width ?? 0, height: bounds.height ?? 0, got };
    if (off > 0) await resize((bounds.width ?? 0) + size.width - got.width, (bounds.height ?? 0) + size.height - got.height);
  }
  // shortcut: 1 CSS px off is scaled away (~0.1 %) when the capture is fit to the video; exact only at scales like 1, 1.25, 1.5, 2.
  if (best.off > 1) throw new Error(`The window's page area came out ${best.got.width}x${best.got.height}, not ${size.width}x${size.height}: the screen is too small for this video size.`);
  if (best.off > 0) await resize(best.width, best.height);
  return opened;
}

/** Window measurements at scale 1, in physical pixels: the monitor's work area and the title bar and borders. */
export type WorkArea = { w: number; h: number; barW: number; barH: number };

/**
 * The largest device scale (in steps of 0.01, at most the screencast's CAPTURE_SCALE) at which the window, page plus title bar,
 * fits the work area. Below 1 the page is bigger than the screen.
 */
export const fitScale = (viewport: { width: number; height: number }, m: WorkArea): number =>
  Math.min(CAPTURE_SCALE, Math.floor(Math.min(m.w / (viewport.width + m.barW), m.h / (viewport.height + m.barH)) * 100) / 100);

/** fitScale for this monitor, measured in a throwaway window at scale 1, where screen.avail* are physical pixels. */
export async function pickScale(viewport: { width: number; height: number }): Promise<number> {
  const probe = await launchAppWindow(1);
  try {
    return fitScale(viewport, await probe.page.evaluate(() => ({ w: screen.availWidth, h: screen.availHeight, barW: outerWidth - innerWidth, barH: outerHeight - innerHeight })));
  } finally {
    await probe.browser.close();
  }
}

/**
 * A page at the given CSS-pixel size: in the app's own desktop window when it was started as one (app.cdp),
 * otherwise in a fresh local browser. browser.close() leaves the app running; stop it with app.stop().
 * scale renders the page at that many device pixels per CSS pixel (the layout keeps the viewport's CSS size).
 */
export async function openPage(app: { cdp?: string } | null | undefined, viewport: { width: number; height: number }, { headless = true, scale = 1, native = false }: { headless?: boolean; scale?: number; native?: boolean } = {}): Promise<OpenedPage> {
  const { chromium } = await import("playwright-core");
  if (app?.cdp) {
    const browser = await chromium.connectOverCDP(app.cdp);
    const context = browser.contexts()[0];
    const page = context.pages()[0] ?? (await context.waitForEvent("page"));
    await page.setViewportSize(viewport); // lays the page out at the video's size, whatever the window's size
    return { browser, context, page };
  }
  if (native) return launchAppWindow(scale, viewport, !headless);
  // The screencast captures at CSS size unless the whole browser is forced to the scale; the context setting alone is not enough.
  const browser = await chromium.launch({ executablePath: browserPath(), headless, args: scale === 1 ? [] : [`--force-device-scale-factor=${scale}`] });
  // bypassCSP: the recorder's page script (smooth scroll, pointer) adds inline styles that a strict CSP would block.
  const context = await browser.newContext({ viewport, deviceScaleFactor: scale, bypassCSP: true });
  return { browser, context, page: await context.newPage() };
}
