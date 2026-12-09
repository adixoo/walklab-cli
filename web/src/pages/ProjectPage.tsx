// One project: its name and folder, export, rename and remove, and the Overview and Video settings tabs.
import { useState, type FormEvent, type ReactNode } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { useStore } from "@/app/store";
import { PageHeader, PathChip } from "@/components/common";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SPRING } from "@/components/motion";
import { ExportButton } from "@/components/project/ExportButton";
import { Overview } from "@/components/project/Overview";
import { LivePreview } from "@/components/settings/LivePreview";
import { SettingsForm } from "@/components/settings/SettingsForm";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { go, type ProjectTab } from "@/hooks/useRoute";
import { api } from "@/lib/api";
import { DEFAULT_BRAND } from "@/lib/constants";
import { megabytes } from "@/lib/format";
import { fail, notify } from "@/lib/notify";
import type { ProjectRow } from "@/lib/types";
import { cn } from "@/lib/utils";

function TabLink({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <a href={href} aria-current={active ? "page" : undefined} className={cn("relative inline-flex items-center gap-1.5 py-2.5 text-sm font-medium no-underline transition-colors duration-150", active ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
      {children}
      {active ? <motion.span layoutId="project-tab" transition={SPRING} className="absolute inset-x-0 -bottom-px h-0.5 bg-foreground" /> : null}
    </a>
  );
}

function RenameDialog({ row }: { row: ProjectRow }) {
  const { refreshApp } = useStore();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(row.name);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next = name.trim();
    if (!next || next === row.name) return setOpen(false);
    try {
      await api(`/api/projects/${row.id}`, "PATCH", { name: next });
      await refreshApp();
      setOpen(false);
    } catch (err) {
      fail(err);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => (setOpen(o), setName(row.name))}>
      <DialogTrigger asChild>
        <Button>
          <Pencil data-icon="inline-start" aria-hidden />
          Rename
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Rename project</DialogTitle>
          </DialogHeader>
          <Input aria-label="Project name" value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} />
          <DialogFooter>
            <Button type="submit" variant="default">
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ProjectPage({ id, tab }: { id: number; tab: ProjectTab }) {
  const { app, project, projectMissing, refreshApp } = useStore();
  const row = app.projects.find((p) => p.id === id);
  if (!row || projectMissing) {
    return (
      <PageHeader
        title="Project not found"
        sub="It may have been removed."
        actions={
          <Button asChild>
            <a href="#/new">Add a project</a>
          </Button>
        }
      />
    );
  }
  if (!project) return null; // loading; it takes a moment

  const now = project.versions.find((v) => v.current);
  const latest = project.versions[0];
  const files = project.files;
  const remove = async () => {
    try {
      await api(`/api/projects/${id}`, "DELETE");
      notify("Project removed");
      await refreshApp();
      go("#/");
    } catch (err) {
      fail(err);
    }
  };

  return (
    <>
      <PageHeader
        title={row.name}
        sub={
          <span className="inline-flex max-w-full flex-wrap items-center gap-2">
            {now ? (
              <span title="The script and settings match this version" className="rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-foreground">
                v{now.number}
              </span>
            ) : latest ? (
              <span title="The script or settings changed since the last render" className="rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-warning">
                v{latest.number} + changes
              </span>
            ) : null}
            <PathChip path={row.path} />
          </span>
        }
        actions={
          <>
            <ExportButton state={project} blocked={row.missing} />
            <RenameDialog row={row} />
            <ConfirmDialog
              trigger={
                <Button>
                  <Trash2 data-icon="inline-start" aria-hidden />
                  Remove
                </Button>
              }
              title={`Remove "${row.name}" from walklab?`}
              description={
                <>
                  <p>
                    {files.bytes
                      ? `This deletes its walklab files from disk: the script, recordings and ${files.videos} video${files.videos === 1 ? "" : "s"} (${megabytes(files.bytes)}) in .walklab, and its settings and versions.`
                      : "Its settings and versions are deleted."}{" "}
                    Your app's own code is not touched.
                  </p>
                  <p>This cannot be undone.</p>
                </>
              }
              action="Remove"
              danger
              onConfirm={() => void remove()}
            />
          </>
        }
      />
      <nav aria-label="Project sections" className="mb-[30px] flex gap-5 border-b border-hairline">
        <TabLink href={`#/project/${id}`} active={tab === "overview"}>
          Overview
        </TabLink>
        <TabLink href={`#/project/${id}/settings`} active={tab === "settings"}>
          Video settings
          {row.overrides ? (
            <span title="Settings changed for this project" className="min-w-[18px] rounded-full bg-signal px-1.5 py-px text-center text-[11px] text-foreground">
              {row.overrides}
            </span>
          ) : null}
        </TabLink>
      </nav>
      {tab === "settings" ? (
        <div className="grid grid-cols-[minmax(0,1fr)_420px] items-start gap-5 @max-[860px]:grid-cols-1">
          <div className="grid min-w-0 gap-5">
            <p className="text-muted-foreground">
              Changes here apply only to this project. Anything you leave alone follows <a href="#/settings">global settings</a>.
            </p>
            <SettingsForm scope={{ kind: "project", id, overrides: project.overrides, brand: project.script?.app?.color ?? DEFAULT_BRAND }} />
          </div>
          <div className="sticky top-5 @max-[860px]:static @max-[860px]:order-first">
            <LivePreview
              settings={project.settings}
              brand={project.script?.app?.color ?? DEFAULT_BRAND}
              // The browser frame shows the address, the app window the app's name, as in the video.
              title={project.settings.frame === "app" ? (project.script?.app?.name ?? row.name) : (project.script?.app?.link ?? project.script?.url?.replace(/^\w+:\/\/\/?/, "") ?? "")}
              caption={project.look.caption}
            />
          </div>
        </div>
      ) : (
        <Overview row={row} state={project} />
      )}
    </>
  );
}
