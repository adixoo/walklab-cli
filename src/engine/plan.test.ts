import { test } from "node:test";
import assert from "node:assert/strict";
import { highlightFor, wantsHighlight, applyCuts, estimateMs, holdFor, pcmToWav, screenFor, srtTime, toSrt, loadStyle, styleNames, validatePlan, validateVideo, wavDurationMs, zoomFor } from "./plan.js";

const base = (): any => ({ url: "https://example.test", app: { name: "Demo" }, steps: [{ action: "goto", subtitle: "Hello there" }] });

test("validatePlan names the bad step", () => {
  assert.throws(() => validatePlan({ url: "x", steps: [{ action: "goto" }, { action: "fly" }] }), /Step 2: unknown action "fly"/);
  assert.throws(() => validatePlan({ url: "x", steps: [{ action: "type", target: "#q" }] }), /Step 1 \(type\): missing "text"/);
  assert.throws(() => validatePlan({ url: "x", steps: [] }), /non-empty "steps"/);
  assert.throws(() => validatePlan({ steps: [{ action: "goto" }] }), /"url"/);
  assert.throws(() => validatePlan({ url: "x", steps: [{ action: "wait", ms: 5, holdMs: -1 }] }), /holdMs/);
  assert.throws(() => validatePlan({ url: "x", steps: [{ action: "goto", subtitlePosition: "middle" }] }), /subtitlePosition/);
  assert.throws(() => validatePlan({ url: "x", steps: [{ action: "goto", zoom: "yes" }] }), /"zoom" must be true or false/);
  assert.throws(() => validatePlan({ url: "x", steps: [{ action: "goto", highlight: 1 }] }), /"highlight"/);
  assert.throws(() => validatePlan({ url: "x", steps: [{ action: "goto", callout: "x".repeat(41) }] }), /"callout"/);
});

test("validateVideo fills defaults and rejects bad settings", () => {
  const v = validateVideo(base());
  assert.equal(v.settings.aspect, "16:9");
  assert.equal(v.settings.maxSeconds, null);
  assert.equal(v.settings.voice.provider, "none");
  assert.throws(() => validateVideo({ ...base(), app: undefined }), /"app"/);
  assert.throws(() => validateVideo({ ...base(), app: { name: "D", color: "teal" } }), /hex/);
  assert.throws(() => validateVideo({ ...base(), settings: { aspect: "4:3" } }), /aspect/);
  assert.throws(() => validateVideo({ ...base(), settings: { aspect: "9:16", frame: "laptop" } }), /not available for 9:16/);
  assert.throws(() => validateVideo({ ...base(), settings: { maxSeconds: 5 } }), /maxSeconds/);
  assert.throws(() => validateVideo({ ...base(), settings: { fps: 25 } }), /fps/);
  assert.equal(validateVideo(base()).settings.fps, 30);
  assert.throws(() => validateVideo({ ...base(), settings: { voice: { provider: "piper" } } }), /Piper voice/);
  assert.throws(() => validateVideo({ ...base(), settings: { music: { file: "a.mp3", volume: 2 } } }), /music/);
  assert.throws(() => validateVideo({ ...base(), intro: 3 }), /"intro"/);
  assert.ok(validateVideo({ ...base(), settings: { aspect: "9:16", frame: "browser", maxSeconds: 30, music: { file: "a.mp3" } } }));
  assert.equal(v.settings.captionStyle, "classic");
  assert.equal(v.settings.background, "aurora");
  assert.throws(() => validateVideo({ ...base(), settings: { captionStyle: "../bg/aurora" } }), /captionStyle must be one of/);
  assert.throws(() => validateVideo({ ...base(), settings: { background: "neon" } }), /background must be one of/);
});

test("holdFor covers the subtitle and the voice clip", () => {
  assert.equal(holdFor({ subtitle: "Two words" }), 1500);
  assert.equal(holdFor({ subtitle: "one two three four five six seven eight" }), 2800);
  assert.equal(holdFor({}), 600);
  assert.equal(holdFor({ subtitle: "Two words" }, 4000), 4300);
  assert.equal(holdFor({ subtitle: "Hi", holdMs: 0 }), 0);
  assert.equal(holdFor({ subtitle: "Hi", holdMs: 0 }, 1000), 1300);
});

test("screenFor halves the viewport on the 2x phone layout", () => {
  assert.deepEqual(screenFor("16:9", "plain").viewport, { width: 1920, height: 1080 });
  assert.deepEqual(screenFor("9:16", "plain").viewport, { width: 540, height: 960 });
});

test("zoomFor stays inside the screen and skips big targets", () => {
  const size = { w: 1920, h: 1080 };
  assert.deepEqual(zoomFor({ x: 900, y: 500, w: 120, h: 80 }, size, "subtle"), { scale: 1.3, ox: 960, oy: 540 });
  const corner = zoomFor({ x: 0, y: 0, w: 100, h: 50 }, size, "strong")!;
  assert.equal(corner.ox, 0);
  assert.equal(corner.oy, 0);
  assert.equal(zoomFor({ x: 0, y: 0, w: 1800, h: 900 }, size, "strong"), null);
  assert.equal(zoomFor({ x: 0, y: 0, w: 10, h: 10 }, size, "off"), null);
  // The visible region's centre lands on the target when there is room.
  const z = zoomFor({ x: 650, y: 300, w: 100, h: 100 }, size, "strong")!;
  assert.ok(Math.abs(z.ox + (960 - z.ox) / z.scale - 700) < 1);
});

test("WAV duration round-trips through pcmToWav", () => {
  const wav = pcmToWav(Buffer.alloc(22050 * 2 * 3), 22050); // 3 s of 16-bit mono
  assert.equal(wavDurationMs(wav), 3000);
  assert.throws(() => wavDurationMs(Buffer.from("not a wav file at all, no")), /not a WAV/);
});

test("estimateMs uses real clip lengths when it has them", () => {
  const v = validateVideo({ ...base(), settings: { voice: { provider: "elevenlabs" } }, intro: "Meet Demo" });
  const guessed = estimateMs(v);
  const measured = estimateMs(v, { intro: { ms: 10000 }, step1: { ms: 1000 } });
  assert.ok(measured > guessed);
  assert.equal(estimateMs(validateVideo(base())), 3500 + 1500 + 1500 + 800 + 4000);
});

test("srt output, shifted past the intro", () => {
  assert.equal(srtTime(3723004), "01:02:03,004");
  assert.equal(srtTime(-5), "00:00:00,000");
  assert.equal(
    toSrt([{ text: " Hello", startMs: 0, endMs: 1500 }, { text: "World", startMs: 1500, endMs: 3000 }], 1000),
    "1\n00:00:01,000 --> 00:00:02,500\nHello\n\n2\n00:00:02,500 --> 00:00:04,000\nWorld\n",
  );
});

test("applyCuts removes loading time and remaps everything after it", () => {
  const t = applyCuts({
    durationMs: 10000,
    steps: [{ startMs: 0, endMs: 4000 }, { startMs: 4000, endMs: 10000 }],
    zooms: [{ startMs: 7000, endMs: 9000, scale: 1.3 }],
    cuts: [{ startMs: 4200, endMs: 6200 }],
    moves: [{ startMs: 6500, endMs: 7000, x0: 0 }],
    clicks: [{ ms: 7100, x: 5 }],
  });
  assert.deepEqual(t.moves[0], { startMs: 4500, endMs: 5000, x0: 0 });
  assert.deepEqual(t.clicks[0], { ms: 5100, x: 5 });
  assert.equal(t.durationMs, 8000);
  assert.equal(t.cutMs, 2000);
  assert.deepEqual(t.segments, [{ srcMs: 0, outMs: 0, lenMs: 4200 }, { srcMs: 6200, outMs: 4200, lenMs: 3800 }]);
  assert.deepEqual(t.steps[1], { startMs: 4000, endMs: 8000 });
  assert.deepEqual(t.zooms[0], { startMs: 5000, endMs: 7000, scale: 1.3 });
  // A time inside a cut lands on the join; no cuts leaves one segment.
  assert.equal(applyCuts({ durationMs: 10000, steps: [{ startMs: 5000, endMs: 9000 }], zooms: [], cuts: [{ startMs: 4200, endMs: 6200 }] }).steps[0].startMs, 4200);
  assert.deepEqual(applyCuts({ durationMs: 500, steps: [], zooms: [], cuts: [] }).segments, [{ srcMs: 0, outMs: 0, lenMs: 500 }]);
});

test("highlights: which steps get one, and the spotlight box", () => {
  assert.equal(wantsHighlight({ action: "hover", target: ".a" }), true);
  assert.equal(wantsHighlight({ action: "scrollTo", target: "#fares" }), true);
  assert.equal(wantsHighlight({ action: "click", target: ".a" }), false);
  assert.equal(wantsHighlight({ action: "click", target: ".a", highlight: true }), true);
  assert.equal(wantsHighlight({ action: "hover", target: ".a", highlight: false }), false);
  const size = { w: 1920, h: 1080 };
  assert.deepEqual(highlightFor({ x: 100, y: 100, w: 200, h: 50 }, size), { x: 88, y: 88, w: 224, h: 74, dim: true });
  // A section taller than the screen is clipped to it and not dimmed.
  assert.deepEqual(highlightFor({ x: 0, y: -40, w: 1920, h: 2000 }, size), { x: 0, y: 0, w: 1920, h: 1080, dim: false });
  assert.equal(highlightFor({ x: 2000, y: 10, w: 50, h: 50 }, size), null); // off screen
});

test("every asset preset loads with the fields the renderer needs", () => {
  for (const name of styleNames("captions")) {
    const c = loadStyle("captions", name);
    assert.ok(c.fontSize > 0 && [500, 600, 800].includes(c.fontWeight), `caption ${name}: fontSize / fontWeight`);
    assert.ok(["fade", "pop", "rise", "words"].includes(c.animation), `caption ${name}: animation`);
    assert.ok(typeof c.color === "string" && "background" in c, `caption ${name}: color / background`);
  }
  for (const name of styleNames("backgrounds")) {
    const b = loadStyle("backgrounds", name);
    assert.ok(Number.isInteger(b.glows) && b.glows >= 0 && b.glows <= 3, `bg ${name}: glows`);
    assert.ok(["dots", "grid", "none"].includes(b.pattern), `bg ${name}: pattern`);
    assert.ok(b.color === undefined || /^#[0-9a-f]{6}$/i.test(b.color), `bg ${name}: color`);
  }
  assert.ok(styleNames("captions").includes("classic") && styleNames("backgrounds").includes("aurora"), "defaults exist");
});
