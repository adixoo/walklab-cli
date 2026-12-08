import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { mix } from "./theme";

export type Move = { readonly startMs: number; readonly endMs: number; readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number; readonly hand: boolean };
export type Click = { readonly ms: number; readonly x: number; readonly y: number };

type Props = {
  readonly moves: Move[];
  readonly clicks: Click[];
  readonly start: { readonly x: number; readonly y: number };
  readonly size: number; // pointer height in screen pixels
  readonly color: string; // pointer and ripple colour
};

const RIPPLE_MS = 650;
const PRESS_MS = 220;
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2); // same curve as the recorder's mouse
const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** Where the pointer is at ms, and whether it shows the hand. Matches the real mouse path the recorder logged. */
export function pointerAt(ms: number, moves: Move[], start: { x: number; y: number }) {
  let last: Move | undefined;
  for (const m of moves) if (m.startMs <= ms) last = m;
  if (!last) return { x: start.x, y: start.y, hand: false };
  if (ms >= last.endMs) return { x: last.x1, y: last.y1, hand: last.hand };
  const t = easeInOut((ms - last.startMs) / Math.max(1, last.endMs - last.startMs));
  return { x: last.x0 + (last.x1 - last.x0) * t, y: last.y0 + (last.y1 - last.y0) * t, hand: false };
}

type Glyph = { readonly size: number; readonly color: string };

/** Top-left-to-bottom-right gradient of the pointer colour, so the fill reads as lit rather than flat. */
const Shade: React.FC<{ readonly id: string; readonly color: string }> = ({ id, color }) => (
  <defs>
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor={mix(color, "#ffffff", 0.22)} />
      <stop offset="1" stopColor={mix(color, "#000000", 0.12)} />
    </linearGradient>
  </defs>
);

// Rounded arrow, coloured fill in a white outline; hot spot at the tip (5,4) in a 32-unit box.
const ARROW = "M5 4 26 13 16.9 16.9 13 26z";

const Arrow: React.FC<Glyph> = ({ size, color }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" style={{ position: "absolute", left: (-5 / 32) * size, top: (-4 / 32) * size, overflow: "visible" }}>
    <Shade id="pointer-arrow" color={color} />
    <path d={ARROW} fill="url(#pointer-arrow)" stroke="#fff" strokeWidth="2.6" strokeLinejoin="round" paintOrder="stroke" />
  </svg>
);

// Pointing hand in the same style, built from rounded pieces: drawn once thick in white (the outline of their union),
// then once in colour on top. Hot spot at the fingertip (13.25,2.5).
const HAND_PARTS = [
  { x: 10.5, y: 2.5, w: 5.5, h: 16 }, // index finger
  { x: 15.6, y: 10.6, w: 4.6, h: 8 }, // folded fingers
  { x: 19.9, y: 12.2, w: 4.6, h: 8 },
  { x: 10.5, y: 13, w: 14, h: 15.5, r: 5 }, // palm
  { x: 4.6, y: 15, w: 9.5, h: 4.8, turn: 42 }, // thumb
];

const Hand: React.FC<Glyph> = ({ size, color }) => {
  const parts = (paint: React.SVGProps<SVGRectElement>) =>
    HAND_PARTS.map((p, i) => (
      <rect
        key={i}
        x={p.x}
        y={p.y}
        width={p.w}
        height={p.h}
        rx={p.r ?? Math.min(p.w, p.h) / 2}
        transform={p.turn ? `rotate(${p.turn} ${p.x + p.w / 2} ${p.y + p.h / 2})` : undefined}
        {...paint}
      />
    ));
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" style={{ position: "absolute", left: (-13.25 / 32) * size, top: (-2.5 / 32) * size, overflow: "visible" }}>
      <Shade id="pointer-hand" color={color} />
      {parts({ fill: "#fff", stroke: "#fff", strokeWidth: 2.6, strokeLinejoin: "round" })}
      {parts({ fill: "url(#pointer-hand)" })}
      <path d="M15.8 13.6v3.4M20.1 15v3" stroke={mix(color, "#000000", 0.35)} strokeWidth="1.1" strokeLinecap="round" opacity="0.55" />
    </svg>
  );
};

/** The drawn mouse pointer with a press squash and ripple rings on every click. */
export const Pointer: React.FC<Props> = ({ moves, clicks, start, size, color }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const ms = (frame / fps) * 1000;
  const { x, y, hand } = pointerAt(ms, moves, start);
  const press = clicks.find((c) => ms >= c.ms - 40 && ms < c.ms + PRESS_MS);
  const squash = press ? interpolate(ms, [press.ms - 40, press.ms + 40, press.ms + PRESS_MS], [1, 0.82, 1], clamp) : 1;

  return (
    <>
      {clicks
        .filter((c) => ms >= c.ms && ms < c.ms + RIPPLE_MS)
        .map((c) => {
          const t = (ms - c.ms) / RIPPLE_MS;
          const ring = (delay: number, max: number) => {
            const p = easeOut(Math.min(1, Math.max(0, (t - delay) / (1 - delay))));
            return (
              <div
                style={{
                  position: "absolute",
                  left: c.x,
                  top: c.y,
                  width: max * 2,
                  height: max * 2,
                  margin: -max,
                  borderRadius: "50%",
                  // White ring edged in the brand colour plus a soft shadow: visible on light, dark and brand backgrounds.
                  border: `${size * 0.1}px solid rgba(255,255,255,0.95)`,
                  boxShadow: `0 0 0 ${size * 0.06}px ${color}, 0 0 ${size * 0.4}px rgba(0,0,0,0.35)`,
                  scale: String(0.15 + p * 0.85),
                  opacity: (1 - p) * 0.9,
                }}
              />
            );
          };
          const dot = 1 - easeOut(t);
          return (
            <div key={c.ms}>
              <div style={{ position: "absolute", left: c.x, top: c.y, width: size, height: size, margin: -size / 2, borderRadius: "50%", background: color, boxShadow: "0 0 0 2px rgba(255,255,255,0.8)", opacity: dot * 0.5, scale: String(0.6 + (1 - dot) * 0.8) }} />
              {ring(0, size * 1.3)}
              {ring(0.18, size * 1.9)}
            </div>
          );
        })}
      <div
        style={{
          position: "absolute",
          left: x,
          top: y,
          scale: String(squash),
          transformOrigin: "0 0",
          filter: `drop-shadow(0 0 ${size * 0.2}px ${color}66) drop-shadow(0 ${size * 0.07}px ${size * 0.1}px rgba(0,0,0,0.4))`,
        }}
      >
        {hand ? <Hand size={size} color={color} /> : <Arrow size={size} color={color} />}
      </div>
    </>
  );
};
