// Makes one voice clip per spoken line (intro, each step's subtitle, outro) and measures it.
// Writes <videoDir>/build/voice/*.wav and build/voice.json. Clips are cached by text + voice, so re-runs only pay for changed lines.
// Exit code 2 when the predicted video is longer than settings.maxSeconds.
// Usage: node tts.js <videoDir>
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { clock, estimateMs, pcmToWav, validateVideo, wavDurationMs, type VoiceMap, type VoiceSettings } from "./plan.js";

const PARALLEL = 3;
const SARVAM_MAX_CHARS = 2500;

const env = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set. Add it to your environment (never to video.json).`);
  return v;
};

async function ok(res: Response, provider: string): Promise<Response> {
  if (res.ok) return res;
  throw new Error(`${provider} returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

type Provider = (text: string, v: VoiceSettings) => Promise<Buffer>;

const PROVIDERS: Record<"elevenlabs" | "sarvam" | "piper", Provider> = {
  async elevenlabs(text, v) {
    const voiceId = v.voice || "JBFqnCBsd6RMkjVDRZzb"; // "George", a default ElevenLabs voice
    const res = await ok(await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=pcm_22050`, {
      method: "POST",
      headers: { "xi-api-key": env("ELEVENLABS_API_KEY"), "content-type": "application/json" },
      body: JSON.stringify({ text, model_id: v.model || "eleven_multilingual_v2" }), // the multilingual model detects the language itself
    }), "ElevenLabs");
    return pcmToWav(Buffer.from(await res.arrayBuffer()), 22050);
  },

  async sarvam(text, v) {
    if (text.length > SARVAM_MAX_CHARS) throw new Error(`Sarvam lines must be under ${SARVAM_MAX_CHARS} characters`);
    const language = v.language || "en-IN";
    const res = await ok(await fetch("https://api.sarvam.ai/text-to-speech", {
      method: "POST",
      headers: { "api-subscription-key": env("SARVAM_API_KEY"), "content-type": "application/json" },
      // shortcut: both language field names are sent because Sarvam's docs and older clients disagree; drop one once verified with a real key.
      body: JSON.stringify({ text, language_code: language, target_language_code: language, speaker: v.voice || "shubh", ...(v.model ? { model: v.model } : {}) }),
    }), "Sarvam");
    const data = (await res.json()) as { audios?: string[] };
    if (!data.audios?.[0]) throw new Error("Sarvam returned no audio");
    return Buffer.from(data.audios[0], "base64");
  },

  piper(text, v) {
    // shortcut: PIPER_CMD is split on spaces, so its path cannot contain spaces; use a PATH entry if it does.
    const [cmd, ...pre] = (process.env.PIPER_CMD || "piper").split(" ");
    const out = path.join(process.env.TTS_TMP ?? "", `piper-${process.pid}-${Math.random().toString(36).slice(2)}.wav`);
    return new Promise<Buffer>((resolve, reject) => {
      const child = spawn(cmd, [...pre, "-m", v.voice ?? "", "-f", out], { stdio: ["pipe", "ignore", "pipe"] });
      let err = "";
      child.stderr.on("data", (d) => (err += d));
      child.on("error", () => reject(new Error(`Could not run "${cmd}". Install Piper (pip install piper-tts) or set PIPER_CMD.`)));
      child.on("close", async (code) => {
        if (code !== 0) return reject(new Error(`Piper failed: ${err.trim().split("\n").pop()}`));
        resolve(await readFile(out));
      });
      child.stdin.end(text);
    });
  },
};

export interface TtsResult { totalMs: number; limitMs: number | null; overLimit: boolean }

/** Makes the clips and voice.json. The CLI exits with code 2 when overLimit is true. */
export async function tts(videoDir: string): Promise<TtsResult> {
  if (!videoDir) throw new Error("Usage: node tts.js <videoDir>");
  const dir = path.resolve(videoDir);
  const video = validateVideo(JSON.parse(await readFile(path.join(dir, "video.json"), "utf8")));
  const v = video.settings.voice;
  const voiceDir = path.join(dir, "build", "voice");
  await mkdir(voiceDir, { recursive: true });
  process.env.TTS_TMP = voiceDir;

  const lines = ([["intro", video.intro], ...video.steps.map((s, i) => [`step${i + 1}`, s.subtitle]), ["outro", video.outro]] as [string, string | undefined][]).filter(([, text]) => text?.trim());
  const result: VoiceMap = {};
  if (v.provider !== "none") {
    const make = PROVIDERS[v.provider];
    for (let i = 0; i < lines.length; i += PARALLEL) {
      await Promise.all(lines.slice(i, i + PARALLEL).map(async ([key, text = ""]) => {
        const hash = createHash("sha1").update(JSON.stringify([v, text])).digest("hex").slice(0, 10);
        const file = path.join(voiceDir, `${key}-${hash}.wav`);
        const cached = existsSync(file);
        if (!cached) await writeFile(file, await make(text.trim(), v));
        const ms = wavDurationMs(await readFile(file));
        result[key] = { src: `voice/${path.basename(file)}`, ms };
        console.log(`${cached ? "=" : "✓"} ${key.padEnd(7)} ${(ms / 1000).toFixed(1)}s  ${text.trim().slice(0, 70)}`);
      }));
    }
  }
  await writeFile(path.join(dir, "build", "voice.json"), JSON.stringify(result, null, 2));

  const total = estimateMs(video, result);
  const limit = video.settings.maxSeconds;
  console.log(`\nPredicted length: ${clock(total)}${limit ? ` (limit ${clock(limit * 1000)})` : ""}`);
  const overLimit = !!limit && total > limit * 1000;
  if (limit && overLimit) console.log(`Over the limit by ${((total - limit * 1000) / 1000).toFixed(1)} s: shorten or drop lines, then run again.`);
  return { totalMs: total, limitMs: limit ? limit * 1000 : null, overLimit };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  tts(process.argv[2]).then(
    (r) => { if (r.overLimit) process.exitCode = 2; },
    (err: Error) => {
      console.error(`\n✗ ${err.message}`);
      process.exitCode = 1;
    },
  );
}
