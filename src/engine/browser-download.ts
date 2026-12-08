// Downloads Remotion's Chrome Headless Shell, the built-in recorder, and prints BROWSER=<path>.
// Usage: node browser-download.js
import { pathToFileURL } from "node:url";
import { ensureBrowser } from "@remotion/renderer";
import { builtInShell } from "../core/browsers.js";
import { ROOT } from "../paths.js";

export async function downloadBrowser(): Promise<string | null> {
  process.chdir(ROOT); // Remotion downloads next to the nearest package.json of cwd
  await ensureBrowser();
  return builtInShell();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  downloadBrowser().then(
    (shell) => console.log(`BROWSER=${shell ?? ""}`),
    (err: Error) => {
      console.error(`✗ ${err.message}`);
      process.exitCode = 1;
    },
  );
}
