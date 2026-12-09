// The caption font: picked from a short list of popular sans-serif Google fonts, each name shown in itself.
import { useEffect, useRef, useState } from "react";
import { Hint } from "@/components/common";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { captionFonts, previewFont, webFont } from "@/lib/fonts";
import { fail } from "@/lib/notify";

/** A family's name in its own font, loaded once the row scrolls into view. */
function FontName({ family }: { family: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [css, setCss] = useState<string>();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setCss(previewFont(family));
      seen.disconnect();
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [family]);
  return (
    <span ref={ref} className="truncate text-base" style={{ fontFamily: css }}>
      {family}
    </span>
  );
}

export function FontField({ value, onChange }: { value: string; onChange: (family: string) => void }) {
  const [fonts, setFonts] = useState<string[] | null>(null);
  useEffect(() => {
    captionFonts().then(setFonts, fail);
  }, []);

  return (
    <>
      <Select value={value} onValueChange={(family) => family !== value && onChange(family)} disabled={!fonts}>
        <SelectTrigger aria-label={`Caption font: ${value}`} className="w-full">
          <SelectValue>
            <span className="truncate text-base" style={{ fontFamily: webFont(value) }}>
              {value}
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" align="start">
          {fonts?.map((f) => (
            <SelectItem key={f} value={f}>
              <FontName family={f} />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-2xl font-semibold" style={{ fontFamily: webFont(value) }}>
        The quick brown fox clicks Add task
      </p>
      <Hint>A font is saved on this computer the first time it is used, so later videos need no internet.</Hint>
    </>
  );
}
