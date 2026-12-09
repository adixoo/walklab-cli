// The video of the chosen version, and the list of versions to play, restore or delete.
import { AnimatePresence, motion } from "motion/react";
import { Hint, ToneBadge } from "@/components/common";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EASE } from "@/components/motion";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { videoUrl } from "@/lib/api";
import { dateTime, megabytes } from "@/lib/format";
import type { ProjectState, VersionRow } from "@/lib/types";
import { cn } from "@/lib/utils";

const VIDEO = "block max-h-[62vh] w-full rounded-lg bg-black object-contain"; // tall 9:16 videos stay on screen

type Props = {
  state: ProjectState;
  shown: VersionRow | undefined;
  busy: boolean;
  onShow: (n: number) => void;
  onRestore: (n: number) => void;
  onDelete: (n: number) => void;
};

export function VideoPanel({ state, shown, busy, onShow, onRestore, onDelete }: Props) {
  const id = state.project.id;
  if (!shown) {
    if (!state.output) return null;
    return (
      <Card>
        <CardContent className="grid gap-3">
          <h2>Latest video</h2>
          <video controls preload="metadata" className={VIDEO} src={videoUrl(id, undefined, state.output.at)} />
          <Hint>
            {state.output.name} · {megabytes(state.output.bytes)} · in .walklab/ inside the project
          </Hint>
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <CardContent className="grid gap-[15px]">
        <h2>Version v{shown.number}</h2>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={shown.number} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18, ease: EASE }}>
            {shown.video ? <video controls preload="metadata" className={VIDEO} src={videoUrl(id, shown.number)} /> : <Hint>This version's video file is gone.</Hint>}
          </motion.div>
        </AnimatePresence>
        <ol aria-label="Versions, newest first" className="grid gap-1">
          {state.versions.map((v) => (
            <li key={v.number} className={cn("relative flex items-center gap-2 rounded-md p-1", v === shown && "bg-secondary")}>
              <button type="button" aria-pressed={v === shown} onClick={() => onShow(v.number)} className="group flex min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-2 rounded-sm p-2 text-left text-[13px] text-muted-foreground">
                <strong className="text-foreground transition-colors [@media(hover:hover)]:group-hover:text-signal">v{v.number}</strong>
                {v.current ? <ToneBadge tone="ok">current</ToneBadge> : null}
                <span className="min-w-[12ch] flex-1 [overflow-wrap:anywhere]">{v.note}</span>
                <time dateTime={new Date(v.createdAt).toISOString()} className="whitespace-nowrap">
                  {dateTime(v.createdAt)}
                </time>
              </button>
              {v.current ? null : (
                <ConfirmDialog
                  trigger={
                    <Button size="sm" disabled={busy}>
                      Restore
                    </Button>
                  }
                  title={`Restore v${v.number}?`}
                  description={'Its script and settings replace the current ones. The steps that need running again are then marked "Out of date".'}
                  action="Restore"
                  onConfirm={() => onRestore(v.number)}
                />
              )}
              <ConfirmDialog
                trigger={
                  <Button size="sm" disabled={busy} aria-label={`Delete v${v.number}`}>
                    Delete
                  </Button>
                }
                title={`Delete v${v.number}?`}
                description="Its video file is removed from disk. This cannot be undone."
                action="Delete"
                danger
                onConfirm={() => onDelete(v.number)}
              />
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
