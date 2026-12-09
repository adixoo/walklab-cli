// A project's overview: what to do next, the steps, the video and its versions, and the output log.
import { useState } from "react";
import { motion } from "motion/react";
import { useStore } from "@/app/store";
import { Banner, CopyRow } from "@/components/common";
import { Reveal, Rise } from "@/components/motion";
import { ExportDialog } from "@/components/project/ExportDialog";
import { JobLog } from "@/components/project/JobLog";
import { Pipeline } from "@/components/project/Pipeline";
import { RenderChoice } from "@/components/project/RenderChoice";
import { VideoPanel } from "@/components/project/VideoPanel";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { agentPrompt, MCP_COMMAND } from "@/lib/constants";
import { fail, notify } from "@/lib/notify";
import type { Job, ProjectRow, ProjectState, Quality } from "@/lib/types";

export function Overview({ row, state }: { row: ProjectRow; state: ProjectState }) {
  const { app, refreshApp, setProject, setWatchedJob } = useStore();
  const [shownVersion, setShownVersion] = useState<number | null>(null); // null: the current one
  const [exporting, setExporting] = useState<string | null>(null); // the step waiting for a quality
  const id = row.id;
  const busy = state.jobs.some((j) => j.state === "running");
  const voiceOff = ((state.overrides.voice ?? app.global.voice ?? app.defaults.voice) as { provider?: string } | null)?.provider === "none";
  // What "Update video" will run: only the out-of-date steps. Settings-only changes need no agent.
  const todo = (["build", "voice", "record", "render"] as const).filter((s) => state.steps[s] && state.steps[s].state !== "ok" && !(s === "voice" && voiceOff));
  const what = (s: string) => (s === "record" && state.steps.record?.from ? `record from step ${state.steps.record.from + 1}` : s);
  const shown = state.versions.find((v) => v.number === shownVersion) ?? state.versions.find((v) => v.current) ?? state.versions[0];

  // Making the video asks for the quality first; other steps run straight away.
  const start = (step: string) => (step === "render" || (step === "make" && todo.includes("render")) ? setExporting(step) : void run(step));

  const run = async (step: string) => {
    try {
      // A step's own button runs it even when up to date; "make" runs only what is out of date.
      const job = await api<Job>(`/api/projects/${id}/jobs`, "POST", { step, force: step !== "make" });
      setWatchedJob(job.id);
      setProject(await api<ProjectState>(`/api/projects/${id}`));
    } catch (err) {
      fail(err);
    }
  };

  const exportAt = async (quality: Quality) => {
    const step = exporting;
    setExporting(null);
    if (!step) return;
    try {
      if (quality !== state.settings.quality) setProject(await api<ProjectState>(`/api/projects/${id}/settings`, "PUT", { settings: { quality } }));
      await run(step);
    } catch (err) {
      fail(err);
    }
  };

  const openPreview = async () => {
    const tab = window.open("about:blank", "_blank"); // opened now: a window opened after the wait is blocked as a pop-up
    try {
      notify("Opening the preview…");
      const { url } = await api<{ url: string }>(`/api/projects/${id}/preview`, "POST");
      if (tab) tab.location.href = url;
      else window.location.assign(url);
      setProject(await api<ProjectState>(`/api/projects/${id}`));
    } catch (err) {
      tab?.close();
      fail(err);
    }
  };

  const versionAction = async (n: number, method: "POST" | "DELETE") => {
    try {
      setProject(await api<ProjectState>(`/api/projects/${id}/versions/${n}${method === "POST" ? "/restore" : ""}`, method));
      if (method === "POST") {
        setShownVersion(n);
        notify(`Restored v${n}`);
        await refreshApp();
      } else {
        if (shownVersion === n) setShownVersion(null);
        notify(`Deleted v${n}`);
      }
    } catch (err) {
      fail(err);
    }
  };

  return (
    <div className="grid min-w-0 gap-5">
      {row.missing ? <Banner bad>The folder {row.path} is gone. Move it back, or remove this project.</Banner> : null}
      {state.script ? null : (
        <Rise className="rounded-2xl p-[30px] [background:var(--gradient-violet)]">
          <h2 className="mb-[15px] text-[26px] tracking-[-0.04em]">Ask your AI agent to start on {row.name}</h2>
          <p className="mb-3 max-w-[60ch]">The agent reads your code, picks what to show and writes the script. Open Claude Code, Cursor or any agent with walklab connected in this project's folder, and paste:</p>
          <CopyRow text={agentPrompt(row)} className="mb-[15px]" />
          <p className="mb-3 text-[13px]">Not connected yet? Run this once in a terminal:</p>
          <CopyRow text={MCP_COMMAND} />
        </Rise>
      )}
      {state.script ? (
        <Banner className="flex flex-wrap items-center justify-between gap-3">
          <motion.span key={todo.join()} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {todo.length ? `Out of date: ${todo.map(what).join(", ")}. The rest is kept.` : "Everything is up to date."}
          </motion.span>
          <Button variant="default" size="sm" disabled={busy || row.missing || !todo.length} onClick={() => start("make")}>
            Update video
          </Button>
        </Banner>
      ) : null}
      <Reveal show={!!state.estimate && todo.includes("render")}>
        <RenderChoice state={state} canPreview={state.steps.record?.state !== "never" && !row.missing} onPreview={() => void openPreview()} />
      </Reveal>
      <Pipeline state={state} voiceOff={voiceOff} blocked={busy || row.missing} onRun={start} />
      <VideoPanel state={state} shown={shown} busy={busy} onShow={setShownVersion} onRestore={(n) => void versionAction(n, "POST")} onDelete={(n) => void versionAction(n, "DELETE")} />
      <JobLog state={state} />
      <ExportDialog state={state} step={exporting} onClose={() => setExporting(null)} onExport={(q) => void exportAt(q)} />
    </div>
  );
}
