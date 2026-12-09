// Runs a program without a shell and collects its output.
import { spawn } from "node:child_process";

type RunResult = { code: number | null; stdout: string; stderr: string };

/** Resolves when the program exits (code null: killed by the timeout). Rejects when it cannot start, e.g. ENOENT. */
export function run(cmd: string, args: string[], opts: { env?: NodeJS.ProcessEnv; timeout?: number } = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: { ...process.env, ...opts.env }, windowsHide: true, timeout: opts.timeout });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

export const notInstalled = (err: unknown): boolean => (err as NodeJS.ErrnoException).code === "ENOENT";
