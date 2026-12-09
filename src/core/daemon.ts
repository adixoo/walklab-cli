// One dashboard server per user for all projects. The CLI, the MCP server and the browser find it through a lock file.
import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { configDir } from "./keys.js";

export type Lock = { readonly port: number; readonly token: string; readonly pid: number; readonly version: string };

export const lockFile = (): string => path.join(configDir(), "server.json");
export const tokenFile = (): string => path.join(configDir(), "token");
export const urlOf = (lock: Lock): string => `http://127.0.0.1:${lock.port}`;
/** The token rides in the URL fragment, which browsers never send to servers or write to logs. */
export const dashboardUrl = (lock: Lock, project?: number): string => `${urlOf(lock)}/#token=${lock.token}${project ? `&project=${project}` : ""}`;

export function readLock(): Lock | null {
  try {
    return JSON.parse(readFileSync(lockFile(), "utf8")) as Lock;
  } catch {
    return null;
  }
}

/** Calls the project's server API. Throws with the server's own message on errors. */
export async function api<T>(lock: Lock, route: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${urlOf(lock)}${route}`, {
    method: init.method ?? "GET",
    headers: { "x-walklab-token": lock.token, ...(init.body === undefined ? {} : { "content-type": "application/json" }) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

const alive = async (lock: Lock | null): Promise<boolean> => !!lock && api(lock, "/api/health").then(() => true, () => false);

/** Returns the running server, starting a detached one when there is none. */
export async function ensureDaemon(): Promise<Lock> {
  const current = readLock();
  if (await alive(current)) return current as Lock;
  rmSync(lockFile(), { force: true }); // stale: its process is gone

  const cli = fileURLToPath(new URL("../cli.js", import.meta.url));
  const child = spawn(process.execPath, [cli, "serve"], { detached: true, stdio: "ignore", windowsHide: true });
  child.unref();

  for (let waited = 0; waited < 15_000; waited += 150) {
    await sleep(150);
    const lock = readLock();
    if (await alive(lock)) return lock as Lock;
  }
  throw new Error("The dashboard server did not start. Run `walklab serve` to see why.");
}

/** Starts the server if needed and adds the folder as a project (or finds it). Returns the server and the project id. */
export async function openProject(folder: string): Promise<{ lock: Lock; id: number }> {
  const lock = await ensureDaemon();
  const project = await api<{ id: number }>(lock, "/api/projects", { method: "POST", body: { path: folder } });
  return { lock, id: project.id };
}
