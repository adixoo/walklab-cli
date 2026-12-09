import { test } from "node:test";
import assert from "node:assert/strict";
import { validateVideo, type Timeline } from "./plan.js";
import { fromScript } from "./render.js";

test("the render takes captions, callouts, voice clips and zooms from the script as it is now", () => {
  const video = validateVideo({
    url: "/",
    app: { name: "A" },
    settings: { zoom: "subtle" },
    steps: [{ action: "goto", subtitle: "New caption" }, { action: "hover", target: "#x", callout: "New callout", subtitlePosition: "top" }],
  });
  const timeline: Timeline = {
    durationMs: 4000,
    cutMs: 0,
    segments: [],
    zooms: [],
    moves: [],
    clicks: [],
    steps: [{ startMs: 0, endMs: 2000, subtitle: "Old", position: null, voice: "voice/old.wav" }, { startMs: 2000, endMs: 4000, subtitle: null, position: null, voice: null }],
    aims: [{ step: 1, startMs: 2000, endMs: 4000, box: { x: 100, y: 100, w: 200, h: 60 } }],
    highlights: [{ startMs: 2000, endMs: 4000, x: 0, y: 0, w: 10, h: 10, dim: true, callout: "Old", step: 1 }],
  };
  const t = fromScript(timeline, video, { step1: { src: "voice/new.wav", ms: 900 } });
  assert.deepEqual(t.steps.map((s) => [s.subtitle, s.position, s.voice]), [["New caption", null, "voice/new.wav"], [null, "top", null]]);
  assert.equal(t.highlights[0].callout, "New callout");
  assert.deepEqual(t.zooms.map((z) => [z.startMs, z.scale]), [[2000, 1.3]]);
  const older = fromScript({ ...timeline, aims: undefined, zooms: [{ startMs: 1, endMs: 2, scale: 2, ox: 0, oy: 0 }] }, video, {});
  assert.equal(older.zooms[0].scale, 2, "recordings made before aims keep their zooms");
});
