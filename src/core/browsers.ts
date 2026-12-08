// Which browser records the app: the built-in Chrome Headless Shell when downloaded, else an installed Chromium browser.
import { existsSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT } from "../paths.js";

export type BrowserInfo = {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  /** Only Chromium browsers can record (Playwright drives them over CDP). */
  readonly chromium: boolean;
  /** The headless shell this tool downloads for itself. */
  readonly builtIn: boolean;
};

type Candidate = { readonly id: string; readonly name: string; readonly chromium: boolean; readonly paths: Partial<Record<NodeJS.Platform, string[]>> };

const PF = process.env.PROGRAMFILES ?? "C:/Program Files";
const PF86 = process.env["PROGRAMFILES(X86)"] ?? "C:/Program Files (x86)";
const LOCAL = process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");
const MAC = (app: string, bin: string) => [`/Applications/${app}.app/Contents/MacOS/${bin}`, path.join(os.homedir(), `Applications/${app}.app/Contents/MacOS/${bin}`)];

const CANDIDATES: Candidate[] = [
  {
    id: "chrome",
    name: "Google Chrome",
    chromium: true,
    paths: {
      win32: [`${PF}/Google/Chrome/Application/chrome.exe`, `${PF86}/Google/Chrome/Application/chrome.exe`, `${LOCAL}/Google/Chrome/Application/chrome.exe`],
      darwin: MAC("Google Chrome", "Google Chrome"),
      linux: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"],
    },
  },
  {
    id: "edge",
    name: "Microsoft Edge",
    chromium: true,
    paths: {
      win32: [`${PF86}/Microsoft/Edge/Application/msedge.exe`, `${PF}/Microsoft/Edge/Application/msedge.exe`],
      darwin: MAC("Microsoft Edge", "Microsoft Edge"),
      linux: ["/usr/bin/microsoft-edge", "/usr/bin/microsoft-edge-stable"],
    },
  },
  {
    id: "brave",
    name: "Brave",
    chromium: true,
    paths: {
      win32: [`${PF}/BraveSoftware/Brave-Browser/Application/brave.exe`, `${LOCAL}/BraveSoftware/Brave-Browser/Application/brave.exe`],
      darwin: MAC("Brave Browser", "Brave Browser"),
      linux: ["/usr/bin/brave-browser", "/usr/bin/brave"],
    },
  },
  {
    id: "chromium",
    name: "Chromium",
    chromium: true,
    paths: { darwin: MAC("Chromium", "Chromium"), linux: ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium"] },
  },
  {
    id: "firefox",
    name: "Firefox",
    chromium: false,
    paths: { win32: [`${PF}/Mozilla Firefox/firefox.exe`], darwin: MAC("Firefox", "firefox"), linux: ["/usr/bin/firefox"] },
  },
  { id: "safari", name: "Safari", chromium: false, paths: { darwin: ["/Applications/Safari.app/Contents/MacOS/Safari"] } },
];

/** Sub-folder names only: Remotion keeps files such as VERSION beside the platform folders. */
const listDirs = (dir: string) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : []);

/**
 * Remotion's Chrome Headless Shell, once downloaded. Remotion keeps it in <package>/node_modules/.remotion, laid out as
 * <version>/<platform>/chrome-headless-shell-<platform>/chrome-headless-shell[.exe].
 */
export function builtInShell(root: string = ROOT): string | null {
  const base = path.join(root, "node_modules", ".remotion", "chrome-headless-shell");
  const exe = process.platform === "win32" ? "chrome-headless-shell.exe" : "chrome-headless-shell";
  for (const version of listDirs(base).sort().reverse()) {
    for (const platform of listDirs(path.join(base, version))) {
      for (const inner of listDirs(path.join(base, version, platform))) {
        const file = path.join(base, version, platform, inner, exe);
        if (existsSync(file)) return file;
      }
    }
  }
  return null;
}

/** Every browser found on this machine, the built-in shell first. Non-Chromium ones are listed so the UI can say why they can't be used. */
export function listBrowsers(root: string = ROOT): BrowserInfo[] {
  const shell = builtInShell(root);
  const installed = CANDIDATES.flatMap((c) => {
    const found = (c.paths[process.platform] ?? []).find((p) => existsSync(p));
    return found ? [{ id: c.id, name: c.name, path: found, chromium: c.chromium, builtIn: false }] : [];
  });
  return [...(shell ? [{ id: "built-in", name: "Built-in recorder", path: shell, chromium: true, builtIn: true }] : []), ...installed];
}

/** The browser to record with: BROWSER_PATH, then the user's choice, then the built-in shell, then any installed Chromium browser. */
export function pickBrowser(preferred?: string | null, root: string = ROOT): BrowserInfo | null {
  const env = process.env.BROWSER_PATH;
  if (env && existsSync(env)) return { id: "custom", name: "BROWSER_PATH", path: env, chromium: true, builtIn: false };
  const usable = listBrowsers(root).filter((b) => b.chromium);
  return usable.find((b) => b.id === preferred) ?? usable[0] ?? null;
}
