// The output of the watched job (or the newest), kept scrolled to the end while it runs.
import { useEffect, useRef, useState } from "react";
import { useStore } from "@/app/store";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";
import { POLL_MS } from "@/lib/constants";
import type { Job, ProjectState } from "@/lib/types";

export function JobLog({ state }: { state: ProjectState }) {
  const { app, watchedJob } = useStore();
  const [job, setJob] = useState<Job | null>(null);
  const box = useRef<HTMLPreElement>(null);
  const id = watchedJob ?? state.jobs[0]?.id ?? null;
  const running = state.jobs.some((j) => j.id === id && j.state === "running");
  const project = state.project.id;

  useEffect(() => {
    if (!id) return setJob(null);
    let live = true;
    const load = () => api<Job>(`/api/projects/${project}/jobs/${id}`).then((j) => live && setJob(j), () => {});
    void load();
    const timer = running ? setInterval(load, POLL_MS) : undefined;
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [project, id, running]);

  // Follow the end of the log, unless the person scrolled up to read.
  const atBottom = useRef(true);
  useEffect(() => {
    const el = box.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [job]);

  return (
    <Card>
      <CardContent className="grid gap-[15px]">
        <h2>Output</h2>
        <pre
          ref={box}
          tabIndex={0}
          onScroll={(e) => {
            const el = e.currentTarget;
            atBottom.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
          }}
          className="h-[260px] overflow-auto rounded-lg bg-log p-[15px] font-mono text-[12.5px] leading-[1.55] break-words whitespace-pre-wrap text-log-ink shadow-[inset_0_0_0_1px_var(--hairline-soft)]"
        >
          {job ? `${app.steps[job.step] ?? job.step} · ${job.state}\n\n${job.log.join("\n")}` : "Output from each step shows here."}
        </pre>
      </CardContent>
    </Card>
  );
}
