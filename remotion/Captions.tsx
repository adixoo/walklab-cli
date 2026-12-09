// Captions as the video draws them: one at a time from the steps' subtitles, in the caption preset's look.
// Shared by the render (Walkthrough) and the dashboard's live preview (Preview).
import { useEffect, useRef, useState } from "react";
import { AbsoluteFill, cancelRender, continueRender, delayRender, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CaptionStyle, clamp, fontFamily, palette, toFrames } from "./theme";
import { srcOf } from "./TitleCard";

/** The caption font's files, from render.ts (Google Fonts, at the nearest weight the family has). */
export type CaptionFont = { readonly family: string; readonly weight: number; readonly faces: { readonly url: string; readonly unicodeRange: string }[] };

export type TimelineStep = {
  readonly startMs: number;
  readonly endMs: number;
  readonly subtitle: string | null;
  readonly position: "top" | "bottom" | null;
  readonly voice: string | null;
};

const FADE_MS = 200;

const ENTER_MS = 350;
const WORD_MS = 220;

type SubtitlesProps = {
  readonly steps: TimelineStep[];
  readonly defaultPosition: "top" | "bottom";
  readonly from: number;
  readonly look: CaptionStyle;
  readonly brand?: string;
  readonly font: CaptionFont | null;
  readonly size: number;
};

/**
 * Loads one family's weights under one CSS family, named for its use, and returns it, falling back to the theme font.
 * The render waits for the first load.
 */
export function useFonts(use: string, fonts: readonly CaptionFont[]): string {
  const font = fonts[0];
  const family = font ? `walklab ${use} ${font.family} ${fonts.map((f) => f.weight).join(" ")}` : null;
  const [handle] = useState(() => (font ? delayRender(`Loading the ${use} font ${font.family}`) : null));
  const waiting = useRef(handle !== null);
  useEffect(() => {
    if (!font || !family) return;
    const faces = fonts.flatMap((w) => w.faces.map((f) => new FontFace(family, `url(${srcOf(f.url)})`, { weight: String(w.weight), ...(f.unicodeRange ? { unicodeRange: f.unicodeRange } : {}) })));
    faces.forEach((f) => (document.fonts as unknown as Set<FontFace>).add(f)); // FontFaceSet.add is missing from this DOM lib
    Promise.all(faces.map((f) => f.load()))
      .then(() => {
        if (waiting.current && handle !== null) continueRender(handle);
        waiting.current = false;
      })
      .catch((err: Error) => cancelRender(new Error(`The ${use} font ${font.family} did not load: ${err.message}`)));
  }, [family]); // eslint-disable-line react-hooks/exhaustive-deps -- faces follow the family
  return family ? `"${family}", ${fontFamily}` : fontFamily;
}

/** One caption at a time from the steps' subtitles, drawn and animated as the caption preset says, scaled by size. */
export const Subtitles: React.FC<SubtitlesProps> = ({ steps, defaultPosition, from, look, brand, font, size }) => {
  const family = useFonts("caption", font ? [font] : []);
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const ms = ((frame - from) / fps) * 1000;
  const active = steps.find((c) => c.subtitle && ms >= c.startMs && ms < c.endMs);
  if (!active?.subtitle) return null;
  const { startMs, endMs } = active;
  const fade = Math.min(FADE_MS, (endMs - startMs) / 3);
  const position = active.position ?? defaultPosition;
  const base = Math.min(width, height) / 1080;
  const u = base * size; // caption text, padding, radius and stroke follow the size
  const p = palette(brand);
  const colour = (c: string | null) => (c === "brand" ? p.brand : c === "brandText" ? p.text : c ?? undefined);
  const since = frame - from - toFrames(startMs, fps);
  const opacity = interpolate(ms, [startMs, startMs + fade, endMs - fade, endMs], [0, 1, 1, 0], clamp);
  const rise = interpolate(ms, [startMs, startMs + ENTER_MS], [1, 0], { ...clamp, easing: Easing.bezier(0.22, 1, 0.36, 1) });
  const pop = spring({ frame: since, fps, config: { damping: 12, stiffness: 180, mass: 0.6 } });
  const text = look.uppercase ? active.subtitle.toUpperCase() : active.subtitle;
  const words = text.trim().split(/\s+/);
  // Words share the first 70% of the caption, so the last one lands well before it fades.
  const wordGap = Math.min(WORD_MS, ((endMs - startMs) * 0.7) / words.length);

  return (
    <AbsoluteFill style={{ justifyContent: position === "top" ? "flex-start" : "flex-end", alignItems: "center", padding: `${70 * base}px ${60 * base}px` }}>
      <div
        style={{
          maxWidth: width * 0.8,
          padding: look.background ? `${(look.paddingY ?? 16) * u}px ${(look.paddingX ?? 36) * u}px` : 0,
          borderRadius: (look.radius ?? 0) * u,
          backgroundColor: colour(look.background),
          backdropFilter: look.blur ? `blur(${look.blur * u}px)` : undefined,
          color: colour(look.color),
          fontFamily: family,
          fontSize: look.fontSize * (height > width ? 0.96 : 1) * u,
          fontWeight: look.fontWeight,
          letterSpacing: look.letterSpacing ? `${look.letterSpacing}em` : undefined,
          WebkitTextStroke: look.stroke ? `${look.stroke * u}px ${look.strokeColor ?? "#000"}` : undefined,
          paintOrder: "stroke fill", // keeps the outline outside the letters
          textShadow: look.shadow,
          lineHeight: 1.3,
          textAlign: "center",
          opacity,
          translate: look.animation === "rise" ? `0 ${rise * 28 * u}px` : undefined,
          scale: look.animation === "pop" ? String(0.7 + 0.3 * pop) : undefined,
        }}
      >
        {look.animation === "words"
          ? words.map((w, i) => {
              const t = spring({ frame: since - toFrames(i * wordGap, fps), fps, config: { damping: 12, stiffness: 200, mass: 0.5 } });
              return (
                <span key={i} style={{ display: "inline-block", opacity: Math.min(1, t * 1.5), scale: String(0.6 + 0.4 * t), marginRight: i < words.length - 1 ? "0.28em" : 0 }}>
                  {w}
                </span>
              );
            })
          : text}
      </div>
    </AbsoluteFill>
  );
};
