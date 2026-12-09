import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, existsSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { Step } from "../engine/plan.js";
import { Store } from "./db.js";
import { changes, dropVideo, keepVideo, recordStatus, restoredOverrides, same, stepInputs, stepStatus, versionDetail, versionNote, videoPath } from "./versions.js";

const script = () => ({
  url: "/",
  intro: "Hi",
  steps: [{ action: "goto", subtitle: "One" }, { action: "click", target: "#a", subtitle: "Two" }] as Partial<Step>[],
  settings: { aspect: "16:9", frame: "laptop", zoom: "subtle", captionStyle: "classic", voice: { provider: "none" } },
});

const workDir = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "walklab-versions-"));
  mkdirSync(path.join(dir, "build"));
  return dir;
};

test("changes names what differs: steps by number, settings by name", () => {
  const a = script();
  const b = script();
  b.steps[1].subtitle = "Changed";
  b.settings.captionStyle = "bold";
  assert.deepEqual(changes(a, b), ["step 2", "captionStyle"]);
  assert.deepEqual(changes(a, script()), []);
  assert.ok(same({ x: 1, y: 2 }, { y: 2, x: 1 }), "key order does not count as a change");
});

test("a caption style change leaves the recording up to date but makes the render stale", () => {
  const work = workDir();
  const before = script();
  const after = { ...script(), settings: { ...script().settings, captionStyle: "bold" } };
  const ran = (step: "record" | "render") => ({ inputs: stepInputs(step, before, work), at: 1 });
  assert.equal(stepStatus(ran("record"), stepInputs("record", after, work)).state, "ok");
  assert.deepEqual(stepStatus(ran("render"), stepInputs("render", after, work)), { state: "stale", at: 1, changed: ["captionStyle"] });
});

test("a changed step makes the recording stale; a new recording makes the render stale", () => {
  const work = workDir();
  const before = script();
  const after = script();
  after.steps[0].action = "hover";
  const record = { inputs: stepInputs("record", before, work), at: 1 };
  assert.deepEqual(stepStatus(record, stepInputs("record", after, work)).changed, ["step 1"]);

  const render = { inputs: stepInputs("render", before, work), at: 1 };
  writeFileSync(path.join(work, "build", "timeline.json"), "{}");
  assert.deepEqual(stepStatus(render, stepInputs("render", before, work)).changed, ["the recording"]);
});

test("never-run steps say so; build stays done once built", () => {
  assert.equal(stepStatus(undefined, {}).state, "never");
  assert.equal(stepStatus({ inputs: {}, at: 5 }, {}).state, "ok");
});

test("version notes describe the change from the version before", () => {
  const a = script();
  const b = { ...script(), intro: "Hello" };
  assert.equal(versionNote(undefined, a), "First version");
  assert.equal(versionNote(a, b), "intro");
  assert.equal(versionNote(a, script()), "Same script and settings");
});

test("restoring keeps only settings that differ from what the project inherits, and clears the rest", () => {
  const inherited = { aspect: "16:9", captionStyle: "classic", zoom: "subtle" };
  const version = { aspect: "16:9", captionStyle: "bold", zoom: "subtle" };
  assert.deepEqual(restoredOverrides(version, inherited, { zoom: "strong" }), { zoom: null, captionStyle: "bold" });
});

test("each version keeps its own copy of the video until it is deleted", () => {
  const work = workDir();
  const output = path.join(work, "app.mp4");
  writeFileSync(output, "video");
  const name = keepVideo(work, output, 3);
  assert.equal(name, "v3.mp4");
  assert.ok(existsSync(videoPath(work, name)));
  dropVideo(work, name);
  assert.ok(!existsSync(videoPath(work, name)));
  rmSync(work, { recursive: true, force: true });
});

test("versions are numbered per project, newest first, after the highest one left", () => {
  const store = new Store(":memory:");
  const a = store.addProject("/apps/a", "a");
  const b = store.addProject("/apps/b", "b");
  assert.equal(store.addVersion(a.id, script(), {}, "First version", () => "v1.mp4"), 1);
  assert.equal(store.addVersion(a.id, script(), {}, "intro", () => null), 2);
  assert.equal(store.addVersion(b.id, script(), {}, "First version", () => null), 1);
  assert.deepEqual(store.versions(a.id).map((v) => [v.number, v.video]), [[2, null], [1, "v1.mp4"]]);
  store.deleteVersion(a.id, 2);
  assert.equal(store.addVersion(a.id, script(), {}, "again", () => null), 2, "MAX + 1 after deleting the newest");
  store.deleteVersion(a.id, 1);
  assert.equal(store.version(a.id, 1), null);

  store.saveRun(a.id, "record", { steps: [1] });
  store.saveRun(a.id, "record", { steps: [2] });
  assert.deepEqual(store.runs(a.id).record.inputs, { steps: [2] });
  store.removeProject(a.id);
  assert.deepEqual([store.versions(a.id), store.runs(a.id)], [[], {}]);
  assert.equal(store.versions(b.id).length, 1, "other projects keep theirs");
});

test("removing a project's files deletes only its .walklab folder", async () => {
  const { deleteWorkFiles, workFiles } = await import("./config.js");
  const project = mkdtempSync(path.join(os.tmpdir(), "walklab-remove-"));
  writeFileSync(path.join(project, "index.html"), "app");
  mkdirSync(path.join(project, ".walklab", "versions"), { recursive: true });
  mkdirSync(path.join(project, ".walklab", "build"));
  writeFileSync(path.join(project, ".walklab", "app.mp4"), "12345");
  writeFileSync(path.join(project, ".walklab", "versions", "v1.mp4"), "123");
  writeFileSync(path.join(project, ".walklab", "build", "recording.mp4"), "1");
  assert.deepEqual(workFiles(project), { bytes: 9, videos: 2 }, "the raw recording is not counted as a video");
  deleteWorkFiles(project);
  assert.ok(!existsSync(path.join(project, ".walklab")));
  assert.ok(existsSync(path.join(project, "index.html")), "the app is left alone");
  assert.deepEqual(workFiles(project), { bytes: 0, videos: 0 });
  rmSync(project, { recursive: true, force: true });
});

test("a database from before versions kept their inputs gets the column added", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), "walklab-db-")), "studio.db");
  const old = new DatabaseSync(file);
  old.exec("CREATE TABLE versions (project_id INTEGER NOT NULL, number INTEGER NOT NULL, created_at INTEGER NOT NULL, script TEXT NOT NULL, note TEXT NOT NULL, video TEXT, PRIMARY KEY (project_id, number))");
  old.exec(`INSERT INTO versions VALUES (1, 1, 5, '{}', 'First version', NULL)`);
  old.close();
  const store = new Store(file);
  assert.equal(store.version(1, 1)?.inputs, null, "old rows have no inputs");
  assert.equal(store.addVersion(1, {}, { a: 1 }, "next", () => null), 2);
  assert.deepEqual(store.version(1, 2)?.inputs, { a: 1 });
  store.close();
});

/** A recording of script() made with these inputs: two steps, each on screen for 2 s; zooms can go to 1.3x sharply. */
const recorded = (work: string, extra: Record<string, unknown> = {}) => {
  const timeline = {
    durationMs: 4000, cutMs: 0, segments: [{ srcMs: 0, outMs: 0, lenMs: 4000 }],
    steps: [{ startMs: 0, endMs: 2000 }, { startMs: 2000, endMs: 4000 }].map((s) => ({ ...s, subtitle: null, position: null, voice: null })),
    zooms: [], aims: [{ step: 1, startMs: 2000, endMs: 4000, box: { x: 100, y: 100, w: 200, h: 60 } }], sharpZoom: 1.3,
    moves: [], clicks: [], highlights: [], ...extra,
  };
  writeFileSync(path.join(work, "build", "timeline.json"), JSON.stringify(timeline));
  return { inputs: stepInputs("record", script(), work), at: 1 };
};

test("record: caption text, callouts and the zoom flag are not part of the recording", () => {
  const work = workDir();
  const last = recorded(work);
  const after = script();
  after.steps[1] = { ...after.steps[1], subtitle: "New words", callout: "Hi", zoom: false };
  assert.deepEqual(recordStatus(last, after, work), { state: "ok", at: 1, changed: [] });
});

test("record: a changed step is recorded again from that step; a new address or screen from the start", () => {
  const work = workDir();
  const last = recorded(work);
  const target = script();
  target.steps[1].target = "#b";
  assert.deepEqual(recordStatus(last, target, work), { state: "stale", at: 1, changed: ["step 2"], from: 1 });
  const added = script();
  added.steps.push({ action: "hover", target: "#c" });
  assert.equal(recordStatus(last, added, work).from, 2, "a step added at the end records only that step");
  const url = { ...script(), url: "/other" };
  assert.equal(recordStatus(last, url, work).from, 0);
  const frame = { ...script(), settings: { ...script().settings, frame: "browser" } };
  assert.equal(recordStatus(last, frame, work).from, 0);
});

test("record: a step that now needs more time than it had on screen is recorded again from there", () => {
  const work = workDir();
  const last = recorded(work);
  writeFileSync(path.join(work, "build", "voice.json"), JSON.stringify({ step2: { src: "voice/b.wav", ms: 2500 } }));
  assert.deepEqual(recordStatus(last, script(), work), { state: "stale", at: 1, changed: ["step 2 needs more time"], from: 1 });
  writeFileSync(path.join(work, "build", "voice.json"), JSON.stringify({ step2: { src: "voice/b.wav", ms: 1200 } }));
  assert.equal(recordStatus(last, script(), work).state, "ok", "a shorter line fits in the time it had");
});

test("record: a deeper zoom than the recording is sharp for records again; a lighter one is a render change", () => {
  const work = workDir();
  const last = recorded(work);
  const strong = { ...script(), settings: { ...script().settings, zoom: "strong" } };
  assert.deepEqual(recordStatus(last, strong, work), { state: "stale", at: 1, changed: ["zoom needs a sharper recording"], from: 0 });
  const off = { ...script(), settings: { ...script().settings, zoom: "off" } };
  assert.equal(recordStatus(last, off, work).state, "ok");
});

test("record: inputs saved before they were narrowed do not force a new recording", () => {
  const work = workDir();
  recorded(work);
  const old = { url: "/", steps: script().steps, aspect: "16:9", frame: "laptop", zoom: "subtle", voiceClips: "abc123" };
  assert.equal(recordStatus({ inputs: old, at: 1 }, script(), work).state, "ok");
});

test("versionDetail lists the scenes and voice, and whether its clips and recording are still on disk", () => {
  const s = { ...script(), app: { name: "Shop" }, settings: { ...script().settings, voice: { provider: "piper", voice: "amy" } } };
  const d = versionDetail(s, { recording: "aaa", voiceClips: "bbb" }, { recording: "aaa", voiceClips: "ccc" });
  assert.equal(d.app, "Shop");
  assert.deepEqual(d.scenes, s.steps);
  assert.equal(d.intro, "Hi");
  assert.equal(d.outro, null);
  assert.deepEqual(d.voice, { provider: "piper", voice: "amy" });
  assert.equal(d.recordingOnDisk, true);
  assert.equal(d.voiceOnDisk, false, "the clips were made again since");
  assert.equal(versionDetail(script(), null, { recording: "aaa" }).recordingOnDisk, false, "versions saved before inputs were kept");
  assert.equal(versionDetail(script(), null, null).voice, null, "no voice");
});
