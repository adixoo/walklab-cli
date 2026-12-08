// Opens a page in a local Chromium browser for Playwright to drive.
import type { Browser, BrowserContext, Page } from "playwright-core";
import { pickBrowser } from "../core/browsers.js";

export const NO_BROWSER_MESSAGE = "No browser to record with. Open the dashboard to download the built-in recorder, or install Chrome, Edge or Brave.";

/** Path of the browser to record with; throws when there is none. */
export function browserOrThrow(): string {
  const found = pickBrowser(process.env.WALKLAB_BROWSER);
  if (!found) throw new Error(NO_BROWSER_MESSAGE);
  return found.path;
}

export interface OpenedPage { browser: Browser; context: BrowserContext; page: Page }

/**
 * A page at the given CSS-pixel size: in the app's own desktop window when it was started as one (app.cdp),
 * otherwise in a fresh local browser. browser.close() leaves the app running; stop it with app.stop().
 */
export async function openPage(app: { cdp?: string } | null | undefined, viewport: { width: number; height: number }, { headless = true }: { headless?: boolean } = {}): Promise<OpenedPage> {
  const { chromium } = await import("playwright-core");
  if (app?.cdp) {
    const browser = await chromium.connectOverCDP(app.cdp);
    const context = browser.contexts()[0];
    const page = context.pages()[0] ?? (await context.waitForEvent("page"));
    await page.setViewportSize(viewport); // lays the page out at the video's size, whatever the window's size
    return { browser, context, page };
  }
  const browser = await chromium.launch({ executablePath: browserOrThrow(), headless });
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  return { browser, context, page: await context.newPage() };
}
