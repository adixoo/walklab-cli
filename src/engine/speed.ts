// How fast this computer renders, per quality, measured on each render: frames per second of waiting. Used to tell the
// user how long a render will take before they start it. Kept in the user's config folder, since it is about the computer.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { configDir } from "../core/keys.js";
import { DEFAULT_RENDER_SPEED, QUALITIES, type Quality } from "./plan.js";

const file = (): string => path.join(configDir(), "render-speed.json");

/** Frames per second per quality: measured here, or the defaults before the first render. */
export function renderSpeed(): Record<Quality, number> {
  const saved = existsSync(file()) ? (JSON.parse(readFileSync(file(), "utf8")) as Partial<Record<Quality, unknown>>) : {};
  return Object.fromEntries(QUALITIES.map((q) => [q, typeof saved[q] === "number" && saved[q] > 0 ? saved[q] : DEFAULT_RENDER_SPEED[q]])) as Record<Quality, number>;
}

/** Remembers a render's speed, averaged with the last one so one slow render (a busy computer) does not swing it. */
export function saveRenderSpeed(quality: Quality, framesPerSecond: number): void {
  const speed = renderSpeed();
  const known = existsSync(file()) && (JSON.parse(readFileSync(file(), "utf8")) as Record<string, unknown>)[quality] !== undefined;
  speed[quality] = Math.round((known ? (speed[quality] + framesPerSecond) / 2 : framesPerSecond) * 10) / 10;
  mkdirSync(path.dirname(file()), { recursive: true });
  writeFileSync(file(), JSON.stringify(speed));
}
