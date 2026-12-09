// The voices in the user's ElevenLabs account, shaped like the registry's voice list so the dashboard shows them the same way.
import type { VoiceEntry } from "./registry.js";

type RawVoice = { voice_id: string; name: string; category?: string; description?: string | null; labels?: Record<string, string | undefined> };

const CACHE_MS = 10 * 60_000;
const cache = new Map<string, { at: number; voices: VoiceEntry[] }>();

const tidy = (s: string | undefined) => s?.replace(/[_-]+/g, " ").trim() || null;

/** ElevenLabs' labels (gender, age, accent, descriptive, use_case) as entries; a voice without a gender label stays null. */
export function toEntries(voices: RawVoice[]): VoiceEntry[] {
  return voices.map((v) => {
    const l = v.labels ?? {};
    const style = [l.age, l.accent, l.descriptive ?? l.description, l.use_case].map(tidy).filter(Boolean).join(" · ");
    return {
      id: v.voice_id,
      name: v.name,
      gender: tidy(l.gender)?.toLowerCase() ?? null,
      style: style || null,
      languages: null,
      model: null,
      group: v.category === "premade" ? "ElevenLabs voices" : "Your voices",
    };
  });
}

/** Lists the account's voices, cached for a few minutes so opening the settings page again costs nothing. */
export async function elevenLabsVoices(apiKey: string): Promise<VoiceEntry[]> {
  const hit = cache.get(apiKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.voices;
  // shortcut: only the first 100 voices; follow next_page_token if someone has more.
  const res = await fetch("https://api.elevenlabs.io/v2/voices?page_size=100", { headers: { "xi-api-key": apiKey } }).catch(() => {
    throw new Error("Could not reach ElevenLabs. Check the internet connection.");
  });
  if (res.status === 401) throw new Error("ElevenLabs did not accept this key. Check it in Settings.");
  if (!res.ok) throw new Error(`ElevenLabs could not list voices (error ${res.status}). Try again later.`);
  const voices = toEntries(((await res.json()) as { voices?: RawVoice[] }).voices ?? []);
  cache.set(apiKey, { at: Date.now(), voices });
  return voices;
}
