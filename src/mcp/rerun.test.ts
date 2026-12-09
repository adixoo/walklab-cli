import { test } from "node:test";
import assert from "node:assert/strict";
import { rerunPlan } from "./server.js";

test("the reply after a change names what will rerun, from which step, and what is kept", () => {
  const ok = { state: "ok" as const, changed: [] };
  const text = rerunPlan({ build: ok, voice: { state: "stale", changed: ["spoken lines 3"] }, record: { state: "stale", changed: ["step 3"], from: 2 }, render: { state: "stale", changed: ["step 3"] } }, false);
  assert.equal(text, 'Out of date: voice (spoken lines 3); record from step 3 (step 3); render (step 3). Kept as they are: build. Run run_step "make" to update only these.');
  assert.equal(rerunPlan({ build: ok, voice: { state: "stale", changed: ["spoken lines 1"] }, record: ok, render: ok }, true), "Everything is up to date; nothing to run.", "voice that is off never counts");
});
