import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_SETTINGS } from "../engine/plan.js";
import { checkSettings, effectiveSettings } from "./config.js";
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
