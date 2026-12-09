// Video settings, for every project (global) or for one project, whose own values override the global ones.
import { useState, type ReactNode } from "react";
import { useStore } from "@/app/store";
import { Hint } from "@/components/common";
import { AspectArt, CaptionArt, FrameArt, ZoomArt } from "@/components/illustrations";
import { Card as Panel, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Cards, Field, Labelled, Pills } from "@/components/settings/controls";
import { FontField } from "@/components/settings/FontField";
import { ElevenLabsPicker, VoicePicker } from "@/components/settings/VoicePicker";
import { api } from "@/lib/api";
import { ASPECTS, CAPTION_SIZES, CAPTION_SPOTS, DEFAULT_BRAND, DEFAULT_VOICE, FRAME_LABELS, LENGTH_RANGE, LENGTHS, SAMPLE, SARVAM_LANGS, VOICES, ZOOMS } from "@/lib/constants";
import { webFont } from "@/lib/fonts";
import { fail, notify } from "@/lib/notify";
import { backdropCss, captionCss } from "@/lib/preview";
import type { AppState, MusicSetting, ProjectState, Settings, Voice, VoiceSetting } from "@/lib/types";

export type Scope = { kind: "global" } | { kind: "project"; id: number; overrides: Settings; brand: string };

const IN_USE = "in-use";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Panel>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Panel>
  );
}

export function SettingsForm({ scope }: { scope: Scope }) {
  const { app, setApp, refreshApp, setProject } = useStore();
  const [showOwnMusic, setShowOwnMusic] = useState(false);
  const overrides = scope.kind === "project" ? scope.overrides : {};
  const value = <T,>(k: string): T => (k in overrides ? overrides[k] : (app.global[k] ?? app.defaults[k])) as T;
  const brand = scope.kind === "project" ? scope.brand : DEFAULT_BRAND;

  async function save(patch: Settings) {
    try {
      if (scope.kind === "project") {
        setProject(await api<ProjectState>(`/api/projects/${scope.id}/settings`, "PUT", { settings: patch }));
        await refreshApp(); // the override count in the sidebar and tabs
      } else setApp(await api<AppState>("/api/settings", "PUT", { settings: patch }));
      notify(scope.kind === "project" ? "Saved for this project" : "Saved for all projects");
    } catch (err) {
      fail(err);
    }
  }

  /** Field props: where the value comes from, and going back to the global one. */
  const from = (...keys: string[]) =>
    scope.kind === "project"
      ? { origin: keys.some((k) => k in overrides) ? ("project" as const) : ("global" as const), onUseGlobal: () => void save(Object.fromEntries(keys.map((k) => [k, null]))) }
      : {};

  const captionsOn = value<string>("captions") !== "off";
  const captionSize = value<number>("captionSize") ?? 1;
  const captionFont = value<string>("captionFont") ?? "Inter";
  const captionFamily = webFont(captionFont);
  const aspect = value<string>("aspect");
  const frames = app.frames[aspect] ?? [];
  const bgStyle = (id: string) => app.registry.backgrounds.find((b) => b.id === id)?.style ?? {};
  const voice = value<VoiceSetting | null>("voice") ?? { provider: "none" };
  const music = value<MusicSetting | null>("music");
  const tracks = app.registry.music;
  const ownFile = !!music && !tracks.some((t) => t.id === music.file);
  const volume = Math.round((music?.volume ?? 0.15) * 100);
  const voiceKeys = app.keys.find((p) => p.id === voice.provider);
  const hasKey = !!voiceKeys && (voiceKeys.keys.length > 0 || !!voiceKeys.envHint);
  const language = voice.language ?? "en-IN";
  const chosen = voice.voice ?? DEFAULT_VOICE[voice.provider] ?? "";
  const pickVoice = (v: Voice) => void save({ voice: { ...voice, voice: v.id, model: v.model ?? undefined } });

  return (
    <div className="grid min-w-0 gap-5">
      <Section title="Format">
        <Field title="Where it goes" hint="The shape of the video. Tall videos record your app at phone width." {...from("aspect")}>
          <Cards
            label="Where it goes"
            cards={Object.entries(ASPECTS).map(([v, sub]) => ({ value: v, label: v, sub, art: <AspectArt aspect={v} /> }))}
            value={aspect}
            onChange={(v) => void save({ aspect: v, ...((app.frames[v] ?? []).includes(value("frame")) ? {} : { frame: "browser" }) })}
          />
        </Field>
        <Field title="Frame" hint="What surrounds your app on screen." {...from("frame")}>
          <Cards
            label="Frame"
            cards={Object.entries(FRAME_LABELS).map(([v, label]) => ({ value: v, label, art: <FrameArt frame={v} />, disabled: !frames.includes(v) }))}
            value={value<string>("frame")}
            onChange={(v) => void save({ frame: v })}
          />
          {frames.length < 5 ? <Hint>Laptop and desktop frames are only for 16:9.</Hint> : null}
        </Field>
        <Field title="Auto zoom" hint="The camera pushes in on whatever is clicked or pointed at, then pulls back." {...from("zoom")}>
          <Cards label="Auto zoom" cards={Object.entries(ZOOMS).map(([v, label]) => ({ value: v, label, art: <ZoomArt zoom={v} /> }))} value={value<string>("zoom")} onChange={(v) => void save({ zoom: v })} />
        </Field>
        <Field title="Length" hint={`Auto fits the script. A limit makes the agent cut lines until it fits. Your own limit can be ${LENGTH_RANGE.min} to ${LENGTH_RANGE.max} seconds.`} {...from("maxSeconds")}>
          <div className="flex flex-wrap items-center gap-1.5">
            <Pills label="Length" choices={LENGTHS.map(([v, label]) => ({ value: v, label }))} value={value<number | null>("maxSeconds")} onChange={(v) => void save({ maxSeconds: v })} />
            <CustomLength key={String(value("maxSeconds"))} value={value<number | null>("maxSeconds")} onCommit={(v) => void save({ maxSeconds: v })} />
          </div>
        </Field>
        <Field title="Smoothness" {...from("fps")}>
          <Pills label="Smoothness" choices={[{ value: 30, label: "30 fps" }, { value: 60, label: "60 fps" }]} value={value<number>("fps")} onChange={(v) => void save({ fps: v })} />
        </Field>
      </Section>

      <Section title="Look">
        <Field title="Captions" hint="Each line the voice says, written on screen." {...from("captions")}>
          <Cards label="Captions" cards={Object.entries(CAPTION_SPOTS).map(([v, label]) => ({ value: v, label, art: <CaptionArt position={v} /> }))} value={value<string>("captions")} onChange={(v) => void save({ captions: v })} />
        </Field>
        {captionsOn ? (
          <>
          <Field title="Caption style" {...from("captionStyle")}>
            <Cards
              label="Caption style"
              wide
              cards={app.registry.captions.map((c) => ({
                value: c.id,
                label: c.label,
                sub: c.description,
                art: (
                  <span className="relative flex aspect-[16/10] w-full items-end justify-center overflow-hidden rounded-md p-2.5" style={{ background: backdropCss(bgStyle(value("background")), brand) }}>
                    <MockScreen />
                    <span className="relative max-w-[92%] text-center leading-tight" style={{ ...captionCss(c.style, brand, 0.32 * captionSize), fontFamily: captionFamily }}>
                      {c.style.uppercase ? SAMPLE.toUpperCase() : SAMPLE}
                    </span>
                  </span>
                ),
              }))}
              value={value<string>("captionStyle")}
              onChange={(v) => void save({ captionStyle: v })}
            />
          </Field>
          <Field title="Caption size" {...from("captionSize")}>
            <Pills label="Caption size" choices={CAPTION_SIZES.map(([v, label]) => ({ value: v, label }))} value={captionSize} onChange={(v) => void save({ captionSize: v })} />
          </Field>
          <Field title="Caption font" hint="A popular sans-serif Google font. The title cards keep their own font." {...from("captionFont")}>
            <FontField value={captionFont} onChange={(f) => void save({ captionFont: f })} />
          </Field>
          </>
        ) : null}
        <Field title="Background" hint="Behind the title cards and around the frame. It takes your app's colour." {...from("background")}>
          <Cards
            label="Background"
            wide
            cards={app.registry.backgrounds.map((b) => ({
              value: b.id,
              label: b.label,
              sub: b.description,
              art: (
                <span className="relative flex aspect-[16/10] w-full overflow-hidden rounded-md" style={{ background: backdropCss(b.style, brand) }}>
                  <MockScreen />
                </span>
              ),
            }))}
            value={value<string>("background")}
            onChange={(v) => void save({ background: v })}
          />
        </Field>
      </Section>

      <Section title="Sound">
        <Field title="Voice" hint="Reads every caption aloud." {...from("voice")}>
          <Pills
            label="Voice"
            choices={VOICES.map(([v, label]) => ({ value: v, label }))}
            value={voice.provider}
            onChange={(p) => void save({ voice: p === "none" ? { provider: "none" } : { provider: p, ...(p === "piper" ? { voice: "en_US-lessac-medium" } : {}) } })}
          />
          {voice.provider === "sarvam" ? (
            <Labelled label="Language">
              <Select
                value={language}
                onValueChange={(next) => {
                  const picked = app.registry.voices.sarvam.find((v) => v.id === chosen);
                  // A Bulbul v4 voice speaks one language; switching away from it goes back to the default voice.
                  const keeps = !picked?.languages || picked.languages.includes(next);
                  void save({ voice: { ...voice, language: next, ...(keeps ? {} : { voice: undefined, model: undefined }) } });
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SARVAM_LANGS.map((l) => (
                    <SelectItem key={l} value={l}>
                      {l}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Labelled>
          ) : null}
          {voice.provider === "sarvam" ? (
            <VoicePicker voices={app.registry.voices.sarvam.filter((v) => !v.languages || v.languages.includes(language))} selected={chosen} onPick={pickVoice} />
          ) : voice.provider === "piper" ? (
            <VoicePicker voices={app.registry.voices.piper} selected={chosen} onPick={pickVoice} />
          ) : voice.provider === "elevenlabs" && hasKey ? (
            <ElevenLabsPicker keyId={voice.key ?? ""} selected={chosen} onPick={pickVoice} />
          ) : null}
          {voice.provider === "none" || voice.provider === "sarvam" ? null : (
            <Labelled label={voice.provider === "piper" ? "Or a voice model file" : "Or paste a voice ID"}>
              <CommitInput key={voice.voice ?? ""} initial={voice.voice ?? ""} onCommit={(v) => void save({ voice: { ...voice, voice: v || undefined, model: undefined } })} />
            </Labelled>
          )}
          {voiceKeys && voiceKeys.keys.length > 1 ? (
            <Labelled label="API key">
              <Select value={voice.key ?? IN_USE} onValueChange={(k) => void save({ voice: { ...voice, key: k === IN_USE ? undefined : k } })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={IN_USE}>The one in use ({voiceKeys.keys.find((k) => k.active)?.label})</SelectItem>
                  {voiceKeys.keys.map((k) => (
                    <SelectItem key={k.id} value={k.id}>
                      {k.label} · {k.hint}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Labelled>
          ) : null}
          {voiceKeys && !voiceKeys.keys.length && !voiceKeys.envHint ? (
            <Hint warn>
              Needs your {voiceKeys.label} key. <a href="#/settings">Add it in Settings</a>
            </Hint>
          ) : null}
          {voice.provider === "piper" ? <Hint>Piper runs on this computer. Install it once with: pip install piper-tts, then get this voice with: python -m piper.download_voices {chosen}</Hint> : null}
        </Field>
        <Field title="Music" hint="Plays under the whole video and dips while the voice speaks." {...from("music")}>
          <Pills
            label="Music"
            choices={[{ value: "none", label: "No music" }, ...tracks.map((t) => ({ value: t.id, label: t.label })), { value: "own", label: "My own file" }]}
            value={!music ? (showOwnMusic ? "own" : "none") : ownFile ? "own" : music.file}
            onChange={(v) => {
              setShowOwnMusic(v === "own");
              if (v === "none") void save({ music: null });
              else if (v !== "own") void save({ music: { file: v, volume: volume / 100 } });
            }}
          />
          {ownFile || showOwnMusic ? (
            <Labelled label="File: a path inside the project, or a full path">
              <CommitInput
                key={ownFile ? music?.file : ""}
                initial={ownFile ? (music?.file ?? "") : ""}
                placeholder="assets/music/calm.mp3"
                onCommit={(raw) => {
                  const file = raw.replace(/^"(.*)"$/, "$1"); // Windows "Copy as path" adds quotes
                  void save({ music: file ? { file, volume: volume / 100 } : null });
                }}
              />
            </Labelled>
          ) : null}
          {music ? (
            <Labelled label={`Volume ${volume}%`}>
              <Slider key={volume} defaultValue={[volume]} min={5} max={60} step={1} aria-label="Music volume" onValueCommit={([v]) => void save({ music: { ...music, volume: v / 100 } })} />
            </Labelled>
          ) : null}
        </Field>
      </Section>
    </div>
  );
}

/** The light page inside a preview tile. */
const MockScreen = () => (
  <span aria-hidden="true" className="absolute inset-[18%_14%_22%] rounded-sm bg-white/92 shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
    <span className="absolute top-[18%] right-[40%] left-[8%] h-[10%] rounded-[3px] bg-[#d9dde3] shadow-[0_14px_0_-1px_#eceef1,0_26px_0_-1px_#eceef1]" />
  </span>
);

/** A length limit of your own, in seconds, saved when you leave the box or press Enter. Out-of-range values snap to the nearest limit. */
function CustomLength({ value, onCommit }: { value: number | null; onCommit: (seconds: number) => void }) {
  const initial = value === null || LENGTHS.some(([v]) => v === value) ? "" : String(value);
  const [text, setText] = useState(initial);
  const commit = () => {
    const n = Math.round(Number(text));
    if (!text.trim() || !Number.isFinite(n)) return setText(initial);
    const seconds = Math.min(LENGTH_RANGE.max, Math.max(LENGTH_RANGE.min, n));
    setText(String(seconds));
    if (seconds !== value) onCommit(seconds);
  };
  return (
    <InputGroup className="h-10 w-32 rounded-full">
      <InputGroupInput
        type="number"
        inputMode="numeric"
        min={LENGTH_RANGE.min}
        max={LENGTH_RANGE.max}
        step={1}
        placeholder="Custom"
        aria-label={`Custom length in seconds, ${LENGTH_RANGE.min} to ${LENGTH_RANGE.max}`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        className="pl-4"
      />
      <InputGroupAddon align="inline-end" className="pr-4">
        s
      </InputGroupAddon>
    </InputGroup>
  );
}

/** A text box saved when you leave it or press Enter. */
function CommitInput({ initial, placeholder, onCommit }: { initial: string; placeholder?: string; onCommit: (value: string) => void }) {
  const [text, setText] = useState(initial);
  const commit = () => text.trim() !== initial && onCommit(text.trim());
  return <Input value={text} placeholder={placeholder} spellCheck={false} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />;
}
