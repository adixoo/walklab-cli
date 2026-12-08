/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
// Prints a compact outline of a page for the script writer: title, brand hints, sections, headings and
// interactive elements with selectors that work in video.json. Far fewer tokens than the raw HTML or screenshots.
// Usage: node snapshot.js <appFolder|url> [aspect] [path]   (an app folder is served from its production build: run app.js build first)
// --click <selector> (repeatable) clicks through to screens that have no URL before printing the outline.
// Write the path without its leading slash ("reports", not "/reports"): Git Bash on Windows turns "/reports" into a folder path.
import { existsSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { startApp } from "./app.js";
import { openPage } from "./browser.js";
import { screenFor } from "./plan.js";

const MAX_ITEMS = 80;

/** Runs in the page: collects the outline. */
function outline(maxItems: number): string {
  const clean = (s: string | null | undefined, n = 70): string => (s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const unique = (sel: string): boolean => { try { return document.querySelectorAll(sel).length === 1; } catch { return false; } };
  const visible = (el: Element): boolean => { const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 && getComputedStyle(el).visibility !== "hidden"; };
  const selectorFor = (el: Element, role?: string, name?: string): string | null => {
    // Ids that UI libraries generate (radix-_r_7_, :r1:) change between runs, so they are not stable.
    if (el.id && !/^radix-|:r|_r_/.test(el.id) && unique(`#${CSS.escape(el.id)}`)) return `#${CSS.escape(el.id)}`;
    if (role && name) return `role=${role}[name="${name.replace(/"/g, '\\"')}"]`;
    for (const c of el.classList) if (unique(`.${CSS.escape(c)}`)) return `.${CSS.escape(c)}`;
    return null;
  };
  const top = (el: Element): number => Math.round(el.getBoundingClientRect().top + scrollY);
  const meta = (sel: string, attr = "content"): string => document.querySelector(sel)?.getAttribute(attr) ?? "";
  const abs = (href: string): string => (href ? new URL(href, location.href).href : "");

  const lines = [
    `TITLE: ${clean(document.title, 120)}`,
    `DESCRIPTION: ${clean(meta('meta[name="description"]') || meta('meta[property="og:description"]'), 200)}`,
    `ICON: ${abs(meta('link[rel="apple-touch-icon"]', "href") || meta('link[rel~="icon"]', "href") || meta('meta[property="og:image"]'))}`,
    `THEME COLOR: ${meta('meta[name="theme-color"]') || "-"}`,
    `COLORS: body bg ${getComputedStyle(document.body).backgroundColor}; first button bg ${(() => { const b = document.querySelector("button, .btn, a[class*=btn]"); return b ? getComputedStyle(b).backgroundColor : "-"; })()}`,
    `PAGE HEIGHT: ${document.documentElement.scrollHeight}px (${(document.documentElement.scrollHeight / innerHeight).toFixed(1)} screens)`,
    "",
    "SECTIONS (y = distance from top):",
  ];
  for (const el of document.querySelectorAll("header, nav, main > section, section[id], [id] > h2, footer")) {
    const box = el.matches("h2") ? (el.parentElement as Element) : el;
    const sel = selectorFor(box) ?? box.tagName.toLowerCase();
    const heading = box.querySelector("h1, h2, h3");
    lines.push(`  ${sel.padEnd(28)} y=${String(top(box)).padEnd(6)} ${clean(heading?.textContent ?? box.textContent, 60)}`);
  }
  lines.push("", "INTERACTIVE + HEADINGS (in page order):");
  let n = 0;
  for (const el of document.querySelectorAll("h1, h2, h3, a[href], button, input, select, textarea, [role=button], [role=tab]")) {
    if (n >= maxItems || !visible(el)) continue;
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute("role") || (/^h\d$/.test(tag) ? "heading" : tag === "a" ? "link" : tag === "button" ? "button" : "textbox");
    const name = clean(el.getAttribute("aria-label") || el.textContent || el.getAttribute("placeholder") || el.getAttribute("name"), 50);
    lines.push(`  ${role.padEnd(8)} "${name}"  ->  ${selectorFor(el, role, name) ?? "(no stable selector)"}  y=${top(el)}`);
    n++;
  }
  return lines.join("\n");
}

/** Prints the outline of an app folder (served from its production build) or a url. */
export async function snapshot(target: string, aspect = "16:9", route = "", clicks: string[] = []): Promise<void> {
  if (!target) throw new Error("Usage: node snapshot.js <appFolder|url> [aspect] [path] [--click <selector>]...");
  if (/^[A-Za-z]:[\\/]/.test(route)) throw new Error(`The page path "${route}" is a folder: Git Bash rewrote it. Write it without the leading slash, like "reports".`);
  const app = existsSync(target) && statSync(target).isDirectory() ? await startApp(target) : null;
  const url = app ? new URL(route.replace(/^\/+/, ""), `${app.url}/`).href : new URL(route || target, target).href;
  const { browser, page } = await openPage(app, screenFor(aspect, "plain").viewport).catch((err) => { app?.stop(); throw err; });
  try {
    await page.goto(url, { waitUntil: "networkidle" });
    // Screens that have no URL of their own (state-based navigation) are reached by clicking, as the video will.
    for (const sel of clicks) {
      await page.locator(sel).first().click({ timeout: 10000 });
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForTimeout(600);
    }
    console.log(`URL: ${app ? new URL(page.url()).pathname : page.url()}${clicks.length ? `  (after clicking ${clicks.join(" > ")})` : ""}`);
    const text = await page.evaluate(outline, MAX_ITEMS);
    console.log(app ? text.replaceAll(app.url, "") : text); // the temporary server address means nothing later
  } finally {
    await browser.close();
    app?.stop();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const clicks = argv.flatMap((a, i) => (argv[i - 1] === "--click" ? [a] : []));
  const positional = argv.filter((a, i) => a !== "--click" && argv[i - 1] !== "--click");
  snapshot(positional[0], positional[1], positional[2], clicks).catch((err: Error) => {
    console.error(`✗ ${err.message}`);
    process.exitCode = 1;
  });
}
