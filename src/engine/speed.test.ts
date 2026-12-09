import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_RENDER_SPEED } from "./plan.js";
import { renderSpeed, saveRenderSpeed } from "./speed.js";

test("render speed starts at the defaults, then averages measured renders", () => {
  const home = mkdtempSync(path.join(os.tmpdir(), "walklab-speed-"));
  process.env.WALKLAB_HOME = home;
  try {
    assert.deepEqual(renderSpeed(), DEFAULT_RENDER_SPEED);
    saveRenderSpeed("standard", 30);
    assert.equal(renderSpeed().standard, 30); // the first measurement replaces the default
    saveRenderSpeed("standard", 10);
    assert.equal(renderSpeed().standard, 20);
    assert.equal(renderSpeed().draft, DEFAULT_RENDER_SPEED.draft);
  } finally {
    delete process.env.WALKLAB_HOME;
    rmSync(home, { recursive: true, force: true });
  }
});
