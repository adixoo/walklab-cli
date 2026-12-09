import { test } from "node:test";
import assert from "node:assert/strict";
import { cameraShots, highlightFor, wantsHighlight, applyCuts, estimateMs, renderEstimateMs, renderFps, moveFps, recordingSize, sourceAt, spliceTimeline, zoomsFor, holdFor, restFor, stepMs, typeDelay, pcmToWav, screenFor, srtTime, toSrt, loadStyle, styleNames, validatePlan, validateVideo, wavDurationMs, zoomFor } from "./plan.js";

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
  assert.throws(() => validatePlan({ url: "x", steps: [{ action: "goto", subtitle: "one two three four five six seven eight nine ten eleven twelve thirteen" }] }), /13 words; keep it to 12/);
  validatePlan({ url: "x", steps: [{ action: "goto", subtitle: "one two three four five six seven eight nine ten eleven twelve" }] });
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
  assert.equal(estimateMs(validateVideo(base())), 3500 + 1500 + 600 + 800 + 4000); // the goto's reading time overlaps its 1.5 s load
});

test("typing takes about the same time whatever the length", () => {
  assert.equal(typeDelay("gift"), 70); // short text at a calm pace
  assert.equal(typeDelay("x".repeat(62)), 25); // long text never crawls
  assert.equal(typeDelay(""), 70);
  assert.ok(stepMs({ action: "type", target: "#q", text: "x".repeat(62) }) < 5000);
});

test("restFor overlaps reading time with the action but keeps the result on screen", () => {
  const step = { subtitle: "one two three four five six seven eight" }; // 2800 ms to read
  assert.equal(restFor(step, 0, 1000), 1800);
  assert.equal(restFor(step, 0, 5000), 600);
  assert.equal(restFor(step, 4000, 1000), 3300); // the voice clip still fits
  assert.equal(restFor({ ...step, holdMs: 2500 }, 0, 5000), 2500); // explicit holds are a pause after the action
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

test("moveFps measures frames that arrived during pointer moves", () => {
  const every = (ms: number, until: number) => Array.from({ length: Math.floor(until / ms) }, (_, i) => i * ms);
  assert.deepEqual(moveFps(every(20, 2000), [{ startMs: 0, endMs: 1000 }, { startMs: 1000, endMs: 2000 }]), { avg: 50, min: 50 });
  const dropped = [...every(20, 1000), ...every(40, 1000).map((t) => t + 1000)]; // second move at half rate
  assert.deepEqual(moveFps(dropped, [{ startMs: 0, endMs: 1000 }, { startMs: 1000, endMs: 2000 }]), { avg: 37.5, min: 25 });
  assert.equal(moveFps(every(10, 1000), []), null);
  assert.equal(moveFps(every(10, 1000), [{ startMs: 0, endMs: 100 }]), null); // too short to measure
});

test("recordingSize keeps only the pixels the deepest zoom needs", () => {
  const captured = { width: 3360, height: 1768 };
  const screen = { w: 1680, h: 884 };
  assert.deepEqual(recordingSize(screen, captured, []), { width: 1680, height: 884 }); // no zoom: screen size
  assert.deepEqual(recordingSize(screen, captured, [{ scale: 1.1 }, { scale: 1.3 }]), { width: 2184, height: 1150 });
  assert.deepEqual(recordingSize(screen, captured, [{ scale: 3 }]), captured); // never more than was captured
  assert.deepEqual(recordingSize({ w: 1080, h: 1920 }, { width: 1080, height: 1920 }, [{ scale: 1.3 }]), { width: 1080, height: 1920 }); // 9:16 is captured at screen size
});

test("spliceTimeline keeps the steps before the re-recorded one and joins the new part after it", () => {
  const step = (startMs: number, endMs: number) => ({ startMs, endMs, subtitle: null, position: null, voice: null });
  const old = {
    durationMs: 9000, cutMs: 500, segments: [{ srcMs: 0, outMs: 0, lenMs: 5000 }, { srcMs: 5500, outMs: 5000, lenMs: 4000 }],
    steps: [step(0, 3000), step(3000, 6000), step(6000, 9000)], zooms: [],
    aims: [{ step: 0, startMs: 1000, endMs: 3000, box: { x: 0, y: 0, w: 10, h: 10 } }, { step: 1, startMs: 3500, endMs: 6000, box: { x: 0, y: 0, w: 10, h: 10 } }],
    sharpZoom: 1.7, moves: [{ startMs: 2500, endMs: 3500, x0: 0, y0: 0, x1: 5, y1: 5, hand: false }], clicks: [{ ms: 2900, x: 1, y: 1 }, { ms: 4000, x: 2, y: 2 }], highlights: [],
  };
  const part = {
    durationMs: 4000, cutMs: 0, segments: [{ srcMs: 0, outMs: 0, lenMs: 4000 }], steps: [step(0, 2000), step(2000, 4000)], zooms: [],
    aims: [{ step: 1, startMs: 100, endMs: 2000, box: { x: 0, y: 0, w: 10, h: 10 } }], sharpZoom: 1.3, moves: [], clicks: [{ ms: 500, x: 3, y: 3 }], highlights: [],
  };
  const t = spliceTimeline(old, part, 1, "recording-x.mp4");
  assert.equal(t.durationMs, 7000);
  assert.deepEqual(t.segments, [{ srcMs: 0, outMs: 0, lenMs: 3000 }, { srcMs: 0, outMs: 3000, lenMs: 4000, file: "recording-x.mp4" }]);
  assert.deepEqual(t.steps.map((s) => [s.startMs, s.endMs]), [[0, 3000], [3000, 5000], [5000, 7000]]);
  assert.deepEqual(t.aims!.map((a) => [a.step, a.startMs, a.endMs]), [[0, 1000, 3000], [1, 3100, 5000]]);
  assert.deepEqual(t.moves.map((m) => [m.startMs, m.endMs]), [[2500, 3000]], "a move that ran past the join is cut at it");
  assert.deepEqual(t.clicks.map((c) => c.ms), [2900, 3500]);
  assert.equal(t.sharpZoom, 1.3, "only as sharp as its least sharp part");
  assert.deepEqual(sourceAt(t, 3500), { file: "recording-x.mp4", srcMs: 500 });
  assert.deepEqual(sourceAt(old, 6000), { file: "recording.mp4", srcMs: 6500 }, "after a loading cut");
  assert.equal(sourceAt(old, 9000), null);
});

test("zoomsFor applies the zoom level and skips steps that turned zoom off", () => {
  const screen = { w: 1680, h: 884 };
  const aims = [{ step: 0, startMs: 0, endMs: 1000, box: { x: 100, y: 100, w: 200, h: 60 } }, { step: 1, startMs: 1000, endMs: 2000, box: { x: 100, y: 100, w: 200, h: 60 } }];
  assert.deepEqual(zoomsFor(aims, [{}, {}], screen, "off"), []);
  assert.deepEqual(zoomsFor(aims, [{}, {}], screen, "subtle").map((z) => z.scale), [1.3, 1.3]);
  assert.deepEqual(zoomsFor(aims, [{}, { zoom: false }], screen, "strong").map((z) => [z.startMs, z.scale]), [[0, 1.7]]);
});

test("cameraShots pans between close zooms and pulls out between far ones", () => {
  const size = { w: 1000, h: 500 };
  const z = (startMs: number, endMs: number, ox: number) => ({ startMs, endMs, scale: 2, ox, oy: 250 });
  assert.deepEqual(cameraShots([], size), []);
  // Two zooms 500 ms apart: in, hold, pan straight to the second, hold, out. No wide shot between them.
  const close = cameraShots([z(1000, 3000, 0), z(3500, 6000, 1000)], size);
  assert.deepEqual(close.map((s) => s.scale), [1, 2, 2, 1]);
  assert.deepEqual(close.map((s) => s.cx), [500, 250, 750, 500]); // the view stays inside the screen at both edges
  assert.deepEqual([close[1].endMs, close[2].startMs], [3000, 4150]);
  // Far apart: back to wide in between.
  assert.deepEqual(cameraShots([z(1000, 3000, 500), z(9000, 11000, 500)], size).map((s) => s.scale), [1, 2, 1, 1, 2, 1]);
  // Holds never run backwards, even for a very short zoom.
  for (const s of cameraShots([z(0, 100, 500), z(150, 200, 500)], size)) assert.ok(s.endMs >= s.startMs);
});

test("estimateMs uses the recording where it is still good and learns the app's pace", () => {
  const video = validateVideo({ ...base(), steps: [{ action: "goto", subtitle: "One" }, { action: "click", target: "#a", subtitle: "Two" }, { action: "click", target: "#b", subtitle: "Three" }] });
  const guess = estimateMs(video);
  const step = (i: number, ms: number) => ({ index: i, startMs: i * ms, endMs: (i + 1) * ms });
  const recorded = (ms: number): any => ({ durationMs: 3 * ms + 500, steps: [0, 1, 2].map((i) => step(i, ms)) });
  // Fully recorded: the recording's own length plus the cards.
  assert.equal(estimateMs(video, null, recorded(2000), 3) - estimateMs(video, null, recorded(1000), 3), 3000);
  // Nothing kept: the plain guess.
  assert.equal(estimateMs(video, null, recorded(2000), 0), guess);
  // A slow app: the kept step took twice its guess, so the rest are guessed twice as long (capped at 2x).
  const slow = estimateMs(video, null, recorded(99999), 1);
  assert.ok(slow > guess);
});

test("renderFps and renderEstimateMs", () => {
  assert.equal(renderFps({ fps: 60, quality: "draft" }), 30);
  assert.equal(renderFps({ fps: 60, quality: "high" }), 60);
  assert.equal(renderEstimateMs(20_000, 30, 20), 30_000); // 600 frames at 20 a second
  assert.throws(() => validateVideo({ ...base(), settings: { quality: "ultra" } }), /quality/);
});
