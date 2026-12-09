// A version's script, read-only: the intro, every scene with what it does and says, and the outro.
import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { Scene, VersionDetail } from "@/lib/types";

/** What a scene acts on: the page it opens, the element it clicks or types into, the key it presses. */
const targetOf = (s: Scene): string | null => [s.url, s.target, s.key, s.text ? `"${s.text}"` : null].filter(Boolean).join(" ") || null;

function Card({ label, children }: { label: string; children: ReactNode }) {
  return (
    <li className="flex gap-3 rounded-md bg-card p-3">
      <span className="w-12 flex-none pt-px text-xs text-muted-foreground tabular-nums">{label}</span>
      <div className="grid min-w-0 flex-1 gap-1">{children}</div>
    </li>
  );
}

export function ScriptDialog({ title, detail, trigger }: { title: string; detail: VersionDetail; trigger: ReactNode }) {
  const scenes = detail.scenes.length;
  return (
    <Dialog>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[85vh] grid-rows-[auto_minmax(0,1fr)] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {scenes} scene{scenes === 1 ? "" : "s"}
            {detail.app ? ` of ${detail.app}` : ""}
            {detail.url ? `, starting at ${detail.url}` : ""}
          </DialogDescription>
        </DialogHeader>
        <ol aria-label="Script" className="grid content-start gap-1.5 overflow-y-auto pr-1">
          {detail.intro ? (
            <Card label="Intro">
              <p>{detail.intro}</p>
            </Card>
          ) : null}
          {detail.scenes.map((s, i) => {
            const target = targetOf(s);
            return (
              <Card key={i} label={String(i + 1)}>
                <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 font-mono text-xs text-muted-foreground">
                  <span className="text-signal">{s.action}</span>
                  {target ? <span className="min-w-0 [overflow-wrap:anywhere]">{target}</span> : null}
                </p>
                {s.subtitle ? <p className="[overflow-wrap:anywhere]">{s.subtitle}</p> : null}
                {s.callout ? <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">Callout: {s.callout}</p> : null}
              </Card>
            );
          })}
          {detail.outro ? (
            <Card label="Outro">
              <p>{detail.outro}</p>
            </Card>
          ) : null}
        </ol>
      </DialogContent>
    </Dialog>
  );
}
