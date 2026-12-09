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
import { CaptionFont, Subtitles, TimelineStep, useFonts } from "./Captions";
import { DeviceFrame } from "./DeviceFrame";
import { Highlight, Lit } from "./Highlight";
import classicCaption from "../registry/captions/classic.json";
import auroraBg from "../registry/backgrounds/aurora.json";
import { Aspect, BgStyle, CaptionStyle, clamp, DEFAULT_BRAND, FPS, layoutFor, palette, screenRect, toFrames } from "./theme";
import { App, Backdrop, srcOf, TitleCard } from "./TitleCard";

type Settings = {
  readonly aspect: Aspect;
  readonly fps: 30 | 60;
  readonly frame: string;
  readonly captions: "bottom" | "top" | "off";
  readonly captionSize?: number; // 1 is the caption style's own size
};

type Zoom = { readonly startMs: number; readonly endMs: number; readonly scale: number; readonly ox: number; readonly oy: number };
// A camera hold from src/engine/plan.ts cameraShots: scale, centred on the screen point (cx, cy).
type Shot = { readonly startMs: number; readonly endMs: number; readonly scale: number; readonly cx: number; readonly cy: number };

// Written by src/engine/record.ts.
// A stretch of the recording kept after loading time was cut out.
// file: a part recorded again later (a partial re-record); none: recording.mp4.
type Segment = { readonly srcMs: number; readonly outMs: number; readonly lenMs: number; readonly file?: string };

type Timeline = {
  readonly durationMs: number;
  readonly segments: Segment[];
  readonly steps: TimelineStep[];
  readonly zooms: Zoom[];
  readonly camera?: Shot[];
  readonly highlights?: Lit[];
};

// Written by src/engine/render.ts as build/props.json.
export type Props = {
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
  readonly captionFont?: CaptionFont | null;
  readonly cardFont?: CaptionFont[]; // the caption font at the title cards' weights
  readonly bgStyle: BgStyle;
  readonly timeline: Timeline;
};

const CAMERA_EASE = Easing.bezier(0.65, 0, 0.35, 1);

/** Where the camera is at ms: holding a shot, or easing from one to the next (a zoom, a pull-out or a pan). */
function cameraAt(shots: Shot[], ms: number): Omit<Shot, "startMs" | "endMs"> | null {
  const next = shots.findIndex((s) => ms < s.endMs);
  if (next === -1) return shots.at(-1) ?? null;
  const b = shots[next];
  const a = shots[next - 1];
  if (!a || ms >= b.startMs) return b;
  const t = CAMERA_EASE(clamp01((ms - a.endMs) / Math.max(1, b.startMs - a.endMs)));
  return { scale: a.scale * (b.scale / a.scale) ** t, cx: a.cx + (b.cx - a.cx) * t, cy: a.cy + (b.cy - a.cy) * t };
}
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** The point the camera centres on, kept where a view zoomed by s still covers the whole screen (full px across), so no edge shows. */
const inView = (c: number, full: number, s: number) => Math.min(full - full / (2 * s), Math.max(full / (2 * s), c));
const VOICE_DELAY_MS = 400;
const DUCK = 0.3; // music level while someone speaks
const DUCK_RAMP_FRAMES = 8;

/** The video's size, frame rate and length from its props. Also used by the dashboard's player. */
export const videoMetadata = (props: Props) => {
  const [width, height] = layoutFor(props.settings.aspect).canvas;
  const fps = props.settings.fps ?? FPS;
  return {
    fps,
    width,
    height,
    durationInFrames: Math.max(1, toFrames(props.introMs + props.timeline.durationMs + props.outroMs, fps)),
  };
};

const calculateMetadata: CalculateMetadataFunction<Props> = ({ props }) => videoMetadata(props);

export const WalkthroughComposition = () => (
  <Composition
    id="Walkthrough"
    component={WalkthroughVideo}
    durationInFrames={300}
    fps={FPS}
    width={1920}
    height={1080}
    calculateMetadata={calculateMetadata}
    // Studio preview of the cards only; real props come from render.ts.
    defaultProps={{
      settings: { aspect: "16:9", fps: 30, frame: "browser", captions: "bottom" },
      app: { name: "Gannet Line", tagline: "Forty minutes to Skerry Holm", color: DEFAULT_BRAND, link: "gannetline.example" },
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
      timeline: { durationMs: 0, segments: [], steps: [], zooms: [] },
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
  const cardFont = useFonts("card", props.cardFont ?? []);
  const introF = toFrames(introMs, fps);
  const recF = toFrames(timeline.durationMs, fps);
  const outroF = toFrames(outroMs, fps);
  const delay = toFrames(VOICE_DELAY_MS, fps);

  // Every voice line: where it starts, and where it ends for the music to come back up.
  const voices = [
    { name: "Intro voice", src: props.introVoice, from: delay, end: introF - toFrames(1200, fps) },
    ...timeline.steps.map((s, i) => ({ name: `Voice ${i + 1}`, src: s.voice, from: introF + toFrames(s.startMs, fps), end: introF + toFrames(s.endMs - 300, fps) })),
    { name: "Outro voice", src: props.outroVoice, from: introF + recF + delay, end: durationInFrames - toFrames(1200, fps) },
  ].filter((v): v is typeof v & { src: string } => !!v.src);
  const speech = voices.map((v): [number, number] => [v.from, v.end]);

  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <Sequence name="Intro" durationInFrames={introF}>
        <TitleCard app={app} bg={props.bgStyle} iconSrc={props.iconSrc} variant="intro" font={cardFont} />
      </Sequence>
      {recF > 0 ? (
        <Sequence name="Walkthrough" from={introF} durationInFrames={recF}>
          <Recording {...props} />
        </Sequence>
      ) : null}
      <Sequence name="Outro" from={introF + recF} durationInFrames={outroF}>
        <TitleCard app={app} bg={props.bgStyle} iconSrc={props.iconSrc} variant="outro" font={cardFont} />
      </Sequence>

      {voices.map((v) => (
        <Sequence key={v.name} name={v.name} from={v.from}>
          <Audio src={staticFile(v.src)} />
        </Sequence>
      ))}
      {props.musicSrc ? (
        <Audio src={srcOf(props.musicSrc)} loop volume={(f) => musicVolume(f, durationInFrames, props.musicVolume, speech)} />
      ) : null}
      {settings.captions === "off" ? null : (
        <Subtitles steps={timeline.steps} defaultPosition={settings.captions} from={introF} look={props.captionStyle} brand={app.color} font={props.captionFont ?? null} size={settings.captionSize ?? 1} />
      )}
    </AbsoluteFill>
  );
};

/** The recorded screen inside its frame, with the push-in zoom and an enter/exit motion. */
const Recording: React.FC<Props> = ({ settings, app, url, timeline, bgStyle }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames: total } = useVideoConfig();
  const ms = (frame / fps) * 1000;
  const screen = screenRect(settings.aspect, settings.frame);
  const enter = spring({ frame, fps, config: { damping: 20, stiffness: 110 } });
  const exit = interpolate(frame, [total - toFrames(450, fps), total], [0, 1], clamp);

  const cam = cameraAt(timeline.camera ?? [], ms);
  const title = settings.frame === "app" ? app.name : app.link ?? url.replace(/^\w+:\/\/\/?/, "");

  return (
    <AbsoluteFill>
      {settings.frame === "plain" ? null : <Backdrop color={app.color} style={bgStyle} />}
      <AbsoluteFill style={{ opacity: Math.min(enter * 1.3, 1 - exit), scale: String(0.94 + enter * 0.06 - exit * 0.03), translate: `0 ${(1 - enter) * 50}px` }}>
        <DeviceFrame frame={settings.frame} screen={screen} title={title}>
          <div
            style={{
              position: "relative",
              width: "100%",
              height: "100%",
              transformOrigin: "0 0",
              transform: cam ? `translate(${screen.w / 2 - cam.scale * inView(cam.cx, screen.w, cam.scale)}px, ${screen.h / 2 - cam.scale * inView(cam.cy, screen.h, cam.scale)}px) scale(${cam.scale})` : undefined,
            }}
          >
            {timeline.segments.map((seg, i) => (
              <Sequence
                key={i}
                name={i ? `Clip ${i + 1} (after loading)` : "Clip 1"}
                from={toFrames(seg.outMs, fps)}
                // Each clip runs on under the next one while it fades in, so a cut never shows a hard jump. A new file is a partial
                // re-record that starts on the same screen the last one ended on, so it joins with a plain cut.
                durationInFrames={toFrames(seg.lenMs + (i < timeline.segments.length - 1 ? JOIN_MS : 0), fps)}
              >
                <Clip file={seg.file ?? "recording.mp4"} srcMs={seg.srcMs} fadeIn={i > 0 && seg.file === timeline.segments[i - 1].file} />
              </Sequence>
            ))}
            <Highlight highlights={timeline.highlights ?? []} color={palette(app.color).brand} scale={layoutFor(settings.aspect).pixelRatio} />
          </div>
        </DeviceFrame>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const JOIN_MS = 450;

/**
 * One stretch of the recording. Clips after a loading cut arrive with a short blur-and-settle. It covers the screen: the
 * recording's shape is off the screen's by under a pixel, which contain would leave as a hairline of the frame's background.
 */
const Clip: React.FC<{ readonly file: string; readonly srcMs: number; readonly fadeIn: boolean }> = ({ file, srcMs, fadeIn }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = fadeIn ? interpolate(frame, [0, toFrames(JOIN_MS, fps)], [0, 1], { ...clamp, easing: Easing.bezier(0.22, 1, 0.36, 1) }) : 1;
  return (
    <AbsoluteFill style={{ opacity: t, filter: t < 1 ? `blur(${(1 - t) * 14}px)` : undefined, scale: String(1.035 - 0.035 * t) }}>
      <Video src={staticFile(file)} trimBefore={toFrames(srcMs, fps)} muted objectFit="cover" style={{ width: "100%", height: "100%" }} />
    </AbsoluteFill>
  );
};
