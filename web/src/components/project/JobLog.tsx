// A job's output in a few plain, coloured lines (the full log one click away), and the card that shows the watched job.
import { useEffect, useRef, useState } from "react";
import { useStore } from "@/app/store";
import { ToneBadge } from "@/components/common";
import { Card, CardContent } from "@/components/ui/card";
import { useJob } from "@/hooks/useJob";
import type { Highlight, Job, JobSummary, ProjectState, Tone } from "@/lib/types";
import { cn } from "@/lib/utils";

/** A job's raw output, following the end as it grows unless the person scrolled up to read. */
export function LogBox({ text, className }: { text: string; className?: string }) {
  const box = useRef<HTMLPreElement>(null);
  const atBottom = useRef(true);
  useEffect(() => {
    const el = box.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [text]);
  return (
    <pre
      ref={box}
      tabIndex={0}
      onScroll={(e) => {
        const el = e.currentTarget;
        atBottom.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
      }}
      className={cn("h-[220px] overflow-auto rounded-lg bg-log p-[15px] font-code text-xs leading-[1.6] break-words whitespace-pre-wrap text-muted-foreground", className)}
    >
      {text}
    </pre>
  );
}

// Each kind of line has its own mark and colour, and a word for screen readers, so colour is never the only cue.
const LOOK: Record<Highlight["tone"], { mark: string; color: string; says: string }> = {
  ok: { mark: "✓", color: "text-success", says: "Done: " },
  bad: { mark: "✗", color: "text-destructive", says: "Problem: " },
  warn: { mark: "!", color: "text-warning", says: "Warning: " },
  info: { mark: "›", color: "text-signal", says: "" },
  busy: { mark: "●", color: "text-signal", says: "In progress: " },
};

/** The highlights of a job, with its full output behind a toggle. */
export function JobOutput({ job }: { job: Job }) {
  const [full, setFull] = useState(false);
  return (
    <div className="grid gap-3">
      <ol aria-label="What happened" aria-live="polite" className="grid gap-2 rounded-lg bg-log px-[15px] py-3 font-code text-[13px] leading-snug">
        {job.highlights.map((h, i) => {
          const look = LOOK[h.tone];
          return (
            <li key={i} className="flex gap-3">
              <span aria-hidden="true" className={cn("w-3 flex-none text-center font-semibold", look.color, h.tone === "busy" && "animate-pulse-dot")}>
                {look.mark}
              </span>
              <span className={cn("min-w-0 [overflow-wrap:anywhere]", h.tone === "bad" ? "text-destructive" : h.tone === "warn" ? "text-warning" : "text-foreground")}>
                <span className="sr-only">{look.says}</span>
                {h.text}
              </span>
            </li>
          );
        })}
        {job.highlights.length ? null : <li className="text-muted-foreground">Starting…</li>}
      </ol>
      <button
        type="button"
        aria-expanded={full}
        onClick={() => setFull(!full)}
        className="cursor-pointer justify-self-start rounded-sm font-code text-xs text-muted-foreground underline-offset-[3px] [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:hover:underline"
      >
        {full ? "Hide the full output" : "Show the full output"}
      </button>
      {full ? <LogBox text={job.log.join("\n")} /> : null}
    </div>
  );
}

const STATUS: Record<JobSummary["state"], [Tone, string]> = { running: ["busy", "Running"], done: ["ok", "Done"], failed: ["bad", "Failed"] };

export function JobLog({ state }: { state: ProjectState }) {
  const { app, watchedJob } = useStore();
  const id = watchedJob ?? state.jobs[0]?.id ?? null;
  const running = state.jobs.some((j) => j.id === id && j.state === "running");
  const job = useJob(state.project.id, id, running);
  const [tone, label] = job ? STATUS[job.state] : ["", ""];

  return (
    <Card>
      <CardContent className="grid gap-[15px]">
        <div className="flex flex-wrap items-center gap-2">
          <h2>Output</h2>
          {job ? <span className="font-code text-[13px] text-muted-foreground">{app.steps[job.step] ?? job.step}</span> : null}
          {job ? (
            <ToneBadge tone={tone as Tone} className="ml-auto">
              {label}
            </ToneBadge>
          ) : null}
        </div>
        {job ? <JobOutput job={job} /> : <p className="font-code text-[13px] text-muted-foreground">Nothing has run yet. What each step does shows here.</p>}
      </CardContent>
    </Card>
  );
}
