// The style catalog (registry/ folder) as the dashboard and agents see it.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DEFAULT_SETTINGS, loadStyle, styleNames } from "../engine/plan.js";
import { REGISTRY_DIR } from "../paths.js";

export type StyleEntry = { readonly id: string; readonly label: string; readonly description: string; readonly style: Record<string, unknown> };
export type TrackEntry = { readonly id: string; readonly label: string; readonly credit: string | null; readonly license: string | null };
/** One voice the dashboard offers. gender is null when unknown, genderFrom "name" when guessed from the name; languages null means every language. */
export type VoiceEntry = {
  readonly id: string;
  readonly name: string;
  readonly gender: string | null;
  readonly genderFrom?: "name";
  readonly style: string | null;
  readonly languages: string[] | null;
  readonly model: string | null;
  readonly group: string;
};
export type Registry = {
  readonly captions: StyleEntry[];
  readonly backgrounds: StyleEntry[];
  readonly music: TrackEntry[];
  readonly voices: { readonly sarvam: VoiceEntry[]; readonly piper: VoiceEntry[] };
};

const AUDIO = /\.(mp3|wav|m4a|ogg)$/i;

function styles(kind: "captions" | "backgrounds"): StyleEntry[] {
  const fallback = kind === "captions" ? DEFAULT_SETTINGS.captionStyle : DEFAULT_SETTINGS.background;
  const ids = styleNames(kind).sort((a, b) => Number(b === fallback) - Number(a === fallback)); // the default first
  return ids.map((id) => {
    const style = loadStyle(kind, id) as Record<string, unknown>;
    return { id, label: String(style.label ?? id), description: String(style.description ?? ""), style };
  });
}

function tracks(dir: string): TrackEntry[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => AUDIO.test(f))
    .map((id) => {
      const meta = path.join(dir, id.replace(AUDIO, ".json"));
      const info = existsSync(meta) ? (JSON.parse(readFileSync(meta, "utf8")) as Record<string, unknown>) : {};
      return { id, label: String(info.label ?? id.replace(AUDIO, "")), credit: (info.credit as string) ?? null, license: (info.license as string) ?? null };
    });
}

export function readRegistry(): Registry {
  const { sarvam, piper } = JSON.parse(readFileSync(path.join(REGISTRY_DIR, "voices.json"), "utf8")) as Registry["voices"];
  return { captions: styles("captions"), backgrounds: styles("backgrounds"), music: tracks(path.join(REGISTRY_DIR, "music")), voices: { sarvam, piper } };
}
