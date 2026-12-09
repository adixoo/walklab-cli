// Small pieces used across pages.
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { copy } from "@/lib/notify";
import type { Tone } from "@/lib/types";
import { cn } from "@/lib/utils";

export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-[30px] flex items-start justify-between gap-5 max-[810px]:flex-col">
      <div className="max-w-full min-w-0">
        <h1>{title}</h1>
        {sub ? <div className="mt-2 max-w-[60ch] text-muted-foreground">{sub}</div> : null}
      </div>
      {actions ? <div className="flex flex-none flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

/** A command or prompt with a copy button. */
/** A text with a Copy button. prose: a sentence to paste (wraps, in the body font); otherwise a one-line command in code. */
export function CopyRow({ text, prose = false, className }: { text: string; prose?: boolean; className?: string }) {
  return (
    <div className={cn("flex gap-2 bg-scrim py-1.5 pr-1.5 pl-3.5", prose ? "items-start rounded-2xl py-3 pr-3 pl-4" : "items-center rounded-full", className)}>
      {prose ? <p className="min-w-0 flex-1 text-[15px] leading-relaxed [overflow-wrap:anywhere]">{text}</p> : <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap">{text}</code>}
      <Button variant="default" size="sm" onClick={() => void copy(text)}>
        Copy
      </Button>
    </div>
  );
}

export function Dot({ tone }: { tone: Tone }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-[7px] flex-none rounded-full bg-muted-foreground",
        tone === "ok" && "bg-success",
        tone === "busy" && "animate-pulse-dot bg-signal",
        tone === "bad" && "bg-destructive",
        tone === "warn" && "bg-warning",
      )}
    />
  );
}

export const ToneBadge = ({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) => (
  <Badge variant={tone || "default"} className={className}>
    {children}
  </Badge>
);

export function Hint({ children, warn, className }: { children: ReactNode; warn?: boolean; className?: string }) {
  return <p className={cn("text-[13px] text-muted-foreground", warn && "text-warning", className)}>{children}</p>;
}

export function Banner({ children, bad, className, ...rest }: { children: ReactNode; bad?: boolean; className?: string; role?: string }) {
  return (
    <div className={cn("rounded-lg bg-card px-[15px] py-3", bad && "shadow-[inset_0_0_0_1px_var(--destructive)]", className)} {...rest}>
      {children}
    </div>
  );
}

/** A path in a rounded chip, cut with … when long. */
export const PathChip = ({ path, className }: { path: string; className?: string }) => (
  <span title={path} className={cn("inline-block max-w-full truncate rounded-full bg-card px-2.5 py-1 align-middle font-mono text-xs", className)}>
    {path}
  </span>
);

/** Shown when this browser has no access key yet, or an old one. */
export function Locked() {
  return (
    <main className="mx-auto max-w-[1200px] p-10">
      <PageHeader title="Open walklab from your terminal" sub="This page needs its access key. Run this in your app's folder and walklab opens here with it:" />
      <CopyRow text="npx walklab" className="-mt-[15px] max-w-[420px] bg-card" />
      <Hint className="mt-3">After that, this address keeps working, even after a restart.</Hint>
    </main>
  );
}
