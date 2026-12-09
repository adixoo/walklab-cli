import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileInside, sameMachine, tokenMatches } from "./guard.js";
import { loadToken, portsToTry } from "./server.js";

test("sameMachine accepts only this port on loopback names, and only same-origin pages", () => {
  assert.ok(sameMachine({ host: "127.0.0.1:4000" }, 4000));
  assert.ok(sameMachine({ host: "localhost:4000", origin: "http://localhost:4000" }, 4000));
  assert.ok(!sameMachine({ host: "evil.example:4000" }, 4000), "DNS rebinding host");
  assert.ok(!sameMachine({ host: "127.0.0.1:4001" }, 4000), "other port");
  assert.ok(!sameMachine({}, 4000), "no host");
  assert.ok(!sameMachine({ host: "127.0.0.1:4000", origin: "https://evil.example" }, 4000), "foreign page");
  assert.ok(!sameMachine({ host: "127.0.0.1:4000", origin: "null" }, 4000), "sandboxed or file page");
});

test("tokenMatches needs the exact token", () => {
  assert.ok(tokenMatches("abc123", "abc123"));
  assert.ok(!tokenMatches("abc124", "abc123"));
  assert.ok(!tokenMatches("abc", "abc123"));
  assert.ok(!tokenMatches(undefined, "abc123"));
  assert.ok(!tokenMatches(["abc123"], "abc123"));
});

test("the server keeps one address: 4747, then the next few ports, unless a port is asked for", () => {
  assert.deepEqual(portsToTry(null), [4747, 4748, 4749, 4750, 4751, 4752, 4753, 4754, 4755, 4756]);
  assert.deepEqual(portsToTry(5000), [5000]);
});

test("the access token is made once and reused after a restart", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "walklab-token-"));
  const file = path.join(dir, "token");
  const first = loadToken(file);
  assert.match(first, /^[\w-]{32}$/);
  assert.equal(loadToken(file), first);
  writeFileSync(file, "broken");
  assert.notEqual(loadToken(file), "broken");
  rmSync(dir, { recursive: true, force: true });
});

test("fileInside keeps requests inside the folder", () => {
  const root = path.resolve("build");
  assert.equal(fileInside(root, "voice/intro.wav"), path.join(root, "voice", "intro.wav"));
  assert.equal(fileInside(root, "fonts%2Finter.woff2"), path.join(root, "fonts", "inter.woff2"));
  assert.equal(fileInside(root, "../secret.txt"), null);
  assert.equal(fileInside(root, "..%2F..%2Fsecret.txt"), null);
  assert.equal(fileInside(root, "voice/../../secret.txt"), null);
  assert.equal(fileInside(root, path.resolve("elsewhere", "x.wav")), null, "an absolute path");
  assert.equal(fileInside(root, "%E0%A4%A"), null, "bad encoding");
  assert.equal(fileInside(root, "."), null, "the folder itself");
});
