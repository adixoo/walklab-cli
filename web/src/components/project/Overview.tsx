// A project's overview: the agent prompt until there is a script, the live preview of the video, and the output log. The steps are in the versions panel.
import { Banner, CopyRow } from "@/components/common";
import { Reveal, Rise } from "@/components/motion";
import { JobLog } from "@/components/project/JobLog";
import { RenderChoice } from "@/components/project/RenderChoice";
import { VideoPanel } from "@/components/project/VideoPanel";
import { outOfDate, useVoiceOff } from "@/hooks/useRunStep";
import { agentPrompt } from "@/lib/constants";
import type { ProjectRow, ProjectState } from "@/lib/types";

export function Overview({ row, state }: { row: ProjectRow; state: ProjectState }) {
  const todo = outOfDate(state, useVoiceOff(state));

  return (
    <div className="grid min-w-0 gap-5">
      {row.missing ? <Banner bad>The folder {row.path} is gone. Move it back, or remove this project.</Banner> : null}
      {state.script ? null : (
        <Rise className="rounded-2xl p-[30px] [background:var(--gradient-violet)]">
          <h2 className="mb-[15px] text-[26px] tracking-[-0.04em]">Ask your AI agent to start on {row.name}</h2>
          <p className="mb-3 max-w-[60ch]">The agent reads your code, picks what to show and writes the script. Open Claude Code, Codex, Cursor or any agent that can run terminal commands in this project's folder, and paste:</p>
          <CopyRow text={agentPrompt(row)} prose className="mb-[15px]" />
          <p className="text-[13px]">The agent runs walklab's commands in a terminal. Add the walklab skill to it once, and it knows the whole workflow.</p>
        </Rise>
      )}
      <Reveal show={!!state.estimate && todo.includes("render")}>
        <RenderChoice state={state} />
      </Reveal>
      <VideoPanel state={state} />
      <JobLog state={state} />
    </div>
  );
}
