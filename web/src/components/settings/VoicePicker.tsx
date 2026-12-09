// Voices to choose from, filtered by gender, type and name. Starred voices are kept in this browser and listed first.
import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { Hint } from "@/components/common";
import { Labelled, Pills } from "@/components/settings/controls";
import { Input } from "@/components/ui/input";
import { useStored } from "@/hooks/useStored";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { GENDERS } from "@/lib/constants";
import type { Voice } from "@/lib/types";
import { cn } from "@/lib/utils";

const ANY = "any";
const FAVORITES = "Favorites";

export function VoicePicker({ voices, selected, onPick }: { voices: Voice[]; selected: string; onPick: (voice: Voice) => void }) {
  const [gender, setGender] = useState("");
  const [type, setType] = useState(ANY);
  const [text, setText] = useState("");
  const [favorites, setFavorites] = useStored<string[]>("walklab.voices.favorites", []);
  const groupOf = (v: Voice): string => (favorites.includes(v.id) ? FAVORITES : v.group);
  const toggleFavorite = (id: string) => setFavorites(favorites.includes(id) ? favorites.filter((f) => f !== id) : [...favorites, id]);
  const types = [...new Set(voices.flatMap((v) => v.style?.split(" · ") ?? []))].sort();
  const query = text.toLowerCase();
  const shown = voices.filter(
    (v) =>
      (!gender || v.gender === gender) &&
      (type === ANY || !types.includes(type) || !!v.style?.split(" · ").includes(type)) &&
      (!query || v.name.toLowerCase().includes(query) || v.id.toLowerCase().includes(query)),
  );
  const groups = [...new Set(shown.map(groupOf))].sort((a, b) => Number(b === FAVORITES) - Number(a === FAVORITES));

  return (
    <div className="grid gap-3">
      <Pills label="Gender" choices={GENDERS.map(([value, label]) => ({ value, label }))} value={gender} onChange={setGender} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2">
        {types.length > 1 ? (
          <Labelled label="Type">
            <Select value={type} onValueChange={setType}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>Any type</SelectItem>
                {types.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Labelled>
        ) : null}
        <Labelled label="Name">
          <Input value={text} spellCheck={false} placeholder="Search" onChange={(e) => setText(e.target.value)} />
        </Labelled>
      </div>
      <ScrollArea className="h-80 rounded-md border border-hairline">
        <div role="radiogroup" aria-label="Voice" className="p-1">
          {shown.length ? (
            groups.map((g) => (
              <div key={g}>
                <p className="mx-2 mt-2 mb-1 text-xs font-semibold text-muted-foreground">{g}</p>
                {shown
                  .filter((v) => groupOf(v) === g)
                  .map((v) => (
                    <label key={v.id} className={cn("flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 rounded-sm p-2 text-sm [@media(hover:hover)]:hover:bg-card", v.id === selected && "bg-secondary [@media(hover:hover)]:hover:bg-secondary")}>
                      <input type="radio" name="voice-pick" className="accent-signal" checked={v.id === selected} onChange={() => onPick(v)} />
                      <span className="font-medium">{v.name}</span>
                      <span className="rounded-full border border-hairline px-2 py-px text-xs text-muted-foreground">
                        {v.gender ? `${v.gender[0].toUpperCase()}${v.gender.slice(1)}${v.genderFrom ? " (by name)" : ""}` : "Gender unknown"}
                      </span>
                      <button
                        type="button"
                        aria-pressed={favorites.includes(v.id)}
                        aria-label={`Favorite ${v.name}`}
                        title={favorites.includes(v.id) ? "Remove from favorites" : "Add to favorites"}
                        className={cn("ml-auto rounded-sm p-1 text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring [@media(hover:hover)]:hover:text-foreground", favorites.includes(v.id) && "text-signal")}
                        onClick={(e) => {
                          e.preventDefault(); // keep the click from picking the voice
                          toggleFavorite(v.id);
                        }}
                      >
                        <Star className="size-4" fill={favorites.includes(v.id) ? "currentColor" : "none"} aria-hidden />
                      </button>
                      {v.style ? <span className="basis-full pl-[22px] text-[13px] text-muted-foreground">{v.style}</span> : null}
                    </label>
                  ))}
              </div>
            ))
          ) : (
            <Hint className="p-2">No voice matches. Clear a filter.</Hint>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

const elevenLabsLists = new Map<string, Promise<Voice[]>>(); // per API key choice; the server caches too

/** The voices of the chosen ElevenLabs key, loaded once per key. */
export function ElevenLabsPicker({ keyId, selected, onPick }: { keyId: string; selected: string; onPick: (voice: Voice) => void }) {
  const [state, setState] = useState<{ voices: Voice[] } | { error: string } | null>(null);
  useEffect(() => {
    let live = true;
    setState(null);
    if (!elevenLabsLists.has(keyId)) elevenLabsLists.set(keyId, api<Voice[]>(`/api/voices/elevenlabs${keyId ? `?key=${encodeURIComponent(keyId)}` : ""}`));
    elevenLabsLists.get(keyId)?.then(
      (voices) => live && setState({ voices }),
      (err: Error) => {
        elevenLabsLists.delete(keyId); // try again next time
        if (live) setState({ error: err.message });
      },
    );
    return () => {
      live = false;
    };
  }, [keyId]);
  if (!state) return <Hint>Loading your ElevenLabs voices…</Hint>;
  if ("error" in state) return <Hint warn>{state.error}</Hint>;
  return <VoicePicker voices={state.voices} selected={selected} onPick={onPick} />;
}
