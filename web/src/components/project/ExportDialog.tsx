// Asked when the video is about to be made: which quality, with how long each takes on this computer, and which file type.
import { useEffect, useState } from "react";
import { Pills } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FORMATS, QUALITY } from "@/lib/constants";
import { clock, roughly } from "@/lib/format";
import type { Format, ProjectState, Quality } from "@/lib/types";
import { cn } from "@/lib/utils";

const WHAT: Partial<Record<Quality, string>> = {
  standard: "Full size. Good for sharing.",
  high: "Full size, finest detail. The largest file.",
};

export function ExportDialog({ state, open, onClose, onExport }: { state: ProjectState; open: boolean; onClose: () => void; onExport: (quality: Quality, format: Format) => void }) {
  const saved = state.settings.quality as Quality | undefined;
  const current = QUALITY.some(([q]) => q === saved) ? saved! : "standard"; // a project last exported as draft starts at standard
  const currentFormat = (state.settings.format as Format | undefined) ?? "mp4";
  const [quality, setQuality] = useState<Quality>(current);
  const [format, setFormat] = useState<Format>(currentFormat);
  useEffect(() => {
    if (!open) return;
    // each export starts from the last quality and file type used
    setQuality(current);
    setFormat(currentFormat);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- only when it opens
  const est = state.estimate;

  return (
    <Dialog open={open} onOpenChange={(open) => !open && onClose()}>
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
        <div className="grid gap-2">
          <span className="text-sm font-semibold">File</span>
          <Pills label="File" choices={FORMATS.map(([value, label]) => ({ value, label }))} value={format} onChange={setFormat} />
        </div>
        <DialogFooter>
          <Button variant="default" onClick={() => onExport(quality, format)}>
            Export
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
