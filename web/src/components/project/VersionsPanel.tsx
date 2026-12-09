// The project's versions in a panel beside the page: what each was made from (build, script, voice, recording), with its
// video, restore and delete, and the state of the steps that make the next one. It can be hidden and dragged wider; both are kept in this browser.
import { useEffect, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ChevronDown, PanelRightClose, PanelRightOpen } from "lucide-react";
import { useStore } from "@/app/store";
import { Hint, ToneBadge } from "@/components/common";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ScriptDialog } from "@/components/project/ScriptDialog";
import { Button } from "@/components/ui/button";
import { stepState, useVoiceOff } from "@/hooks/useRunStep";
import { api } from "@/lib/api";
import { FRAME_LABELS, VERSIONS_PANEL, VOICES } from "@/lib/constants";
import { dateTime } from "@/lib/format";
import { fail, notify } from "@/lib/notify";
import type { ProjectState, VersionDetail } from "@/lib/types";
import { cn } from "@/lib/utils";

const clamp = (w: number): number => Math.min(VERSIONS_PANEL.max, Math.max(VERSIONS_PANEL.min, Math.round(w)));

/** A value kept in localStorage, falling back when it is missing or unreadable. */
function useStored<T>(key: string, fallback: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key);
      return saved === null ? fallback : (JSON.parse(saved) as T);
    } catch {
      return fallback;
    }
  });
  useEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value]);
  return [value, setValue];
}

/** The panel's left edge: drag it, or focus it and use the arrow keys, to change the width. Double-click resets it. */
function Resizer({ width, onWidth }: { width: number; onWidth: (w: number) => void }) {
  const start = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault(); // no text selection while dragging
    const el = e.currentTarget;
    const [x0, w0] = [e.clientX, width];
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => onWidth(clamp(w0 + x0 - ev.clientX)); // the panel is on the right: dragging left widens it
    const end = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };
  const keys = (e: KeyboardEvent) => {
    const next = { ArrowLeft: width + VERSIONS_PANEL.step, ArrowRight: width - VERSIONS_PANEL.step, Home: VERSIONS_PANEL.min, End: VERSIONS_PANEL.max }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    onWidth(clamp(next));
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Versions panel width"
      aria-valuenow={width}
      aria-valuemin={VERSIONS_PANEL.min}
      aria-valuemax={VERSIONS_PANEL.max}
      tabIndex={0}
      onPointerDown={start}
      onKeyDown={keys}
      onDoubleClick={() => onWidth(VERSIONS_PANEL.width)}
      className="group absolute inset-y-0 -left-1.5 z-10 w-3 cursor-col-resize touch-none outline-none max-[810px]:hidden"
    >
      <span className="absolute inset-y-0 left-1.5 w-px bg-hairline-soft transition-colors duration-150 group-focus-visible:bg-signal group-active:bg-signal [@media(hover:hover)]:group-hover:bg-signal" />
    </div>
  );
}

const voiceLabel = (voice: VersionDetail["voice"]): string => {
  if (!voice) return "Off";
  const provider = VOICES.find(([id]) => id === voice.provider)?.[1].split(" · ")[0] ?? voice.provider ?? "";
  return [provider, voice.voice, voice.language].filter(Boolean).join(" · ");
};

/** The steps that make the next version: each one's state. Given only where they apply. */
type Controls = { state: ProjectState; voiceOff: boolean };

function Row({ label, step, c, children }: { label: string; step?: string; c?: Controls; children: ReactNode }) {
  const badge = c && step ? stepState(c.state, step, c.voiceOff) : null;
  const controlled = !!badge;
  const status = step ? c?.state.steps[step] : undefined;
  const changed = status?.state === "stale" && !(step === "voice" && c?.voiceOff) ? status.changed : [];
  return (
    <>
      <dt className={cn("text-muted-foreground", controlled && "pt-1.5")}>{label}</dt>
      <dd className="grid min-w-0 gap-1.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className={cn("grid min-w-0 flex-1 justify-items-start gap-2 [overflow-wrap:anywhere]", controlled && "pt-1.5")}>{children}</div>
          {badge ? <ToneBadge tone={badge[0]} className="flex-none">{badge[1]}</ToneBadge> : null}
        </div>
        {changed.length ? (
          <Hint warn className="text-xs">
            Changed: {changed.slice(0, 3).join(", ")}
            {changed.length > 3 ? ` +${changed.length - 3} more` : ""}
          </Hint>
        ) : null}
      </dd>
    </>
  );
}

/** What a version (or the next one) is made from: build, script, voice and recording, with the step controls when given. */
function Detail({ title, d, c, current }: { title: string; d: VersionDetail; c?: Controls; current: boolean }) {
  const scenes = d.scenes.length;
  return (
    <dl className="grid grid-cols-[56px_minmax(0,1fr)] gap-x-3 gap-y-3 px-3 pt-1 pb-3 text-[13px]">
      <Row label="Build" step="build" c={c}>
        <span>
          {d.app ?? "Your app"}
          {d.url ? <span className="block font-mono text-xs text-muted-foreground">{d.url}</span> : null}
        </span>
      </Row>
      <Row label="Script">
        <ScriptDialog
          title={`Script of ${title}`}
          detail={d}
          trigger={
            <button type="button" className="cursor-pointer rounded-sm text-left text-foreground underline-offset-[3px] [@media(hover:hover)]:hover:underline">
              {scenes} scene{scenes === 1 ? "" : "s"} <span className="text-muted-foreground">· view script</span>
            </button>
          }
        />
      </Row>
      <Row label="Voice" step="voice" c={c}>
        <span>{voiceLabel(d.voice)}</span>
        {d.voice && !d.voiceOnDisk && !c ? <Hint className="text-xs">Its clips were made again since.</Hint> : null}
      </Row>
      <Row label="Record" step="record" c={c}>
        <span>{[d.aspect, d.frame ? (FRAME_LABELS[d.frame] ?? d.frame) : null].filter(Boolean).join(" · ") || "—"}</span>
        {c || current ? null : <Hint className="text-xs">{d.recordingOnDisk ? "Restore it to preview it." : "Recorded again since. Restore it and record to preview it."}</Hint>}
      </Row>
      {c ? (
        <Row label="Render" step="render" c={c}>
          <span>Intro, captions, sound and outro</span>
        </Row>
      ) : null}
    </dl>
  );
}

function VersionList({ state }: { state: ProjectState }) {
  const { shownVersion, setShownVersion, setProject, refreshApp } = useStore();
  const voiceOff = useVoiceOff(state);
  const id = state.project.id;
  const busy = state.jobs.some((j) => j.state === "running");
  const controls: Controls = { state, voiceOff };
  const current = state.versions.find((v) => v.current);
  const shown = state.versions.find((v) => v.number === shownVersion) ?? current ?? state.versions[0];
  const [closed, setClosed] = useState<number | null>(null); // the shown version, when its details are folded away
  const toggle = (n: number, open: boolean) => {
    if (open) return setClosed(n);
    setShownVersion(n);
    setClosed(null);
  };

  const act = async (n: number, method: "POST" | "DELETE") => {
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

  // The script or settings changed since the last render: the steps act on what comes next, shown above the versions.
  const upcoming = !current && state.next ? state.next : null;
  return (
    <>
      {upcoming ? (
        <section aria-label="Next version" className="mx-2 mb-2 rounded-md bg-card shadow-[inset_0_0_0_1px_var(--warning)]">
          <h3 className="flex flex-wrap items-center gap-2 p-3 text-[13px]">
            <strong>Next version</strong>
            <ToneBadge tone="warn">not rendered</ToneBadge>
          </h3>
          <Detail title="the next version" d={upcoming} c={controls} current />
        </section>
      ) : null}
      {state.versions.length ? (
        <ol aria-label="Versions, newest first" className="grid gap-1 px-2">
          {state.versions.map((v) => {
            const open = v === shown && closed !== v.number;
            return (
              <li key={v.number} className={cn("rounded-md transition-colors duration-150", v === shown && "bg-card")}>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => toggle(v.number, open)}
                  className="group flex w-full cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 rounded-md p-3 text-left text-[13px] text-muted-foreground"
                >
                  <strong className="text-foreground transition-colors duration-150 [@media(hover:hover)]:group-hover:text-signal">v{v.number}</strong>
                  {v.current ? <ToneBadge tone="ok">current</ToneBadge> : null}
                  {v.video ? null : <ToneBadge tone="warn">no video</ToneBadge>}
                  <time dateTime={new Date(v.createdAt).toISOString()} className="ml-auto text-xs whitespace-nowrap">
                    {dateTime(v.createdAt)}
                  </time>
                  <ChevronDown aria-hidden="true" className={cn("size-4 flex-none transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")} />
                  <span className="w-full [overflow-wrap:anywhere]">{v.note}</span>
                </button>
                {open ? (
                  <>
                    <Detail title={`v${v.number}`} d={v.detail} c={v.current ? controls : undefined} current={v.current} />
                    <div className="flex gap-2 px-3 pb-3">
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
                          onConfirm={() => void act(v.number, "POST")}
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
                        onConfirm={() => void act(v.number, "DELETE")}
                      />
                    </div>
                  </>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : upcoming ? null : (
        <Hint className="px-4">No versions yet. Each render saves one.</Hint>
      )}
    </>
  );
}

const ASIDE = "sticky top-0 h-screen border-l border-hairline-soft max-[810px]:static max-[810px]:h-auto max-[810px]:border-t max-[810px]:border-l-0";

export function VersionsPanel() {
  const { project } = useStore();
  const [open, setOpen] = useStored("walklab.versions.open", true);
  const [width, setWidth] = useStored("walklab.versions.width", VERSIONS_PANEL.width);
  if (!project) return null;
  const count = project.versions.length;

  if (!open) {
    return (
      <aside aria-label="Versions" className={cn(ASIDE, "flex w-14 flex-col items-center gap-2 py-5 max-[810px]:w-auto max-[810px]:flex-row max-[810px]:px-[15px]")}>
        <Button size="icon" aria-expanded={false} aria-label="Show versions" title="Show versions" onClick={() => setOpen(true)} className="size-9">
          <PanelRightOpen className="size-4" />
        </Button>
        <span className="text-xs text-muted-foreground tabular-nums" title={`${count} version${count === 1 ? "" : "s"}`}>
          {count}
        </span>
      </aside>
    );
  }
  return (
    <aside aria-label="Versions" style={{ width: clamp(width) }} className={cn(ASIDE, "flex flex-col max-[810px]:w-auto!")}>
      <Resizer width={clamp(width)} onWidth={setWidth} />
      <header className="flex items-center justify-between gap-2 px-4 pt-5 pb-3">
        <h2 className="flex items-center gap-2 text-base">
          Versions <span className="rounded-full bg-secondary px-2 py-px text-xs text-muted-foreground tabular-nums">{count}</span>
        </h2>
        <Button size="icon" aria-expanded aria-label="Hide versions" title="Hide versions" onClick={() => setOpen(false)} className="size-9">
          <PanelRightClose className="size-4" />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto pb-5">
        <VersionList state={project} />
      </div>
    </aside>
  );
}
