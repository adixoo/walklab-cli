import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { getAvailableFonts } from "@remotion/google-fonts";
import { CAPTION_FONTS, googleFont, isFont, withKnownFont } from "./fonts.js";

test("only the caption fonts are fonts, and every one is a real Google family", () => {
  assert.equal(CAPTION_FONTS[0], "Inter");
  assert.ok(CAPTION_FONTS.every((f) => getAvailableFonts().some((g) => g.fontFamily === f)));
  assert.ok(isFont("Poppins") && !isFont("Lobster") && !isFont("Not A Font"));
});

test("withKnownFont drops a saved font that is no longer on the list and keeps everything else", () => {
  assert.deepEqual(withKnownFont({ font: "Archivo", zoom: "off" }), { zoom: "off" });
  assert.deepEqual(withKnownFont({ font: "Inter", zoom: "off" }), { font: "Inter", zoom: "off" });
});

test("withKnownFont moves a font saved under its old name captionFont to font", () => {
  assert.deepEqual(withKnownFont({ captionFont: "Lato", zoom: "off" }), { font: "Lato", zoom: "off" });
  assert.deepEqual(withKnownFont({ captionFont: "Lato", font: "Inter" }), { font: "Inter" });
  assert.deepEqual(withKnownFont({ captionFont: "Archivo" }), {});
});

test("googleFont downloads a family's files once, at the nearest weight, then reuses them", async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), "walklab-fonts-"));
  process.env.WALKLAB_HOME = home;
  const fetched: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => (fetched.push(url), new Response("font bytes")));
  t.after(() => {
    delete process.env.WALKLAB_HOME;
    rmSync(home, { recursive: true, force: true });
  });

  const lato = await googleFont("Lato", 800); // Lato has no 800
  assert.equal(lato.weight, 900);
  assert.ok(lato.faces.length > 0 && lato.faces.every((f) => f.file.startsWith(path.join(home, "fonts", "lato")) && existsSync(f.file)));
  assert.equal(readFileSync(lato.faces[0].file, "utf8"), "font bytes");
  assert.ok(lato.faces.some((f) => f.unicodeRange.includes("U+0000")));
  const first = fetched.length;
  assert.ok(first > 0 && fetched.every((u) => u.startsWith("https://fonts.gstatic.com/")));

  await googleFont("Lato", 800);
  assert.equal(fetched.length, first, "the second time comes from disk");
  await assert.rejects(googleFont("Lobster", 400), /not one of the caption fonts/); // a Google font, but not on the list
  await assert.rejects(googleFont("Not A Font", 400), /not one of the caption fonts/);
});

test("googleFont says what to do when it cannot download", async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), "walklab-fonts-"));
  process.env.WALKLAB_HOME = home;
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("offline");
  });
  t.after(() => {
    delete process.env.WALKLAB_HOME;
    rmSync(home, { recursive: true, force: true });
  });
  await assert.rejects(googleFont("Roboto", 400), /Could not download the font Roboto \(offline\)\. Connect to the internet once/);
});
