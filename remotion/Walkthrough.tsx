import { Audio, Video } from "@remotion/media";
import {
  AbsoluteFill,
  CalculateMetadataFunction,
  Composition,
  Easing,
  interpolate,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { DeviceFrame } from "./DeviceFrame";
import { Highlight, Lit } from "./Highlight";
import { Click, Move, Pointer } from "./Pointer";
import classicCaption from "../registry/captions/classic.json";
import auroraBg from "../registry/backgrounds/aurora.json";
import { Aspect, BgStyle, CaptionStyle, FPS, fontFamily, layoutFor, palette, POINTER_COLOR, screenRect } from "./theme";
import { App, Backdrop, srcOf, TitleCard } from "./TitleCard";

type Settings = {
  readonly aspect: Aspect;
  readonly fps: 30 | 60;
  readonly frame: string;
  readonly captions: "bottom" | "top" | "off";
};

type TimelineStep = {
  readonly startMs: number;
  readonly endMs: number;
  readonly subtitle: string | null;
  readonly position: "top" | "bottom" | null;
  readonly voice: string | null;
};

type Zoom = { readonly startMs: number; readonly endMs: number; readonly scale: number; readonly ox: number; readonly oy: number };

// Written by walkthrough/record.mjs.
// A stretch of the recording kept after loading time was cut out.
type Segment = { readonly srcMs: number; readonly outMs: number; readonly lenMs: number };

type Timeline = {
  readonly durationMs: number;
  readonly segments: Segment[];
  readonly steps: TimelineStep[];
  readonly zooms: Zoom[];
  readonly moves: Move[];
  readonly clicks: Click[];
  readonly highlights?: Lit[];
  readonly pointerStart: { readonly x: number; readonly y: number };
};

// Written by walkthrough/render.mjs as build/props.json.
type Props = {
  readonly settings: Settings;
  readonly app: App;
  readonly url: string;
  readonly iconSrc: string | null;
  readonly musicSrc: string | null;
  readonly musicVolume: number;
  readonly introVoice: string | null;
  readonly outroVoice: string | null;
  readonly introMs: number;
  readonly outroMs: number;
  readonly captionStyle: CaptionStyle;
  readonly bgStyle: BgStyle;
  readonly timeline: Timeline;
};

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const toFrames = (ms: number, fps: number) => Math.round((ms / 1000) * fps);
const ZOOM_IN_MS = 650;
const ZOOM_OUT_MS = 500;
const VOICE_DELAY_MS = 400;
const DUCK = 0.3; // music level while someone speaks
const DUCK_RAMP_FRAMES = 8;

const calculateMetadata: CalculateMetadataFunction<Props> = ({ props }) => {
  const [width, height] = layoutFor(props.settings.aspect).canvas;
  const fps = props.settings.fps ?? FPS;
  return {
    fps,
    width,
    height,
    durationInFrames: Math.max(1, toFrames(props.introMs + props.timeline.durationMs + props.outroMs, fps)),
  };
};

export const WalkthroughComposition = () => (
  <Composition
    id="Walkthrough"
    component={WalkthroughVideo}
    durationInFrames={300}
    fps={FPS}
    width={1920}
    height={1080}
    calculateMetadata={calculateMetadata}
    // Studio preview of the cards only; real props come from render.mjs.
    defaultProps={{
      settings: { aspect: "16:9", fps: 30, frame: "browser", captions: "bottom" },
      app: { name: "Gannet Line", tagline: "Forty minutes to Skerry Holm", color: "#0b5d7a", link: "gannetline.example" },
      url: "",
      iconSrc: null,
      musicSrc: null,
      musicVolume: 0.18,
      introVoice: null,
      outroVoice: null,
      introMs: 4000,
      outroMs: 4500,
      captionStyle: classicCaption as CaptionStyle,
      bgStyle: auroraBg as BgStyle,
      timeline: { durationMs: 0, segments: [], steps: [], zooms: [], moves: [], clicks: [], pointerStart: { x: 0, y: 0 } },
    }}
  />
);

/** Music volume at a frame: fades at both ends and dips under every voice line. */
function musicVolume(frame: number, total: number, base: number, speech: [number, number][]) {
  const edges = interpolate(frame, [0, 30, total - 45, total], [0, 1, 1, 0], clamp);
  const duck = speech.reduce((v, [s, e]) => {
    const inside = Math.min(frame - (s - DUCK_RAMP_FRAMES), e + DUCK_RAMP_FRAMES - frame) / DUCK_RAMP_FRAMES;
    return Math.min(v, 1 - (1 - DUCK) * Math.min(1, Math.max(0, inside)));
  }, 1);
  return base * edges * duck;
}

export const WalkthroughVideo: React.FC<Props> = (props) => {
  const { settings, app, timeline, introMs, outroMs } = props;
  const { fps, durationInFrames } = useVideoConfig();
  const introF = toFrames(introMs, fps);
  const recF = toFrames(timeline.durationMs, fps);
  const outroF = toFrames(outroMs, fps);
  const delay = toFrames(VOICE_DELAY_MS, fps);

  const speech: [number, number][] = [
    ...(props.introVoice ? [[delay, introF - toFrames(1200, fps)] as [number, number]] : []),
    ...timeline.steps.filter((s) => s.voice).map((s) => [introF + toFrames(s.startMs, fps), introF + toFrames(s.endMs - 300, fps)] as [number, number]),
    ...(props.outroVoice ? [[introF + recF + delay, durationInFrames - toFrames(1200, fps)] as [number, number]] : []),
  ];

  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <Sequence name="Intro" durationInFrames={introF}>
        <TitleCard app={app} bg={props.bgStyle} iconSrc={props.iconSrc} variant="intro" durationInFrames={introF} />
      </Sequence>
      {recF > 0 ? (
        <Sequence name="Walkthrough" from={introF} durationInFrames={recF}>
          <Recording {...props} />
        </Sequence>
      ) : null}
      <Sequence name="Outro" from={introF + recF} durationInFrames={outroF}>
        <TitleCard app={app} bg={props.bgStyle} iconSrc={props.iconSrc} variant="outro" durationInFrames={outroF} />
      </Sequence>

      {props.introVoice ? (
        <Sequence name="Intro voice" from={delay}>
          <Audio src={staticFile(props.introVoice)} />
        </Sequence>
      ) : null}
      {timeline.steps.map((s, i) =>
        s.voice ? (
          <Sequence key={i} name={`Voice ${i + 1}`} from={introF + toFrames(s.startMs, fps)}>
            <Audio src={staticFile(s.voice)} />
          </Sequence>
        ) : null,
      )}
      {props.outroVoice ? (
        <Sequence name="Outro voice" from={introF + recF + delay}>
          <Audio src={staticFile(props.outroVoice)} />
        </Sequence>
      ) : null}
      {props.musicSrc ? (
        <Audio src={srcOf(props.musicSrc)} loop volume={(f) => musicVolume(f, durationInFrames, props.musicVolume, speech)} />
      ) : null}
      {settings.captions === "off" ? null : (
        <Subtitles steps={timeline.steps} defaultPosition={settings.captions} from={introF} look={props.captionStyle} brand={app.color} />
      )}
    </AbsoluteFill>
  );
};

/** The recorded screen inside its frame, with the push-in zoom and an enter/exit motion. */
const Recording: React.FC<Props> = ({ settings, app, url, timeline, bgStyle }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const ms = (frame / fps) * 1000;
  const total = toFrames(timeline.durationMs, fps);
  const screen = screenRect(settings.aspect, settings.frame);
  const enter = spring({ frame, fps, config: { damping: 20, stiffness: 110 } });
  const exit = interpolate(frame, [total - toFrames(450, fps), total], [0, 1], clamp);

  const zoom = timeline.zooms.find((z) => ms >= z.startMs && ms < z.endMs);
  // Short holds get a quicker push-in and pull-out so the two never overlap.
  const zoomLen = zoom ? zoom.endMs - zoom.startMs : 0;
  const scale = zoom
    ? interpolate(
        ms,
        [zoom.startMs, zoom.startMs + Math.min(ZOOM_IN_MS, zoomLen * 0.4), zoom.endMs - Math.min(ZOOM_OUT_MS, zoomLen * 0.4), zoom.endMs],
        [1, zoom.scale, zoom.scale, 1],
        { ...clamp, easing: Easing.bezier(0.65, 0, 0.35, 1) },
      )
    : 1;
  const title = settings.frame === "app" ? app.name : app.link ?? url.replace(/^\w+:\/\/\/?/, "");

  return (
    <AbsoluteFill>
      {settings.frame === "plain" ? null : <Backdrop color={app.color} style={bgStyle} />}
      <AbsoluteFill style={{ opacity: Math.min(enter * 1.3, 1 - exit), scale: String(0.94 + enter * 0.06 - exit * 0.03), translate: `0 ${(1 - enter) * 50}px` }}>
        <DeviceFrame frame={settings.frame} screen={screen} title={title}>
          <div style={{ position: "relative", width: "100%", height: "100%", scale: String(scale), transformOrigin: zoom ? `${zoom.ox}px ${zoom.oy}px` : "50% 50%" }}>
            {timeline.segments.map((seg, i) => (
              <Sequence
                key={i}
                name={i ? `Clip ${i + 1} (after loading)` : "Clip 1"}
                from={toFrames(seg.outMs, fps)}
                // Each clip runs on under the next one while it fades in, so a cut never shows a hard jump.
                durationInFrames={toFrames(seg.lenMs + (i < timeline.segments.length - 1 ? JOIN_MS : 0), fps)}
              >
                <Clip srcMs={seg.srcMs} fadeIn={i > 0} />
              </Sequence>
            ))}
            <Highlight highlights={timeline.highlights ?? []} color={palette(app.color).brand} scale={layoutFor(settings.aspect).pixelRatio} />
            <Pointer moves={timeline.moves} clicks={timeline.clicks} start={timeline.pointerStart} size={30 * (layoutFor(settings.aspect).pixelRatio)} color={POINTER_COLOR} />
          </div>
        </DeviceFrame>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const JOIN_MS = 450;

/** One stretch of the recording. Clips after a loading cut arrive with a short blur-and-settle. */
const Clip: React.FC<{ readonly srcMs: number; readonly fadeIn: boolean }> = ({ srcMs, fadeIn }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = fadeIn ? interpolate(frame, [0, toFrames(JOIN_MS, fps)], [0, 1], { ...clamp, easing: Easing.bezier(0.22, 1, 0.36, 1) }) : 1;
  return (
    <AbsoluteFill style={{ opacity: t, filter: t < 1 ? `blur(${(1 - t) * 14}px)` : undefined, scale: String(1.035 - 0.035 * t) }}>
      <Video src={staticFile("recording.mp4")} trimBefore={toFrames(srcMs, fps)} muted style={{ width: "100%", height: "100%" }} />
    </AbsoluteFill>
  );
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
};

/** One caption at a time from the steps' subtitles, drawn and animated as the caption preset says. */
const Subtitles: React.FC<SubtitlesProps> = ({ steps, defaultPosition, from, look, brand }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const ms = ((frame - from) / fps) * 1000;
  const active = steps.find((c) => c.subtitle && ms >= c.startMs && ms < c.endMs);
  if (!active?.subtitle) return null;
  const { startMs, endMs } = active;
  const fade = Math.min(FADE_MS, (endMs - startMs) / 3);
  const position = active.position ?? defaultPosition;
  const u = Math.min(width, height) / 1080;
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
    <AbsoluteFill style={{ justifyContent: position === "top" ? "flex-start" : "flex-end", alignItems: "center", padding: `${70 * u}px ${60 * u}px` }}>
      <div
        style={{
          maxWidth: width * 0.8,
          padding: look.background ? `${(look.paddingY ?? 16) * u}px ${(look.paddingX ?? 36) * u}px` : 0,
          borderRadius: (look.radius ?? 0) * u,
          backgroundColor: colour(look.background),
          backdropFilter: look.blur ? `blur(${look.blur * u}px)` : undefined,
          color: colour(look.color),
          fontFamily,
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
