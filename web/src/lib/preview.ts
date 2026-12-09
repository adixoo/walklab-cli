// CSS previews of caption and background presets, so people choose by sight without a render.
import type { CSSProperties } from "react";
// shortcut: mix/isLight/palette mirror remotion/theme.ts by hand; share one module if they ever drift.

const toRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb: number[]) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

export const mix = (a: string, b: string, t: number): string => {
  const [x, y] = [toRgb(a), toRgb(b)];
  return toHex(x.map((c, i) => c + (y[i] - c) * t));
};

export const isLight = (hex: string): boolean => {
  const [r, g, b] = toRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45;
};

export function palette(brand: string) {
  const light = isLight(brand);
  return {
    brand,
    bgFrom: mix(brand, "#ffffff", light ? 0.1 : 0.08),
    bgTo: mix(brand, "#000000", light ? 0.12 : 0.45),
    glow: mix(brand, "#ffffff", 0.45),
    text: light ? "#0f172a" : "#ffffff",
    line: light ? "rgba(15,23,42,0.14)" : "rgba(255,255,255,0.24)",
  };
}

type Style = Record<string, unknown>;
const num = (v: unknown, fallback: number) => (typeof v === "number" ? v : fallback);
const str = (v: unknown) => (typeof v === "string" ? v : undefined);

// Same glow placement as the renderer: x, y as a share of the frame, and each glow's share of the opacity.
const GLOWS = [
  [0.18, 0.2, 1],
  [0.85, 0.9, 0.71],
  [0.78, 0.12, 0.85],
] as const;

/** CSS background for a background preset in the app's colour. */
export function backdropCss(style: Style, brand: string): string {
  const p = palette(str(style.color) ?? brand);
  const glow = palette(brand).glow;
  const glowOpacity = num(style.glowOpacity, 0.35);
  const layers: string[] = [];
  const pattern = str(style.pattern);
  const patternAlpha = num(style.patternOpacity, 0.5);
  const line = p.line.replace(/[\d.]+\)$/, (a) => `${(parseFloat(a) * patternAlpha).toFixed(3)})`);
  if (pattern === "dots") layers.push(`radial-gradient(${line} 1px, transparent 1.2px) 0 0 / 12px 12px`);
  if (pattern === "grid") layers.push(`linear-gradient(${line} 1px, transparent 1px) 0 0 / 16px 16px`, `linear-gradient(90deg, ${line} 1px, transparent 1px) 0 0 / 16px 16px`);
  for (const [x, y, share] of GLOWS.slice(0, num(style.glows, 0))) {
    const alpha = Math.round(glowOpacity * share * 255).toString(16).padStart(2, "0");
    layers.push(`radial-gradient(circle at ${x * 100}% ${y * 100}%, ${glow}${alpha} 0%, transparent 55%)`);
  }
  layers.push(style.solid ? mix(p.bgFrom, p.bgTo, 0.5) : `linear-gradient(135deg, ${p.bgFrom}, ${p.bgTo})`);
  return layers.join(", ");
}

/** Inline styles for a sample caption drawn with a caption preset, scaled down for a tile. */
export function captionCss(style: Style, brand: string, scale = 0.32): CSSProperties {
  const p = palette(brand);
  const colour = (c: unknown) => (c === "brand" ? p.brand : c === "brandText" ? p.text : str(c));
  const bg = colour(style.background);
  const stroke = num(style.stroke, 0);
  return {
    fontSize: `${num(style.fontSize, 46) * scale}px`,
    fontWeight: String(num(style.fontWeight, 500)),
    color: colour(style.color) ?? "#fff",
    background: bg ?? "transparent",
    padding: bg ? `${num(style.paddingY, 16) * scale}px ${num(style.paddingX, 36) * scale}px` : "0",
    borderRadius: `${num(style.radius, 0) * scale}px`,
    textTransform: style.uppercase ? "uppercase" : "none",
    letterSpacing: style.letterSpacing ? `${num(style.letterSpacing, 0)}em` : "normal",
    textShadow: str(style.shadow)?.replace(/(\d+(?:\.\d+)?)px/g, (_, n: string) => `${(parseFloat(n) * scale).toFixed(1)}px`) ?? "none",
    WebkitTextStroke: stroke ? `${Math.max(1, stroke * scale)}px ${str(style.strokeColor) ?? "#000"}` : undefined,
    paintOrder: "stroke fill",
    backdropFilter: style.blur ? `blur(${num(style.blur, 0) * scale}px)` : undefined,
  };
}
