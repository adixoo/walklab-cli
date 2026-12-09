import assert from "node:assert/strict";
import { test } from "node:test";
import { highlights } from "./highlights.js";

const texts = (log: string[], state: "running" | "done" | "failed" = "done", step = "render") => highlights({ step: step as "render", state, log }).map((h) => `${h.tone}: ${h.text}`);

test("a render keeps only what matters, in plain words", () => {
  const log = [
    "▶ Render (changed: captionStyle)",
    "Rendering at draft quality, 30 fps",
    "Bundling code ━━━ 100%",
    "Copying public dir 26.4 MB",
    "Getting composition",
    "Codec h264",
    "Concurrency 4x",
    "Rendered 5707/5707, time remaining: 0s",
    "Video: C:\\app\\.walklab\\shop.mp4  (3:10)",
    "Saved as version v6",
  ];
  assert.deepEqual(texts(log), ["info: Render…", "info: Making the video in draft quality", "ok: Video ready, 3:10 long", "ok: Saved as v6"]);
});

test("while running, progress is one line with the time left", () => {
  assert.deepEqual(texts(["Rendering at standard quality, 30 fps", "Rendered 568/5707, time remaining: 3m 57s"], "running"), [
    "info: Making the video in standard quality",
    "busy: 9% done, about 3m 57s left",
  ]);
});

test("scenes, voice clips and cuts become counts", () => {
  const record = ["✓ 1/3 goto  \"Book lanes.\"", "  ✂ cut 1.5 s of loading", "✓ 2/3 click  \"Pick a plan.\"", "  ✂ cut 0.9 s of loading"];
  assert.deepEqual(texts(record, "running", "record"), ["busy: Recording scene 3 of 3", "info: Cut 2 s of loading screens"]);
  assert.deepEqual(texts([...record, "✓ 3/3 hover  \"Club or Pro.\"", "Recorded 42.0 s"], "done", "record"), ["ok: Recorded 3 of 3 scenes", "info: Cut 2 s of loading screens", "ok: Recorded 0:42 of your app"]);
  const voice = ["✓ intro   2.1s  Hi there", "= step1   1.4s  Open the app", "✓ step2   3.0s  Click save", "Predicted length: 1:05"];
  assert.deepEqual(texts(voice, "done", "voice"), ["info: The video will be about 1:05 long", "ok: 3 voice clips ready (1 reused)"]);
});

test("the script step says how long the video will be, not the whole script", () => {
  assert.deepEqual(texts(["VIDEO SCRIPT: Shop", "16:9 · 30 fps · browser frame", "Length: about 3:02 (auto)", " 0:00  INTRO (5.7 s)"], "done", "preview"), ["info: The video will be about 3:02 long"]);
});

test("errors are kept once, without stack lines; a failure always says something", () => {
  assert.deepEqual(texts(["Error: Could not reach http://localhost:5173", "    at connect (net.js:1:1)", "✗ Could not reach http://localhost:5173"], "failed", "record"), [
    "bad: Could not reach http://localhost:5173",
  ]);
  assert.deepEqual(texts(["some noise"], "failed"), ["bad: Something went wrong. The full output says what."]);
  assert.deepEqual(texts([], "done"), ["ok: Done"]);
});
