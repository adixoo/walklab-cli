import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { addKey, envWithKeys, maskedKeys, removeKey, useKey } from "./keys.js";

let home: string;
beforeEach(() => {
  home = mkdtempSync(path.join(os.tmpdir(), "walklab-keys-"));
  process.env.WALKLAB_HOME = home;
  delete process.env.ELEVENLABS_API_KEY;
  delete process.env.SARVAM_API_KEY;
});
afterEach(() => {
  delete process.env.WALKLAB_HOME;
  rmSync(home, { recursive: true, force: true });
});
const eleven = () => maskedKeys().find((p) => p.id === "elevenlabs")!;

test("a provider keeps several keys; the first is used until another is picked", () => {
  addKey("elevenlabs", "Work", "work-key-1234");
  addKey("elevenlabs", "", "home-key-5678");
  assert.deepEqual(eleven().keys.map((k) => [k.label, k.hint, k.active]), [["Work", "•••• 1234", true], ["Key 2", "•••• 5678", false]]);
  assert.equal(envWithKeys().ELEVENLABS_API_KEY, "work-key-1234");

  useKey(eleven().keys[1].id);
  assert.equal(envWithKeys().ELEVENLABS_API_KEY, "home-key-5678");
  assert.throws(() => addKey("elevenlabs", "Again", "home-key-5678"), /already saved as "Key 2"/);
  assert.throws(() => addKey("sarvam", "x", "short"), /does not look like an API key/);
});

test("a project can pick its own key; a key of another provider or a deleted key falls back", () => {
  addKey("elevenlabs", "Work", "work-key-1234");
  addKey("elevenlabs", "Client", "client-key-9999");
  addKey("sarvam", "S", "sarvam-key-0000");
  const client = eleven().keys[1].id;
  assert.equal(envWithKeys(client).ELEVENLABS_API_KEY, "client-key-9999");
  assert.equal(envWithKeys(client).SARVAM_API_KEY, "sarvam-key-0000");

  removeKey(eleven().keys[0].id);
  assert.equal(eleven().keys[0].active, true, "the next key takes over");
  removeKey(client);
  assert.equal(envWithKeys(client).ELEVENLABS_API_KEY, undefined);
});

test("saved keys win over environment variables, which are used when nothing is saved", () => {
  process.env.ELEVENLABS_API_KEY = "from-env-abcd";
  assert.equal(eleven().envHint, "•••• abcd");
  assert.equal(envWithKeys().ELEVENLABS_API_KEY, "from-env-abcd");
  addKey("elevenlabs", "Saved", "saved-key-1234");
  assert.equal(envWithKeys().ELEVENLABS_API_KEY, "saved-key-1234");
});

test("keys saved by the first version are read as one key each", () => {
  writeFileSync(path.join(home, "keys.json"), JSON.stringify({ SARVAM_API_KEY: "old-sarvam-key" }));
  const sarvam = maskedKeys().find((p) => p.id === "sarvam")!;
  assert.deepEqual(sarvam.keys.map((k) => [k.label, k.active]), [["Key 1", true]]);
  assert.equal(envWithKeys().SARVAM_API_KEY, "old-sarvam-key");
});
