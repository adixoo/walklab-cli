// A few seconds of a sample screen as these settings make it, played by the video's own components (remotion/Preview.tsx).
import { useEffect, useState } from "react";
import { Player } from "@remotion/player";
import { useReducedMotion } from "motion/react";
import { LookPreview, PREVIEW_FPS, PREVIEW_MS, previewSize, type PreviewProps } from "@video/Preview";
import type { Aspect, BgStyle, CaptionStyle } from "@video/theme";
import { useStore } from "@/app/store";
import { Hint } from "@/components/common";
import { Card, CardContent } from "@/components/ui/card";
import { SAMPLE } from "@/lib/constants";
import { fontInfo, type FontInfo } from "@/lib/fonts";
import type { Settings } from "@/lib/types";

type Props = {
  /** The settings in effect: a project's, or the global ones. */
  settings: Settings;
  brand: string;
  title: string;
  /** The first caption of the project's script; the sample line without one. */
  caption: string | null;
};

const frames = Math.round((PREVIEW_MS / 1000) * PREVIEW_FPS);

export function LivePreview({ settings, brand, title, caption }: Props) {
  const { app } = useStore();
  const reduced = useReducedMotion();
  const captionStyle = (app.registry.captions.find((c) => c.id === settings.captionStyle) ?? app.registry.captions[0]).style as CaptionStyle;
  const bgStyle = (app.registry.backgrounds.find((b) => b.id === settings.background) ?? app.registry.backgrounds[0]).style as BgStyle;
  const family = String(settings.captionFont ?? "Inter");
  const weight = captionStyle.fontWeight;
  const [font, setFont] = useState<FontInfo | null>(null);
  useEffect(() => {
    let live = true;
    fontInfo(family, weight).then((f) => live && setFont(f), () => live && setFont(null)); // without it the caption keeps the theme font
    return () => {
      live = false;
    };
  }, [family, weight]);

  const aspect = String(settings.aspect) as Aspect;
  const [width, height] = previewSize(aspect);
  const inputProps: PreviewProps = {
    aspect,
    frame: String(settings.frame),
    captions: settings.captions as PreviewProps["captions"],
    captionStyle,
    captionSize: Number(settings.captionSize ?? 1),
    captionFont: font?.family === family ? font : null,
    bgStyle,
    brand,
    title,
    caption: caption ?? SAMPLE,
    clip: null,
  };

  return (
    <Card aria-labelledby="live-preview-title">
      <CardContent className="grid grid-cols-1 gap-3">
        <h2 id="live-preview-title">Live preview</h2>
        <div className="mx-auto w-full overflow-hidden rounded-lg shadow-[0_0_0_1px_var(--hairline)]" style={{ maxWidth: `calc(60vh * ${width / height})` }}>
          <Player
            // A new shape is a new composition size; starting over keeps the player from scaling the old one.
            key={aspect}
            component={LookPreview}
            inputProps={inputProps}
            durationInFrames={frames}
            fps={PREVIEW_FPS}
            compositionWidth={width}
            compositionHeight={height}
            style={{ width: "100%" }}
            autoPlay={!reduced}
            loop
            initialFrame={reduced ? Math.round(frames * 0.6) : 0}
            clickToPlay
            numberOfSharedAudioTags={0} // the preview is silent
            acknowledgeRemotionLicense
          />
        </div>
        <Hint>A sample screen with these settings, drawn by the same code as the video.</Hint>
      </CardContent>
    </Card>
  );
}
