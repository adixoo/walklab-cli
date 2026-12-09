import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { DEFAULT_SETTINGS } from "../engine/plan.js";
import { checkSettings, effectiveSettings, readScript } from "./config.js";
import { Store } from "./db.js";

test("a folder becomes one project, however often it is added", () => {
  const store = new Store(":memory:");
  const a = store.addProject("/apps/shop", "shop");
  const again = store.addProject("/apps/shop", "other name");
  assert.equal(again.id, a.id);
  assert.equal(again.name, "shop");
  store.addProject("/apps/blog", "blog");
  assert.equal(store.projects().length, 2);
  store.renameProject(a.id, "Shop");
  assert.equal(store.project(a.id)?.name, "Shop");
});

test("project overrides win over global settings, and null hands a setting back to global", () => {
  const store = new Store(":memory:");
  const p = store.addProject("/apps/shop", "shop");
  store.patchSettings("global", { aspect: "16:9", captionStyle: "classic", music: { file: "a.mp3", volume: 0.2 } });
  store.patchSettings(p.id, { aspect: "9:16" });
  const own = effectiveSettings(store, p.id);
  assert.deepEqual([own.aspect, own.captionStyle, own.music], ["9:16", "classic", { file: "a.mp3", volume: 0.2 }]);
  store.patchSettings(p.id, { aspect: null });
  assert.equal(effectiveSettings(store, p.id).aspect, "16:9");
});

test("settings nobody chose are the defaults the dashboard shows, so an old script's own settings never win", () => {
  const store = new Store(":memory:");
  const p = store.addProject("/apps/shop", "shop");
  assert.deepEqual(effectiveSettings(store, p.id), DEFAULT_SETTINGS);
  assert.deepEqual(store.settings("machine"), {}, "scopes stay apart");
});

test("removing a project drops its overrides but not other projects' or global settings", () => {
  const store = new Store(":memory:");
  const a = store.addProject("/apps/a", "a");
  const b = store.addProject("/apps/b", "b");
  store.patchSettings("global", { zoom: "strong" });
  store.patchSettings(a.id, { frame: "plain" });
  store.patchSettings(b.id, { frame: "app" });
  store.removeProject(a.id);
  assert.equal(store.project(a.id), null);
  assert.deepEqual(store.settings(a.id), {});
  assert.deepEqual(store.settings(b.id), { frame: "app" });
  assert.deepEqual(store.settings("global"), { zoom: "strong" });
});

test("checkSettings rejects names that are not settings, so typos are not stored", () => {
  assert.throws(() => checkSettings({ aspect: "9:16", bogus: 1 }), /bogus/);
  assert.doesNotThrow(() => checkSettings({ aspect: "9:16", music: null }));
});

test("a font saved as captionFont moves to font, in the settings and in the last render's inputs", () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "walklab-db-")), "studio.db");
  const old = new Store(file);
  const p = old.addProject("/apps/shop", "shop");
  old.patchSettings("global", { captionFont: "Lato" });
  old.patchSettings(p.id, { captionFont: "Poppins", font: "Inter" });
  old.saveRun(p.id, "render", { settings: { captionFont: "Lato", zoom: "off" } });
  const store = new Store(file);
  assert.deepEqual(store.settings("global"), { font: "Lato" });
  assert.deepEqual(store.settings(p.id), { font: "Inter" });
  assert.deepEqual(store.runs(p.id).render.inputs, { settings: { font: "Lato", zoom: "off" } });
});

test("an older video.json's captionFont reads as font", () => {
  const project = mkdtempSync(path.join(tmpdir(), "walklab-app-"));
  mkdirSync(path.join(project, ".walklab"));
  writeFileSync(path.join(project, ".walklab", "video.json"), JSON.stringify({ url: "/", settings: { captionFont: "Lato", zoom: "off" } }));
  assert.deepEqual(readScript(project)?.settings, { font: "Lato", zoom: "off" });
});

test("a version saved before its render gets its video later", () => {
  const store = new Store(":memory:");
  const p = store.addProject("/apps/shop", "shop");
  const n = store.addVersion(p.id, { url: "a" }, null, "First version", () => null);
  assert.equal(store.version(p.id, n)?.inputs, null);
  assert.equal(store.version(p.id, n)?.video, null);
  store.setVideo(p.id, n, { recording: "abc" }, "v1.mp4");
  assert.deepEqual(store.version(p.id, n)?.inputs, { recording: "abc" });
  assert.equal(store.version(p.id, n)?.video, "v1.mp4");
  assert.equal(store.versions(p.id).length, 1);
});
