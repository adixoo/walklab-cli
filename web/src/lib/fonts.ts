// Fonts for the dashboard: the caption fonts, and loading a family to draw text in it.
import { api } from "./api";

type Loaded = { weight: number; faces: { url: string; unicodeRange: string }[] };

let list: Promise<string[]> | null = null;

/** The caption fonts, from the server, fetched once. */
export function captionFonts(): Promise<string[]> {
  list ??= api<string[]>("/api/fonts");
  list.catch(() => (list = null)); // try again next time
  return list;
}

const started = new Set<string>();

/** Adds faces under an alias once; text in the alias swaps in when they arrive, and keeps the fallback if they never do. */
function register(alias: string, load: () => Promise<Loaded>): void {
  if (started.has(alias)) return;
  started.add(alias);
  void load()
    .then((font) => {
      for (const f of font.faces) {
        const face = new FontFace(alias, `url(${f.url})`, { weight: String(font.weight), ...(f.unicodeRange ? { unicodeRange: f.unicodeRange } : {}) });
        (document.fonts as unknown as Set<FontFace>).add(face); // FontFaceSet.add is missing from this DOM lib
      }
    })
    .catch(() => started.delete(alias));
}

export type FontInfo = { family: string; weight: number; faces: { url: string; unicodeRange: string }[] };
const infos = new Map<string, Promise<FontInfo>>();

/** A caption font's files at the weight nearest the one asked for, as full addresses. */
export function fontInfo(family: string, weight: number): Promise<FontInfo> {
  const key = `${family}@${weight}`;
  if (!infos.has(key)) {
    const info = api<FontInfo>(`/api/fonts/${encodeURIComponent(family)}?weight=${weight}`).then((f) => ({ ...f, faces: f.faces.map((x) => ({ ...x, url: new URL(x.url, location.origin).href })) }));
    info.catch(() => infos.delete(key)); // try again next time
    infos.set(key, info);
  }
  return infos.get(key) as Promise<FontInfo>;
}

/**
 * The CSS font-family to draw in a chosen caption font: downloaded once by the server and loaded from it.
 */
export function webFont(family: string): string {
  register(`walklab ${family}`, () => fontInfo(family, 600));
  return `"walklab ${family}", "${family}", var(--font-sans)`;
}

/** The CSS font-family for a family's name in the picker, loaded straight from Google; nothing is saved. */
export function previewFont(family: string): string {
  register(`walklab preview ${family}`, async () => ({ weight: 400, faces: [{ url: (await api<{ url: string }>(`/api/fonts/${encodeURIComponent(family)}/preview`)).url, unicodeRange: "" }] }));
  return `"walklab preview ${family}", "${family}", var(--font-sans)`;
}
