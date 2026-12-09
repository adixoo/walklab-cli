// Projects with their status, the add button, and the way to global settings.
import { motion } from "motion/react";
import { Plus } from "lucide-react";
import { useStore } from "@/app/store";
import { Dot } from "@/components/common";
import { SPRING } from "@/components/motion";
import { useRoute } from "@/hooks/useRoute";
import type { AppState, ProjectRow, Tone } from "@/lib/types";
import { cn } from "@/lib/utils";

const projectStatus = (p: ProjectRow, app: AppState): [Tone, string] =>
  p.missing ? ["bad", "Folder not found"] : p.running ? ["busy", `${app.steps[p.running] ?? p.running}…`] : p.hasVideo ? ["ok", "Video ready"] : p.hasScript ? ["", "Script ready"] : ["", "Waiting for a script"];

/** A sidebar link; the active one sits on a highlight that slides between links. */
function SideLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <a href={href} aria-current={active ? "page" : undefined} className="relative block rounded-md px-2 py-[9px] text-foreground no-underline transition-colors duration-150 [@media(hover:hover)]:hover:bg-card">
      {active ? <motion.span layoutId="side-active" transition={SPRING} className="absolute inset-0 rounded-md bg-card" /> : null}
      <span className="relative">{children}</span>
    </a>
  );
}

export function Sidebar() {
  const { app, serverStopped } = useStore();
  const route = useRoute();
  const active = route.page === "project" ? route.id : null;
  const busy = app.projects.filter((p) => p.running).length;
  return (
    <aside aria-label="Projects and settings" className="sticky top-0 flex h-screen flex-col gap-[15px] border-r border-hairline-soft px-3 py-5 max-[810px]:static max-[810px]:h-auto max-[810px]:border-r-0 max-[810px]:border-b">
      <div className="flex items-center gap-2 px-2 text-sm font-semibold tracking-[-0.02em]">
        <span aria-hidden="true" className="size-[22px] rounded-sm [background:var(--gradient-magenta)]" />
        walklab
      </div>
      <div className="flex items-center justify-between px-2">
        <span className="text-[13px] font-medium text-muted-foreground">Projects</span>
        <a href="#/new" aria-label="Add a project" title="Add a project" className="grid size-7 place-items-center rounded-full bg-secondary text-foreground transition-transform duration-150 active:scale-90">
          <Plus className="size-4" />
        </a>
      </div>
      <nav aria-label="Projects" className="min-h-0 flex-1 overflow-y-auto max-[810px]:max-h-[40vh]">
        {app.projects.length ? (
          <ul className="grid gap-0.5">
            {app.projects.map((p) => {
              const [tone, label] = projectStatus(p, app);
              return (
                <li key={p.id}>
                  <SideLink href={`#/project/${p.id}`} active={p.id === active}>
                    <span className="block truncate text-sm font-medium">{p.name}</span>
                    <span className="mt-[3px] flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Dot tone={tone} />
                      {label}
                    </span>
                  </SideLink>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-2 text-[13px] text-muted-foreground">No projects yet.</p>
        )}
      </nav>
      <div className="grid gap-2 border-t border-hairline-soft pt-3">
        <SideLink href="#/settings" active={route.page === "settings"}>
          Settings
        </SideLink>
        <span role="status" className={cn("px-2 text-xs text-muted-foreground", serverStopped && "text-destructive")}>
          {serverStopped ? "Server stopped" : busy ? `${busy} running` : `v${app.version}`}
        </span>
      </div>
    </aside>
  );
}
