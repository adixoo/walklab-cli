import { Easing, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { fontFamily, isLight } from "./theme";

// Written by walkthrough/record.mjs: a section or part the narration is talking about, in screen pixels.
export type Lit = {
  readonly startMs: number;
  readonly endMs: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly dim: boolean;
  readonly callout: string | null;
};

const IN_MS = 350;
const OUT_MS = 300;
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

type Props = { readonly highlights: Lit[]; readonly color: string; readonly scale: number };

/** Dims the rest of the screen, rings the highlighted part in the brand colour and pins a short callout to it. */
export const Highlight: React.FC<Props> = ({ highlights, color, scale }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const ms = (frame / fps) * 1000;
  const lit = highlights.find((h) => ms >= h.startMs && ms < h.endMs);
  if (!lit) return null;

  const len = lit.endMs - lit.startMs;
  const inMs = Math.min(IN_MS, len * 0.4);
  const outMs = Math.min(OUT_MS, len * 0.4);
  const t = interpolate(ms, [lit.startMs, lit.startMs + inMs, lit.endMs - outMs, lit.endMs], [0, 1, 1, 0], { ...clamp, easing: Easing.bezier(0.22, 1, 0.36, 1) });
  // The ring closes in onto the part as it appears.
  const grow = (1 - t) * 14 * scale;
  const radius = 12 * scale;
  const below = lit.y < 70 * scale; // no room above: hang the callout under the part
  const font = 20 * scale;

  return (
    <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          left: lit.x - grow,
          top: lit.y - grow,
          width: lit.w + grow * 2,
          height: lit.h + grow * 2,
          borderRadius: radius,
          border: `${3 * scale}px solid ${color}`,
          opacity: t,
          // The huge spread is the dim layer; the screen clips it.
          boxShadow: `${lit.dim ? `0 0 0 9999px rgba(8,12,24,${0.42 * t}), ` : ""}0 0 0 ${2 * scale}px rgba(255,255,255,0.9), 0 0 ${24 * scale}px ${color}`,
        }}
      />
      {lit.callout ? (
        <div
          style={{
            position: "absolute",
            left: Math.max(8 * scale, lit.x),
            top: below ? lit.y + lit.h + 14 * scale : lit.y - 14 * scale,
            translate: `0 ${below ? 0 : "-100%"}`,
            opacity: t,
            scale: String(0.9 + 0.1 * t),
            transformOrigin: below ? "left top" : "left bottom",
            padding: `${font * 0.4}px ${font * 0.8}px`,
            borderRadius: font,
            background: color,
            color: isLight(color) ? "#0f172a" : "#ffffff",
            fontFamily,
            fontWeight: 600,
            fontSize: font,
            whiteSpace: "nowrap",
            boxShadow: `0 ${6 * scale}px ${20 * scale}px rgba(0,0,0,0.3)`,
          }}
        >
          {lit.callout}
        </div>
      ) : null}
    </div>
  );
};
