import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSetting, rerunPlan } from "./agent.js";

test("the reply after a change names what will rerun, from which step, and what is kept", () => {
  const ok = { state: "ok" as const, changed: [] };
  const text = rerunPlan({ build: ok, voice: { state: "stale", changed: ["spoken lines 3"] }, record: { state: "stale", changed: ["step 3"], from: 2 }, render: { state: "stale", changed: ["step 3"] } }, false);
  assert.equal(text, 'Out of date: voice (spoken lines 3); record from step 3 (step 3); render (step 3). Kept as they are: build. Run "walklab run make" to update only these.');
  assert.equal(rerunPlan({ build: ok, voice: { state: "stale", changed: ["spoken lines 1"] }, record: ok, render: ok }, true), "Everything is up to date; nothing to run.", "voice that is off never counts");
});

test("settings given as key=value keep text as text and parse numbers, booleans, null and objects", () => {
  assert.deepEqual(parseSetting("aspect=9:16"), ["aspect", "9:16"]);
  assert.deepEqual(parseSetting("captionFont=Open Sans"), ["captionFont", "Open Sans"]);
  assert.deepEqual(parseSetting("captionSize=1.2"), ["captionSize", 1.2]);
  assert.deepEqual(parseSetting("music=null"), ["music", null]);
  assert.deepEqual(parseSetting('voice={"provider":"none"}'), ["voice", { provider: "none" }]);
  assert.deepEqual(parseSetting("note=a=b"), ["note", "a=b"]);
  assert.throws(() => parseSetting("aspect"), /key=value/);
  assert.throws(() => parseSetting("=1"), /key=value/);
});
