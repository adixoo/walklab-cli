// The dashboard's live preview: a few seconds of the video's look (background, frame, the app, one caption), drawn by the
// same components as the render. Played with @remotion/player in the dashboard; never rendered to a file.
import { AbsoluteFill, Video } from "remotion";
import { CaptionFont, Subtitles } from "./Captions";
import { DeviceFrame } from "./DeviceFrame";
import { Aspect, BgStyle, CaptionStyle, FPS, layoutFor, palette, screenRect, toFrames } from "./theme";
import { Backdrop } from "./TitleCard";

export type PreviewProps = {
  readonly aspect: Aspect;
  readonly frame: string;
  readonly captions: "bottom" | "top" | "off";
  readonly captionStyle: CaptionStyle;
  readonly captionSize: number;
  readonly captionFont: CaptionFont | null;
  readonly bgStyle: BgStyle;
  readonly brand: string;
  readonly title: string;
  readonly caption: string;
  /** A moment of the project's recording (a full address), or null for a sample screen. */
  readonly clip: { readonly src: string; readonly ms: number } | null;
};

export const PREVIEW_FPS = FPS;
export const PREVIEW_MS = 3500;
/** The composition's size in px for an aspect, the same as the video's. */
export const previewSize = (aspect: Aspect): [number, number] => layoutFor(aspect).canvas as [number, number];

/** A plain app page in the app's colour, for when there is no recording yet. */
const SampleScreen: React.FC<{ readonly brand: string }> = ({ brand }) => {
  const bar = (w: string, h: string, bg: string): React.CSSProperties => ({ width: w, height: h, borderRadius: 8, background: bg });
  return (
    <AbsoluteFill style={{ background: "#f6f7f9", padding: "5%", gap: "4%", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", gap: "2%", alignItems: "center" }}>
        <div style={{ ...bar("5%", "100%", brand), aspectRatio: "1" }} />
        <div style={bar("22%", "22px", "#d9dde3")} />
      </div>
      <div style={bar("55%", "7%", "#1f2937")} />
      <div style={bar("70%", "3%", "#d9dde3")} />
      <div style={bar("48%", "3%", "#d9dde3")} />
      <div style={{ display: "flex", gap: "3%", flex: 1 }}>
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ flex: 1, borderRadius: 14, background: "#ffffff", boxShadow: "0 1px 3px rgba(0,0,0,0.08)" }} />
        ))}
      </div>
      <div style={{ ...bar("18%", "8%", palette(brand).brand), borderRadius: 999 }} />
    </AbsoluteFill>
  );
};

export const LookPreview: React.FC<PreviewProps> = (p) => (
  <AbsoluteFill style={{ backgroundColor: "#000" }}>
    {p.frame === "plain" ? null : <Backdrop color={p.brand} style={p.bgStyle} />}
    <DeviceFrame frame={p.frame} screen={screenRect(p.aspect, p.frame)} title={p.title}>
      {p.clip ? <Video src={p.clip.src} trimBefore={toFrames(p.clip.ms, PREVIEW_FPS)} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <SampleScreen brand={p.brand} />}
    </DeviceFrame>
    {p.captions === "off" ? null : (
      <Subtitles
        steps={[{ startMs: 300, endMs: PREVIEW_MS - 150, subtitle: p.caption, position: null, voice: null }]}
        defaultPosition={p.captions}
        from={0}
        look={p.captionStyle}
        brand={p.brand}
        font={p.captionFont}
        size={p.captionSize}
      />
    )}
  </AbsoluteFill>
);
