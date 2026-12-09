// The five steps of making the video, each with its state and a button to run it.
import { motion } from "motion/react";
import { ToneBadge } from "@/components/common";
import { StepArt } from "@/components/illustrations";
import { Stagger, staggerItem } from "@/components/motion";
import { Button } from "@/components/ui/button";
import { PIPELINE } from "@/lib/constants";
import type { ProjectState, Tone } from "@/lib/types";
import { cn } from "@/lib/utils";

function stepState(state: ProjectState, step: string, voiceOff: boolean): [Tone, string] {
  const job = state.jobs.find((j) => j.step === step);
  if (job?.state === "running") return ["busy", "Running"];
  if (job?.state === "failed") return ["bad", "Failed"];
  if (step === "voice" && voiceOff) return ["", "Off"];
  if (step === "preview" && state.script) return ["ok", `${state.script.steps?.length ?? 0} scene${state.script.steps?.length === 1 ? "" : "s"}`];
  const status = state.steps[step]?.state;
  if (status === "stale") return ["warn", "Out of date"];
  if (status === "ok") return ["ok", "Done"];
  if (step === "render" && state.output) return ["ok", "Done"];
  if (job?.state === "done") return ["ok", "Done"];
  return ["", "Not run"];
}

const RING: Record<Tone, string> = {
  "": "",
  ok: "shadow-[inset_0_0_0_1px_var(--success-soft)]",
  busy: "shadow-[inset_0_0_0_1px_var(--signal)]",
  bad: "shadow-[inset_0_0_0_1px_var(--destructive)]",
  warn: "shadow-[inset_0_0_0_1px_var(--warning)]",
};

export function Pipeline({ state, voiceOff, blocked, onRun }: { state: ProjectState; voiceOff: boolean; blocked: boolean; onRun: (step: string) => void }) {
  return (
    <Stagger as="ol" aria-label="Steps to make the video" className="grid grid-cols-5 gap-2 max-[1100px]:grid-cols-[repeat(auto-fill,minmax(170px,1fr))]">
      {PIPELINE.map(({ step, title, what }, i) => {
        const [tone, label] = stepState(state, step, voiceOff);
        const changed = state.steps[step]?.state === "stale" && !(step === "voice" && voiceOff) ? state.steps[step].changed : [];
        const disabled = blocked || (step !== "build" && !state.script) || (step === "voice" && voiceOff);
        return (
          <motion.li
            key={step}
            variants={staggerItem}
            layout
            className={cn(
              "relative flex flex-col gap-2 rounded-lg bg-card p-[15px] text-muted-foreground transition-shadow duration-300",
              RING[tone],
              "after:absolute after:top-[31px] after:-right-2 after:h-px after:w-2 after:bg-hairline last:after:hidden max-[1100px]:after:hidden",
            )}
          >
            <span className="flex items-center justify-between gap-1.5">
              <span className="text-foreground">
                <StepArt step={step} />
              </span>
              <ToneBadge tone={tone}>{label}</ToneBadge>
            </span>
            <span className="flex items-center gap-1.5 font-semibold text-foreground">
              <span className="grid size-[18px] place-items-center rounded-full bg-secondary text-[11px]">{i + 1}</span>
              {title}
            </span>
            <span className="flex-1 text-[12.5px] leading-snug">{what}</span>
            {changed.length ? (
              <span className="text-xs leading-snug text-warning">
                Changed: {changed.slice(0, 3).join(", ")}
                {changed.length > 3 ? ` +${changed.length - 3} more` : ""}
              </span>
            ) : null}
            <Button size="sm" variant={step === "render" ? "default" : "secondary"} disabled={disabled} onClick={() => onRun(step)}>
              {step === "preview" ? "Show script" : `Run ${title.toLowerCase()}`}
            </Button>
          </motion.li>
        );
      })}
    </Stagger>
  );
}
