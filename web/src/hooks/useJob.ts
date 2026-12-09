// A job with its whole log, fetched again while it runs.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { POLL_MS } from "@/lib/constants";
import type { Job } from "@/lib/types";

export function useJob(project: number, id: string | null, running: boolean): Job | null {
  const [job, setJob] = useState<Job | null>(null);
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
  return job;
}
