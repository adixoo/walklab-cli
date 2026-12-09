import assert from "node:assert/strict";
import { test } from "node:test";
import { appendLog, progressOf } from "./jobs.js";

test("a progress line replaces the previous one of its kind", () => {
  const log: string[] = [];
  appendLog(log, "Bundling\nRendered 1/463, time remaining: 9s\nRendered 2/463, time remaining: 8s\r\n");
  appendLog(log, "Rendered 3/463, time remaining: 7s\rEncoded 10/463\nEncoded 463/463\n\x1b[32mVideo: out.mp4\x1b[0m\n");
  assert.deepEqual(log, ["Bundling", "Rendered 3/463, time remaining: 7s", "Encoded 463/463", "Video: out.mp4"]);
});

test("numbered lines that say different things are all kept", () => {
  const log: string[] = [];
  appendLog(log, '✓ 1/3 goto  "Book lanes."\n✓ 2/3 click  "Pick a plan."\n✓ 3/3 hover  "Club or Pro."\n');
  assert.equal(log.length, 3);
});

test("the log keeps only its newest lines", () => {
  const log: string[] = [];
  appendLog(log, "a\nb\nc\nd", 2);
  assert.deepEqual(log, ["c", "d"]);
});

test("an up-to-date step is skipped unless forced, and make runs nothing when everything is up to date", async () => {
  const { mkdtempSync } = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { writeScript } = await import("./config.js");
  const { JobRunner } = await import("./jobs.js");
  const project = mkdtempSync(path.join(os.tmpdir(), "walklab-jobs-"));
  const settings = { voice: { provider: "none" } };
  writeScript(project, { url: "/", app: { name: "A" }, steps: [{ action: "goto" }] }, settings);
  const ok = { state: "ok" as const, at: 1, changed: [] };
  const runner = new JobRunner(project, () => settings, () => null, () => ({ build: ok, voice: ok, record: ok, render: ok }));

  const skipped = runner.start("record");
  assert.equal(skipped.state, "done");
  assert.match(skipped.log.join("\n"), /already up to date/);

  const make = runner.start("make");
  while (make.state === "running") await new Promise((r) => setTimeout(r, 10));
  assert.equal(make.state, "done");
  assert.deepEqual(make.log, ["✓ Build the app: up to date, skipped", "– Make the voice: voice is off, skipped", "✓ Record: up to date, skipped", "✓ Render: up to date, skipped", "✓ The video is up to date"]);
});

test("progressOf reads Remotion's render and encode lines, newest first, and takes the slower one", () => {
  assert.equal(progressOf(["Bundling code ━━━ 45%", "▶ Render"]), null, "no frames yet");
  const p = progressOf(["Rendering frames ━━━━━━━━━━ 100/400 1m 3s remaining", "Encoding video ━━━━━━━━━━  80/400", "Rendering frames ━━━━━━━━━━ 200/400 40s remaining"]);
  assert.deepEqual(p, {
    percent: 20,
    stages: [
      { label: "Rendering frames", fraction: 0.5, frames: "200/400", remaining: "40s" },
      { label: "Encoding video", fraction: 0.2, frames: "80/400", remaining: null },
    ],
  });
  const done = progressOf(["Rendered frames ━━━━━━━━━━ 4521ms", "Encoding video ━━━━━━━━━━ 390/400"]);
  assert.equal(done?.stages[0].fraction, 1, "a finished stage shows its time instead of frames");
  assert.equal(done?.percent, 97);
  assert.equal(progressOf(["Rendered 3/463, time remaining: 7s"])?.stages[0].remaining, "7s", "the older line format");
});
