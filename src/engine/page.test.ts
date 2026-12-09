import { test } from "node:test";
import assert from "node:assert/strict";
import { Script } from "node:vm";
import { arc, PAGE_SCRIPT } from "./page.js";

test("arc starts and ends on the move's end points and bows off the straight line", () => {
  assert.deepEqual(arc(10, 20, 300, 400, 0), { x: 10, y: 20 });
  const end = arc(10, 20, 300, 400, 1);
  assert.ok(Math.abs(end.x - 300) < 1e-9 && Math.abs(end.y - 400) < 1e-9);
  const mid = arc(0, 0, 100, 0, 0.5);
  assert.equal(mid.x, 50);
  assert.ok(mid.y < -1, "a rightward move bows upward");
});

test("the injected page script is valid JavaScript with the arc inlined", () => {
  assert.doesNotThrow(() => new Script(PAGE_SCRIPT));
  assert.match(PAGE_SCRIPT, /function arc\(/);
});
