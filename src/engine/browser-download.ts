// Downloads Remotion's Chrome Headless Shell, the built-in recorder, and prints BROWSER=<path>.
// Usage: node browser-download.js
import { runMain } from "./main.js";
import { ensureBrowser } from "@remotion/renderer";
import { builtInShell } from "../core/browsers.js";
import { ROOT } from "../paths.js";

export async function downloadBrowser(): Promise<string | null> {
  process.chdir(ROOT); // Remotion downloads next to the nearest package.json of cwd
  await ensureBrowser();
  return builtInShell();
}

runMain(import.meta.url, async () => console.log(`BROWSER=${(await downloadBrowser()) ?? ""}`));
