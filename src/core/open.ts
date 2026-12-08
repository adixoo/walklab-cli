import { spawn } from "node:child_process";

/** Opens a URL in the default browser. Returns false where there is none (SSH, containers), so callers can print it instead. */
export function openUrl(url: string): Promise<boolean> {
  const [cmd, args] =
    process.platform === "win32"
      ? ["rundll32", ["url.dll,FileProtocolHandler", url]] // avoids cmd.exe parsing the URL
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: "ignore", detached: true });
    child.once("error", () => resolve(false));
    child.once("spawn", () => {
      child.unref();
      resolve(true);
    });
  });
}
