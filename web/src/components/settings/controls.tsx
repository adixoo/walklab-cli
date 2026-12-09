// Building blocks of the settings form: a field with where its value comes from, pills, and picture cards.
import { useId, type ReactNode } from "react";
import { motion } from "motion/react";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

/** A setting's heading, with (for a project) where its value comes from and a way back to the global value. */
export function Field({ title, hint, origin, onUseGlobal, children, className }: { title: string; hint?: ReactNode; origin?: "project" | "global"; onUseGlobal?: () => void; children: ReactNode; className?: string }) {
  return (
    <fieldset className={cn("min-w-0 border-t border-hairline-soft py-[15px] first:border-t-0 first:pt-0", className)}>
      <legend className="float-left mb-2 flex w-full flex-wrap items-center gap-2 p-0">
        <span className="text-sm font-semibold">{title}</span>
        {origin === "project" ? (
          <span className="inline-flex items-center gap-2 rounded-full bg-signal-soft px-[9px] py-0.5 text-xs font-medium">
            This project
            <button type="button" className="cursor-pointer text-signal" onClick={onUseGlobal}>
              Use global
            </button>
          </span>
        ) : origin === "global" ? (
          <span className="rounded-full bg-secondary px-[9px] py-0.5 text-xs font-medium text-muted-foreground">From global settings</span>
        ) : null}
      </legend>
      <div className="clear-both grid gap-3">
        {hint ? <p className="-mt-1 text-[13px] text-muted-foreground">{hint}</p> : null}
        {children}
      </div>
    </fieldset>
  );
}

export type Choice<T> = { value: T; label: ReactNode; disabled?: boolean };

/** One choice from a row of pills. Values are matched as text, so numbers and null work too. */
export function Pills<T>({ label, choices, value, onChange }: { label: string; choices: Choice<T>[]; value: T; onChange: (value: T) => void }) {
  return (
    <ToggleGroup
      type="single"
      spacing={1.5}
      aria-label={label}
      className="flex-wrap"
      value={String(value)}
      onValueChange={(v) => {
        const picked = choices.find((c) => String(c.value) === v);
        if (picked) onChange(picked.value); // clicking the chosen pill again gives "": keep the choice
      }}
    >
      {choices.map((c) => (
        <ToggleGroupItem key={String(c.value)} value={String(c.value)} disabled={c.disabled}>
          {c.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export type Card<T> = Choice<T> & { sub?: string; art: ReactNode };

/** Picture cards backed by radio inputs. */
export function Cards<T>({ label, cards, value, onChange, wide }: { label: string; cards: Card<T>[]; value: T; onChange: (value: T) => void; wide?: boolean }) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className={cn("grid gap-2", wide ? "grid-cols-[repeat(auto-fill,minmax(190px,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(112px,1fr))]")}>
      {cards.map((c) => {
        const checked = String(c.value) === String(value);
        return (
          <label key={String(c.value)} className={cn("group relative block cursor-pointer", c.disabled && "cursor-not-allowed opacity-35")}>
            <input type="radio" name={name} className="peer absolute size-px opacity-0" checked={checked} disabled={c.disabled} onChange={() => onChange(c.value)} />
            <motion.span
              whileHover={c.disabled ? undefined : { y: -2 }}
              whileTap={c.disabled ? undefined : { scale: 0.98 }}
              transition={{ duration: 0.15 }}
              className={cn(
                "flex h-full flex-col rounded-lg bg-background p-2 shadow-[0_0_0_1px_var(--hairline-soft)] transition-shadow duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-signal",
                checked && "shadow-[0_0_0_2px_var(--foreground)]",
              )}
            >
              <span className={cn("grid min-h-16 place-items-center rounded-md text-muted-foreground transition-colors duration-150", checked && "text-foreground")}>{c.art}</span>
              <span className="mx-1 mt-2 mb-0.5 text-sm font-medium">{c.label}</span>
              {c.sub ? <span className="mx-1 mb-1 text-xs text-muted-foreground">{c.sub}</span> : null}
            </motion.span>
          </label>
        );
      })}
    </div>
  );
}

/** A label above a control. */
export function Labelled({ label, children, htmlFor }: { label: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={htmlFor} className="text-[13px] font-medium text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}
