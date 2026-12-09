// What every recorder (screencast, tab capture, native window capture) hands to record.ts, and the one encoder they share.
import { spawnSync } from "node:child_process";
import { REMOTION_CLI as CLI } from "../paths.js";
import type { Span } from "./plan.js";

export const TAB_TITLE = "walklab-capture-target"; // the app tab carries this title while a recorder finds it (Chrome tab capture, native window capture)
// Fixed: the output frame rate (settings.fps) is Remotion's job; it samples recordings at 30 or 60.
export const RECORDING_FPS = 60;
const CRF = 12; // near-lossless; the final render compresses again

export type Pixels = { width: number; height: number };
/** A running capture. save writes recording.mp4 from t0 (ms epoch) for durationMs, after stop. */
export interface Capture { stop: () => Promise<void>; save: (t0: number, durationMs: number, out: string, size: Pixels, moves: Span[]) => void }

/**
 * Runs Remotion's bundled ffmpeg on the inputs, writing a constant-frame-rate, near-lossless H.264 file at size.
 * crop (x, y, width, height in input pixels) cuts the wanted area out first, before the scale (exact: yuv420 would round odd offsets down).
 * veryfast: this file is only an intermediate, and the final render compresses it again.
 */
export function toMp4(input: string[], fps: number, size: Pixels, out: string, crop?: Pixels & { x: number; y: number }): void {
  const shape = crop ? ["-vf", `crop=${crop.width}:${crop.height}:${crop.x}:${crop.y}:exact=1,scale=${size.width}:${size.height}`] : ["-s", `${size.width}x${size.height}`];
  const args = ["ffmpeg", "-loglevel", "error", ...input, "-fps_mode", "cfr", "-r", String(fps), ...shape, "-c:v", "libx264", "-preset", "veryfast", "-crf", String(CRF), "-pix_fmt", "yuv420p", "-y", out];
  const run = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`Encoding the recording failed: ${run.stderr.trim().split("\n").pop()}`);
}
