// Each engine step is also a command (node dist/engine/<step>.js ...), run by the dashboard's job runner.
import { pathToFileURL } from "node:url";

/** Runs fn when the module at url is the script node was started with; prints a failure for the user and exits 1. */
export function runMain(url: string, fn: () => unknown): void {
  if (!process.argv[1] || url !== pathToFileURL(process.argv[1]).href) return;
  Promise.resolve()
    .then(fn)
    .catch((err: Error) => {
      console.error(`\n✗ ${err.message}`);
      process.exitCode = 1;
    });
}
