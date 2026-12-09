// Before making the video: how long it is, and a free preview. The quality is asked when exporting.
import { Hint } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { clock } from "@/lib/format";
import type { ProjectState } from "@/lib/types";

const BASIS = {
  recording: "From the recording.",
  voice: "From the voice clips; steps not recorded yet are estimated.",
  estimate: "Estimated from the script; the recording gives the exact length.",
};

export function RenderChoice({ state, canPreview, onPreview }: { state: ProjectState; canPreview: boolean; onPreview: () => void }) {
  const est = state.estimate;
  if (!est) return null;
  return (
    <Card aria-labelledby="render-choice-title">
      <CardContent className="grid justify-items-start gap-3">
        <h2 id="render-choice-title">About {clock(est.lengthMs)} long</h2>
        <Hint>{BASIS[est.basis]}</Hint>
        <Hint>Preview first: it plays right away and costs nothing. Update video asks for the quality.</Hint>
        <Button size="sm" disabled={!canPreview} title={canPreview ? undefined : "Record first: the preview plays the recording"} onClick={onPreview}>
          {state.preview ? "Open preview again" : "Preview"}
        </Button>
      </CardContent>
    </Card>
  );
}
