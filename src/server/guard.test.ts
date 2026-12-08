import assert from "node:assert/strict";
import { test } from "node:test";
import { sameMachine, tokenMatches } from "./guard.js";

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
