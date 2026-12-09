// The video as the script and settings make it now, played live by Remotion's player from the recording: nothing is rendered.
import { useEffect, useState } from "react";
import { Player } from "@remotion/player";
import { videoMetadata, WalkthroughVideo, type Props as VideoProps } from "@video/Walkthrough";
import { Hint } from "@/components/common";
import { Card, CardContent } from "@/components/ui/card";
import { api, buildFilesBase } from "@/lib/api";
import type { ProjectState } from "@/lib/types";

export function VideoPanel({ state }: { state: ProjectState }) {
  const id = state.project.id;
  const [props, setProps] = useState<VideoProps | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Asked again when what the video is made of changes: the script, the settings, a new recording or new voice clips.
  const madeOf = JSON.stringify([state.script, state.settings, state.steps.record?.at, state.steps.voice?.at]);
  // The server answers with why not (no recording yet) when it cannot make them.
  useEffect(() => {
    let live = true;
    api<VideoProps>(`/api/projects/${id}/props`).then(
      (p) => live && (setProps(p), setError(null)),
      (err: Error) => live && setError(err.message),
    );
    return () => {
      live = false;
    };
  }, [id, madeOf]);

  if (!state.script) return null;
  // The video's components load the recording, voice clips, fonts and icon with staticFile(), which resolves against this.
  // Remotion's player unlocks sound with a silent data: clip, which the server's CSP allows (media-src data:).
  window.remotion_staticBase = buildFilesBase(id);
  const meta = props ? videoMetadata(props) : null;

  return (
    <Card aria-labelledby="video-preview-title">
      <CardContent className="grid gap-[15px]">
        <h2 id="video-preview-title">Preview</h2>
        {error ? (
          <Hint warn>{error}</Hint>
        ) : props && meta ? (
          <div className="mx-auto w-full overflow-hidden rounded-lg bg-black" style={{ maxWidth: `calc(62vh * ${meta.width / meta.height})` }}>
            <Player
              // A new shape is a new composition size; starting over keeps the player from scaling the old one.
              key={`${meta.width}x${meta.height}`}
              component={WalkthroughVideo}
              inputProps={props}
              durationInFrames={meta.durationInFrames}
              fps={meta.fps}
              compositionWidth={meta.width}
              compositionHeight={meta.height}
              style={{ width: "100%" }}
              controls
              clickToPlay
              acknowledgeRemotionLicense
            />
          </div>
        ) : (
          <Hint>Loading the preview…</Hint>
        )}
        {error ? null : <Hint>Played from the recording with the script and settings as they are now. Render it to get a video file.</Hint>}
      </CardContent>
    </Card>
  );
}
