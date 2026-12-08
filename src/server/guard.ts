// Request checks for the local server. It holds API keys and can run builds, so only this machine's dashboard may call it.
import { timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";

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
