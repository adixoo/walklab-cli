// Caption fonts: a short list of popular sans-serif Google Fonts. A font is downloaded once into the config folder and
// used from there, so later renders and previews work offline.
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getAvailableFonts } from "@remotion/google-fonts";
import { configDir } from "../core/keys.js";

/** A caption font on disk, ready to load. */
export type FontFace = { family: string; weight: number; faces: { file: string; unicodeRange: string }[] };

/** The caption fonts, in the order the picker shows them. The first is the default. */
export const CAPTION_FONTS = [
  "Inter", "Roboto", "Open Sans", "Montserrat", "Poppins", "Lato", "Nunito Sans", "Source Sans 3", "Work Sans", "DM Sans", "Manrope", "Plus Jakarta Sans",
] as const;
export const DEFAULT_CAPTION_FONT: string = CAPTION_FONTS[0];

export const isFont = (family: string): boolean => (CAPTION_FONTS as readonly string[]).includes(family);

/**
 * Settings with the font under its key `font` (saved as `captionFont` before) and without a font that is no longer
 * on the list (saved before the list was short), so the font inherited or the default is used instead.
 */
export function withKnownFont<T extends Record<string, unknown>>(settings: T): T {
  const { captionFont, font = captionFont, ...rest } = settings;
  return (typeof font === "string" && isFont(font) ? { ...rest, font } : rest) as T;
}

/** Where downloaded Google fonts are kept, one folder per family. */
export const fontCacheDir = (): string => path.join(configDir(), "fonts");
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** A Google family's web addresses at the weight it has nearest to the one asked for, normal style, one per subset. */
async function googleFiles(family: string, weight: number) {
  const entry = isFont(family) ? getAvailableFonts().find((f) => f.fontFamily === family) : undefined;
  if (!entry) throw new Error(`"${family}" is not one of the caption fonts: ${CAPTION_FONTS.join(", ")}`);
  const info = (await entry.load()).getInfo();
  const styles = info.fonts.normal ?? Object.values(info.fonts)[0];
  const nearest = Object.keys(styles).map(Number).sort((a, b) => Math.abs(a - weight) - Math.abs(b - weight) || b - a)[0];
  return { weight: nearest, files: Object.entries(styles[String(nearest)]).map(([subset, url]) => ({ subset, url, unicodeRange: info.unicodeRanges[subset] ?? "" })) };
}

async function download(url: string, file: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const part = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.part`; // two downloads of one font never share a file
  writeFileSync(part, Buffer.from(await res.arrayBuffer()));
  renameSync(part, file);
}

/** A Google family's files on disk, downloaded the first time. */
export async function googleFont(family: string, weight: number): Promise<FontFace> {
  const { weight: nearest, files } = await googleFiles(family, weight);
  const dir = path.join(fontCacheDir(), slug(family));
  mkdirSync(dir, { recursive: true });
  const faces = files.map((f) => ({ file: path.join(dir, `${nearest}-${slug(f.subset) || "all"}.woff2`), url: f.url, unicodeRange: f.unicodeRange }));
  try {
    await Promise.all(faces.filter((f) => !existsSync(f.file)).map((f) => download(f.url, f.file)));
  } catch (err) {
    throw new Error(`Could not download the font ${family} (${(err as Error).message}). Connect to the internet once; the font is then saved for offline use.`);
  }
  return { family, weight: nearest, faces: faces.map(({ file, unicodeRange }) => ({ file, unicodeRange })) };
}

/** The latin file of a Google family at regular weight, from Google, to draw its name in the picker. Nothing is saved. */
export async function previewUrl(family: string): Promise<string> {
  const { files } = await googleFiles(family, 400);
  return (files.find((f) => f.subset === "latin") ?? files[0]).url;
}
