import assert from "node:assert/strict";
import { test } from "node:test";
import { toEntries } from "./elevenlabs.js";
import { readRegistry } from "./registry.js";

test("the voice catalog loads, with unique ids and genders the filter understands", () => {
  const { sarvam, piper } = readRegistry().voices;
  assert.ok(sarvam.length > 200 && piper.length > 30);
  for (const list of [sarvam, piper]) {
    assert.equal(new Set(list.map((v) => v.id)).size, list.length);
    for (const v of list) assert.ok(v.gender === null || v.gender === "male" || v.gender === "female", v.id);
  }
  assert.equal(sarvam.find((v) => v.id === "shubh")?.model, "bulbul:v3");
  assert.deepEqual([sarvam.find((v) => v.id === "priya")?.gender, sarvam.find((v) => v.id === "priya")?.genderFrom], ["female", "name"]);
  assert.equal(sarvam.find((v) => v.id === "ishita")?.genderFrom, undefined); // stated in Sarvam's docs
  const persona = sarvam.find((v) => v.id === "shubh_enhi_ads");
  assert.deepEqual([persona?.model, persona?.languages], ["bulbul:v4-flash", ["en-IN", "hi-IN"]]);
  assert.ok(piper.some((v) => v.id === "en_US-lessac-medium")); // the default Piper voice
});

test("ElevenLabs voices keep their labels and leave a missing gender unset", () => {
  const [george, mine] = toEntries([
    { voice_id: "a1", name: "George", category: "premade", labels: { gender: "male", age: "middle_aged", accent: "british", descriptive: "warm", use_case: "narrative_story" } },
    { voice_id: "b2", name: "My clone", category: "cloned" },
  ]);
  assert.deepEqual(george, { id: "a1", name: "George", gender: "male", style: "middle aged · british · warm · narrative story", languages: null, model: null, group: "ElevenLabs voices" });
  assert.deepEqual([mine.gender, mine.style, mine.group], [null, null, "Your voices"]);
});
