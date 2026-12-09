// Asked when the video is about to be made: which quality, with how long each takes on this computer.
import { useEffect, useState } from "react";
import { Hint } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { QUALITY } from "@/lib/constants";
import { clock, roughly } from "@/lib/format";
import type { ProjectState, Quality } from "@/lib/types";
import { cn } from "@/lib/utils";

const WHAT: Record<Quality, string> = {
  draft: "Half size at 30 fps. To check the video quickly.",
  standard: "Full size. Good for sharing.",
  high: "Full size, finest detail. The largest file.",
};

/** open: the step to run once a quality is picked (null: closed). */
export function ExportDialog({ state, step, onClose, onExport }: { state: ProjectState; step: string | null; onClose: () => void; onExport: (quality: Quality) => void }) {
  const current = (state.settings.quality as Quality | undefined) ?? "standard";
  const [quality, setQuality] = useState<Quality>(current);
  useEffect(() => {
    if (step) setQuality(current); // each export starts from the last quality used
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps -- only when it opens
  const est = state.estimate;

  return (
    <Dialog open={!!step} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Export video</DialogTitle>
          <DialogDescription>{est ? `About ${clock(est.lengthMs)} long. Pick the quality.` : "Pick the quality."}</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="Quality" className="grid gap-2">
          {QUALITY.map(([q, label]) => (
            <label key={q} className={cn("flex cursor-pointer items-center gap-3 rounded-lg bg-background p-3 shadow-[0_0_0_1px_var(--hairline-soft)] transition-shadow duration-150", q === quality && "shadow-[0_0_0_2px_var(--foreground)]")}>
              <input type="radio" name="export-quality" className="accent-foreground" checked={q === quality} onChange={() => setQuality(q)} />
              <span className="grid flex-1 gap-0.5">
                <span className="font-medium">{label}</span>
                <span className="text-xs text-muted-foreground">{WHAT[q]}</span>
              </span>
              {est ? <span className="text-xs whitespace-nowrap text-muted-foreground">~{roughly(est.renderMs[q])}</span> : null}
            </label>
          ))}
        </div>
        {step === "make" ? <Hint>Steps that are out of date run first; the quality only changes the last step.</Hint> : null}
        <DialogFooter>
          <Button variant="default" onClick={() => onExport(quality)}>
            Export
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
