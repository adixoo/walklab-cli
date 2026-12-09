import { test } from "node:test";
import assert from "node:assert/strict";
import { fitScale } from "./browser.js";
import { pageAreaProblem, trimStartMs } from "./capture-native.js";

test("a page area within the frame line's pixels of the page is fine; one a browser bar cut down is an error", () => {
  const page = { width: 1848, height: 972 };
  assert.equal(pageAreaProblem({ width: 1848, height: 973 }, page), null);
  assert.equal(pageAreaProblem({ width: 1846, height: 970 }, page), null);
  assert.match(pageAreaProblem({ width: 1848, height: 912 }, page) ?? "", /browser bar or dialog/); // Brave's analytics bar
});

test("the native window is drawn as large as the work area allows, up to 2x", () => {
  const page = { width: 1680, height: 884 };
  assert.equal(fitScale(page, { w: 1920, h: 1032, barW: 2, barH: 32 }), 1.12); // 1080p laptop: the height limits it
  assert.equal(fitScale(page, { w: 3840, h: 2112, barW: 2, barH: 32 }), 2); // 4K: capped at the screencast's 2x
  assert.ok(fitScale(page, { w: 1366, h: 728, barW: 2, barH: 32 }) < 1); // too small: the caller falls back to the screencast
});

const csv = "ms,rgb\n0.000,102030\n16.700,102030\n1033.300,ff00ff\n1050.000,ff00ff\n1100.000,102030\n";

test("the recording starts as far after the first flash frame as t0 is after the flash", () => {
  assert.equal(trimStartMs(csv, 5000, 5900), 1033.3 + 900);
});

test("a flash frame slightly off the exact colour still counts", () => {
  assert.equal(trimStartMs("ms,rgb\n0.000,101010\n500.000,fa04f8\n", 0, 0), 500);
});

test("a capture that never shows the flash is an error, not a guess", () => {
  assert.throws(() => trimStartMs("ms,rgb\n0.000,102030\n16.700,102030\n", 5000, 5900), /never showed the sync flash/);
  assert.throws(() => trimStartMs("ms,rgb\n", 0, 0), /never showed the sync flash/);
});
