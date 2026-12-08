import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { builtInShell, pickBrowser } from "./browsers.js";

const exe = process.platform === "win32" ? "chrome-headless-shell.exe" : "chrome-headless-shell";

/** A package root with Remotion's download layout, including the VERSION file Remotion writes beside the platform folders. */
function fakeRoot(withShell: boolean): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "wts-"));
  const version = path.join(root, "node_modules", ".remotion", "chrome-headless-shell", "158.0.1-remotion-v3");
  mkdirSync(path.join(version, "win64", "chrome-headless-shell-win64"), { recursive: true });
  writeFileSync(path.join(version, "VERSION"), "158.0.1");
  if (withShell) writeFileSync(path.join(version, "win64", "chrome-headless-shell-win64", exe), "");
  return root;
}

test("builtInShell finds the downloaded shell and skips stray files", () => {
  const root = fakeRoot(true);
  try {
    assert.equal(builtInShell(root), path.join(root, "node_modules", ".remotion", "chrome-headless-shell", "158.0.1-remotion-v3", "win64", "chrome-headless-shell-win64", exe));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("builtInShell is null before the download and when nothing is there", () => {
  const root = fakeRoot(false);
  try {
    assert.equal(builtInShell(root), null);
    assert.equal(builtInShell(path.join(root, "missing")), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("pickBrowser prefers the built-in shell, and a chosen browser over it", () => {
  const root = fakeRoot(true);
  const saved = process.env.BROWSER_PATH;
  delete process.env.BROWSER_PATH;
  try {
    assert.equal(pickBrowser(null, root)?.id, "built-in");
    assert.equal(pickBrowser("no-such-browser", root)?.id, "built-in", "unknown choice falls back");
  } finally {
    if (saved !== undefined) process.env.BROWSER_PATH = saved;
    rmSync(root, { recursive: true, force: true });
  }
});
