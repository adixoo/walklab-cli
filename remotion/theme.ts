import { loadFont } from "@remotion/google-fonts/Archivo";
import frames from "./frames.json";

export const { fontFamily } = loadFont("normal", {
  weights: ["500", "600", "800"],
  subsets: ["latin"],
});

export const FPS = 30;

export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const toFrames = (ms: number, fps: number) => Math.round((ms / 1000) * fps);
export const DEFAULT_BRAND = "#0b5d7a";

export type Aspect = keyof typeof frames;
export const layoutFor = (aspect: Aspect) => frames[aspect];

export function screenRect(aspect: Aspect, frame: string) {
  const screens = frames[aspect].screens as Record<string, number[]>;
  const [x, y, w, h] = screens[frame] ?? screens.plain;
  return { x, y, w, h };
}

const toRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb: number[]) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

/** Blends hex colour a toward b by t (0-1). */
export const mix = (a: string, b: string, t: number) => {
  const [x, y] = [toRgb(a), toRgb(b)];
  return toHex(x.map((c, i) => c + (y[i] - c) * t));
};

/** True when dark text reads better than white on this colour. */
export const isLight = (hex: string) => {
  const [r, g, b] = toRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45;
};

/** A caption preset from assets/caption/*.json. Sizes are px on a 1080 px canvas. "brand" / "brandText" colours follow the app colour. */
export type CaptionStyle = {
  readonly fontSize: number;
  readonly fontWeight: 500 | 600 | 800; // the weights loaded above
  readonly color: string;
  readonly background: string | null;
  readonly radius?: number;
  readonly paddingX?: number;
  readonly paddingY?: number;
  readonly uppercase?: boolean;
  readonly letterSpacing?: number; // em
  readonly stroke?: number;
  readonly strokeColor?: string;
  readonly shadow?: string; // CSS text-shadow
  readonly blur?: number; // frosted background
  readonly animation: "fade" | "pop" | "rise" | "words";
};

/** A background preset from assets/bg/*.json. color replaces the app colour as the base; glows keep the app colour. */
export type BgStyle = {
  readonly color?: string;
  readonly solid?: boolean;
  readonly glows: number; // 0-3
  readonly glowOpacity?: number;
  readonly pattern: "dots" | "grid" | "none";
  readonly patternOpacity?: number;
};

/** Brand palette derived from one colour: background gradient stops, text and soft accents. */
export function palette(brand = DEFAULT_BRAND) {
  const light = isLight(brand);
  return {
    brand,
    bgFrom: mix(brand, "#ffffff", light ? 0.1 : 0.08),
    bgTo: mix(brand, "#000000", light ? 0.12 : 0.45),
    glow: mix(brand, "#ffffff", 0.45),
    text: light ? "#0f172a" : "#ffffff",
    soft: light ? "rgba(15,23,42,0.72)" : "rgba(255,255,255,0.78)",
    glass: light ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.14)",
    line: light ? "rgba(15,23,42,0.14)" : "rgba(255,255,255,0.24)",
  };
}
