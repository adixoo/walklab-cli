import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { BgStyle, mix, palette } from "./theme";

export type App = {
  readonly name: string;
  readonly tagline?: string;
  readonly icon?: string;
  readonly color?: string;
  readonly link?: string;
};

type Props = {
  readonly app: App;
  readonly bg: BgStyle;
  readonly iconSrc: string | null;
  readonly variant: "intro" | "outro";
  readonly font: string; // CSS family, the caption font
};

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const srcOf = (s: string) => (/^https?:\/\//.test(s) ? s : staticFile(s));

// x, y (share of the canvas), drift speeds and opacity share of each glow, in the order they are added.
const GLOWS = [
  [0.18, 0.2, 0.35, 0.5, 1],
  [0.85, 0.9, 0.4, 0.3, 0.71],
  [0.78, 0.12, 0.3, 0.45, 0.85],
] as const;

const PATTERNS = {
  none: () => ({}),
  dots: (line: string) => ({ backgroundImage: `radial-gradient(${line} 1.5px, transparent 1.6px)`, backgroundSize: "36px 36px" }),
  grid: (line: string) => ({
    backgroundImage: `linear-gradient(${line} 1px, transparent 1px), linear-gradient(90deg, ${line} 1px, transparent 1px)`,
    backgroundSize: "48px 48px",
  }),
};

/** Backdrop from a bg preset: gradient or flat base, slow-drifting brand glows and a faint pattern. */
export const Backdrop: React.FC<{ readonly color?: string; readonly style: BgStyle }> = ({ color, style }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const p = palette(style.color ?? color);
  const glowColor = palette(color).glow;
  const drift = (speed: number, range: number) => Math.sin((frame / 30) * speed) * range;
  const size = Math.max(width, height) * 0.9;
  return (
    <AbsoluteFill style={{ background: style.solid ? mix(p.bgFrom, p.bgTo, 0.5) : `linear-gradient(135deg, ${p.bgFrom}, ${p.bgTo})`, overflow: "hidden" }}>
      {GLOWS.slice(0, style.glows).map(([x, y, sx, sy, share], i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            width: size,
            height: size,
            left: width * x + drift(sx, width * 0.05) - size / 2,
            top: height * y + drift(sy, height * 0.06) - size / 2,
            borderRadius: "50%",
            background: `radial-gradient(circle, ${glowColor} 0%, transparent 62%)`,
            opacity: (style.glowOpacity ?? 0.35) * share,
          }}
        />
      ))}
      <AbsoluteFill style={{ ...PATTERNS[style.pattern](p.line), opacity: style.patternOpacity ?? 0.5 }} />
    </AbsoluteFill>
  );
};

/** App icon in a white tile, or a monogram when there is none. */
const Icon: React.FC<{ readonly app: App; readonly src: string | null; readonly size: number; readonly font: string }> = ({ app, src, size, font }) => {
  const p = palette(app.color);
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.26,
        background: "#ffffff",
        boxShadow: `0 ${size * 0.12}px ${size * 0.35}px rgba(0,0,0,0.28), inset 0 0 0 1px rgba(0,0,0,0.06)`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      {src ? (
        <Img src={srcOf(src)} style={{ width: "72%", height: "72%", objectFit: "contain" }} />
      ) : (
        <span style={{ fontFamily: font, fontWeight: 800, fontSize: size * 0.52, color: p.brand, lineHeight: 1 }}>{app.name.trim()[0]?.toUpperCase()}</span>
      )}
    </div>
  );
};

/** Text that rises in letter by letter, each with a short blur-to-sharp settle. */
const RevealText: React.FC<{ readonly text: string; readonly delay: number; readonly stagger: number; readonly style: React.CSSProperties }> = ({ text, delay, stagger, style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <div style={{ ...style, whiteSpace: "pre-wrap" }} aria-label={text}>
      {[...text].map((ch, i) => {
        const t = spring({ frame: frame - delay - i * stagger, fps, config: { damping: 18, stiffness: 150, mass: 0.7 } });
        return (
          <span
            key={i}
            aria-hidden
            style={{
              display: "inline-block",
              opacity: t,
              translate: `0 ${(1 - t) * 0.45}em`,
              filter: `blur(${(1 - t) * 10}px)`,
            }}
          >
            {ch}
          </span>
        );
      })}
    </div>
  );
};

/** Intro and outro card: icon, app name, tagline, and on the outro the link. */
export const TitleCard: React.FC<Props> = ({ app, bg, iconSrc, variant, font }) => {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig(); // inside a Sequence: the card's own length
  const p = palette(bg.color ?? app.color); // text colours follow what it sits on
  const u = Math.min(width, height) / 1080;
  const nameSize = Math.min(140 * u, (width * 0.84) / Math.max(1, app.name.length * 0.56));
  const pop = spring({ frame: frame - 4, fps, config: { damping: 13, stiffness: 120 } });
  const nameDelay = 12;
  const nameDone = nameDelay + app.name.length * 1.4 + 10;
  const tagline = spring({ frame: frame - nameDone, fps, config: { damping: 20, stiffness: 110 } });
  const bar = spring({ frame: frame - nameDone + 6, fps, config: { damping: 22, stiffness: 90 } });
  const link = spring({ frame: frame - nameDone - 10, fps, config: { damping: 14, stiffness: 120 } });
  const exitFrames = Math.round(0.45 * fps);
  const exit = interpolate(frame, [durationInFrames - exitFrames, durationInFrames], [0, 1], clamp);

  return (
    <AbsoluteFill>
      <Backdrop color={app.color} style={bg} />
      <AbsoluteFill
        style={{
          justifyContent: "center",
          alignItems: "center",
          flexDirection: "column",
          fontFamily: font,
          color: p.text,
          textAlign: "center",
          padding: `0 ${80 * u}px`,
          opacity: 1 - exit,
          scale: String(1 + exit * 0.04),
          filter: `blur(${exit * 8}px)`,
        }}
      >
        <div style={{ scale: String(0.55 + pop * 0.45), rotate: `${(1 - pop) * -10}deg`, opacity: Math.min(1, pop * 1.4), marginBottom: 52 * u }}>
          <Icon app={app} src={iconSrc} size={176 * u} font={font} />
        </div>
        <RevealText text={app.name} delay={nameDelay} stagger={1.4} style={{ fontSize: nameSize, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.02 }} />
        <div style={{ height: 8 * u, width: 140 * u * bar, borderRadius: 8 * u, background: p.text, opacity: 0.85 * bar, margin: `${34 * u}px 0 ${30 * u}px` }} />
        {app.tagline ? (
          <div style={{ fontSize: 50 * u, fontWeight: 500, color: p.soft, maxWidth: 1400 * u, lineHeight: 1.25, opacity: tagline, translate: `0 ${(1 - tagline) * 24 * u}px` }}>
            {app.tagline}
          </div>
        ) : null}
        {variant === "outro" && app.link ? (
          <div
            style={{
              marginTop: 56 * u,
              padding: `${20 * u}px ${44 * u}px`,
              borderRadius: 999,
              background: p.glass,
              border: `${2 * u}px solid ${p.line}`,
              fontSize: 42 * u,
              fontWeight: 600,
              opacity: link,
              scale: String(0.85 + link * 0.15),
            }}
          >
            {app.link} <span style={{ opacity: 0.7 }}>↗</span>
          </div>
        ) : null}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
