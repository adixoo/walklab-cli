// Request checks for the local server. It holds API keys and can run builds, so only this machine's dashboard may call it.
import { timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import path from "node:path";

const hostsFor = (port: number) => [`127.0.0.1:${port}`, `localhost:${port}`];

/** Blocks DNS rebinding (wrong Host) and other websites (foreign Origin). Requests without an Origin come from tools, not pages. */
export function sameMachine(headers: IncomingHttpHeaders, port: number): boolean {
  const hosts = hostsFor(port);
  if (!headers.host || !hosts.includes(headers.host)) return false;
  const origin = headers.origin;
  return origin === undefined || hosts.some((h) => origin === `http://${h}`);
}

/** Constant-time token comparison. */
export function tokenMatches(given: unknown, token: string): boolean {
  if (typeof given !== "string" || given.length !== token.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(token));
}

/** A file inside folder named by a request path (URL-encoded), or null when it would leave the folder or is badly encoded. */
export function fileInside(folder: string, requested: string): string | null {
  let name: string;
  try {
    name = decodeURIComponent(requested);
  } catch {
    return null;
  }
  const root = path.resolve(folder);
  const file = path.resolve(root, name);
  return file.startsWith(root + path.sep) ? file : null;
}
