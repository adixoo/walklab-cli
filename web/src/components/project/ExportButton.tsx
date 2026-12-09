// The project's Export button. Idle, it asks for the quality and starts the render; while rendering it shows the progress,
// and opens the full detail: each stage, the time left, and the output.
import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { JobOutput } from "@/components/project/JobLog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useJob } from "@/hooks/useJob";
import { useStore } from "@/app/store";
import { ExportDialog } from "@/components/project/ExportDialog";
import { api } from "@/lib/api";
import { QUALITY } from "@/lib/constants";
import { clock } from "@/lib/format";
import { fail } from "@/lib/notify";
import type { Format, Job, JobSummary, ProjectState, Quality } from "@/lib/types";
import { cn } from "@/lib/utils";

/** A bar from 0 to 1; without a value it is waiting to start. */
function Bar({ value, label }: { value: number | null; label: string }) {
  const pct = value === null ? null : Math.round(value * 100);
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined} className="h-1.5 overflow-hidden rounded-full bg-secondary">
      <div
        className={cn("h-full origin-left rounded-full bg-signal transition-transform duration-300 motion-reduce:transition-none", value === null && "animate-pulse")}
        style={{ transform: `scaleX(${value ?? 0.04})` }}
      />
    </div>
  );
}

const TITLE: Record<JobSummary["state"], string> = { running: "Exporting video", done: "Video exported", failed: "Export failed" };

function ProgressDialog({ state, summary, onOpenChange }: { state: ProjectState; summary: JobSummary; onOpenChange: (open: boolean) => void }) {
  const job = useJob(state.project.id, summary.id, summary.state === "running");
  const progress = summary.progress;
  const quality = QUALITY.find(([q]) => q === state.settings.quality)?.[1] ?? "Standard";
  const elapsed = (summary.endedAt ?? Date.now()) - summary.startedAt;
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{TITLE[summary.state]}</DialogTitle>
          <DialogDescription>
            {quality} quality · {clock(elapsed)} {summary.state === "running" ? "so far" : "in all"}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-medium">{summary.state === "running" ? (progress ? "Overall" : "Getting ready…") : summary.state === "done" ? "Done" : "Stopped"}</span>
            <span className="text-muted-foreground tabular-nums">{summary.state === "done" ? "100%" : progress ? `${progress.percent}%` : ""}</span>
          </div>
          <Bar label="Export progress" value={summary.state === "done" ? 1 : progress ? progress.percent / 100 : null} />
        </div>
        {progress?.stages.length ? (
          <ul aria-label="Stages" className="grid gap-3">
            {progress.stages.map((s) => (
              <li key={s.label} className="grid gap-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
                  <span>{s.label}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {[s.frames ? `${s.frames} frames` : null, s.remaining ? `${s.remaining} left` : null].filter(Boolean).join(" · ") || (s.fraction >= 1 ? "Done" : "")}
                  </span>
                </div>
                <Bar label={s.label} value={s.fraction} />
              </li>
            ))}
          </ul>
        ) : null}
        {job ? <JobOutput job={job} /> : null}
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>{summary.state === "running" ? "Hide" : "Close"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ExportButton({ state, blocked }: { state: ProjectState; blocked: boolean }) {
  const { setProject, setWatchedJob } = useStore();
  const [asking, setAsking] = useState(false); // the quality and file type dialog is open
  const [shownJob, setShownJob] = useState<string | null>(null); // the export whose detail is open
  const exporting = state.jobs.find((j) => j.step === "render" && j.state === "running");
  const busy = state.jobs.some((j) => j.state === "running");
  const shown = state.jobs.find((j) => j.id === shownJob);
  const pct = exporting?.progress?.percent ?? null;
  const id = state.project.id;

  const exportAt = async (quality: Quality, format: Format) => {
    setAsking(false);
    try {
      if (quality !== state.settings.quality || format !== state.settings.format) setProject(await api<ProjectState>(`/api/projects/${id}/settings`, "PUT", { settings: { quality, format } }));
      const job = await api<Job>(`/api/projects/${id}/jobs`, "POST", { step: "render", force: true }); // Export renders even when up to date
      setWatchedJob(job.id);
      setProject(await api<ProjectState>(`/api/projects/${id}`));
    } catch (err) {
      fail(err);
    }
  };

  return (
    <>
      {exporting ? (
        <Button aria-label={`Exporting${pct === null ? "" : `, ${pct}%`}. Show progress`} onClick={() => setShownJob(exporting.id)} className="relative overflow-hidden tabular-nums">
          <span aria-hidden="true" className="absolute inset-0 origin-left bg-signal/25 transition-transform duration-300 motion-reduce:transition-none" style={{ transform: `scaleX(${(pct ?? 0) / 100})` }} />
          <LoaderCircle aria-hidden="true" className="relative size-4 animate-spin motion-reduce:animate-none" />
          <span className="relative">Exporting{pct === null ? "…" : ` ${pct}%`}</span>
        </Button>
      ) : (
        <Button variant="default" disabled={blocked || busy || !state.script} title={busy ? "Wait for the running step to finish" : undefined} onClick={() => setAsking(true)}>
          Export
        </Button>
      )}
      <ExportDialog state={state} open={asking} onClose={() => setAsking(false)} onExport={(q, f) => void exportAt(q, f)} />
      {shown ? <ProgressDialog state={state} summary={shown} onOpenChange={(o) => !o && setShownJob(null)} /> : null}
    </>
  );
}
