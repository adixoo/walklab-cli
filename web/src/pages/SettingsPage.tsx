// Global settings: video settings for every project, the recording browser, and API keys.
import { useState, type FormEvent } from "react";
import { useStore } from "@/app/store";
import { Hint, PageHeader, ToneBadge } from "@/components/common";
import { LivePreview } from "@/components/settings/LivePreview";
import { SettingsForm } from "@/components/settings/SettingsForm";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { DEFAULT_BRAND } from "@/lib/constants";
import { fail, notify } from "@/lib/notify";
import type { AppState, ProviderKeys } from "@/lib/types";

/** A list row with a radio, a name and a line under it. */
function Choice({ id, name, checked, disabled, onChange, title, sub, children }: { id: string; name: string; checked: boolean; disabled?: boolean; onChange: () => void; title: string; sub: string; children?: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 border-b border-hairline-soft py-3.5 last:border-b-0">
      <input type="radio" id={id} name={name} className="accent-foreground" checked={checked} disabled={disabled} onChange={onChange} />
      <label htmlFor={id} className="min-w-0 flex-1">
        {title}
        <span className="block truncate text-xs text-muted-foreground">{sub}</span>
      </label>
      {children}
    </li>
  );
}

function BrowserPanel() {
  const { app, setApp, refreshApp } = useStore();
  const { found, using } = app.browsers;
  const busy = app.projects.some((p) => p.running);
  const pick = async (id: string | null) => {
    try {
      setApp(await api<AppState>("/api/settings", "PUT", { browser: id }));
      notify("Saved");
    } catch (err) {
      fail(err);
    }
  };
  // The download runs as a job of the most recent project, so its progress shows in that project's output.
  const download = async () => {
    const p = app.projects[0];
    try {
      await api(`/api/projects/${p.id}/jobs`, "POST", { step: "browser" });
      notify(`Downloading. Follow it in ${p.name}.`);
      await refreshApp();
    } catch (err) {
      fail(err);
    }
  };
  return (
    <Card>
      <CardContent className="grid grid-cols-1 gap-3">
        <h2>Recording browser</h2>
        <Hint>{using ? `Videos are recorded with ${using.name}.` : "No browser can record yet. Download the built-in recorder below."}</Hint>
        <fieldset className="min-w-0">
          <legend className="sr-only">Recording browser</legend>
          <ul>
            <Choice id="browser-auto" name="browser" checked={!app.browser} onChange={() => void pick(null)} title="Automatic" sub="The built-in recorder when downloaded, otherwise the first Chromium browser" />
            {found.map((b) => (
              <Choice key={b.id} id={`browser-${b.id}`} name="browser" checked={app.browser === b.id} disabled={!b.chromium} onChange={() => void pick(b.id)} title={b.name} sub={b.path}>
                <ToneBadge tone={b.chromium ? "ok" : ""}>{b.builtIn ? "Built in" : b.chromium ? "Can record" : "Can't record"}</ToneBadge>
              </Choice>
            ))}
          </ul>
        </fieldset>
        {found.some((b) => b.builtIn) ? null : (
          <Button className="justify-self-start" disabled={busy || !app.projects.length} onClick={() => void download()}>
            Download built-in recorder (about 100 MB)
          </Button>
        )}
        {found.some((b) => !b.chromium) ? <Hint>Only Chromium browsers (Chrome, Edge, Brave) can record. Safari and Firefox are listed so you know why they are skipped.</Hint> : null}
      </CardContent>
    </Card>
  );
}

function KeysPanel() {
  const { app, setApp } = useStore();
  const [provider, setProvider] = useState(app.keys[0]?.id ?? "");
  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");
  const act = async (method: "POST" | "PUT" | "DELETE", body: Record<string, string>, done: string) => {
    try {
      setApp({ ...app, keys: await api<ProviderKeys[]>("/api/keys", method, body) });
      notify(done);
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return fail(new Error("Paste the key first"));
    if (await act("POST", { provider, label, value }, "Key saved")) [setLabel(""), setValue("")];
  };
  return (
    <Card>
      <CardContent className="grid grid-cols-1 gap-3">
        <h2>API keys</h2>
        <Hint>Only for paid voices. Saved in your user folder on this computer. Never written to a project or shown to the AI.</Hint>
        {app.keys
          .filter((p) => p.keys.length || p.envHint)
          .map((p) => (
            <fieldset key={p.id} className="min-w-0 border-t border-hairline-soft pt-3">
              <legend className="text-sm font-semibold">{p.label}</legend>
              <ul>
                {p.keys.map((k) => (
                  <Choice key={k.id} id={`key-${k.id}`} name={`key-${p.id}`} checked={k.active} onChange={() => void act("PUT", { id: k.id }, `Using ${k.label} for ${p.label}`)} title={k.label} sub={k.hint}>
                    {k.active ? <ToneBadge tone="ok">In use</ToneBadge> : null}
                    <Button size="sm" aria-label={`Remove ${k.label}`} onClick={() => void act("DELETE", { id: k.id }, "Key removed")}>
                      Remove
                    </Button>
                  </Choice>
                ))}
                {p.envHint ? (
                  <li className="border-b border-hairline-soft py-3.5 last:border-b-0">
                    {p.env}
                    <span className="block truncate text-xs text-muted-foreground">{p.envHint} · from your environment, used when no key is saved here</span>
                  </li>
                ) : null}
              </ul>
            </fieldset>
          ))}
        <form onSubmit={(e) => void add(e)} className="grid gap-2 border-t border-hairline-soft pt-[15px]">
          <Label className="text-[13px] text-muted-foreground">Add a key</Label>
          <Select value={provider} onValueChange={setProvider}>
            <SelectTrigger aria-label="Voice provider" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {app.keys.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input aria-label="Key name" autoComplete="off" maxLength={40} placeholder="Name (optional), e.g. Work" value={label} onChange={(e) => setLabel(e.target.value)} />
          <span className="flex items-center gap-2">
            <Input type="password" aria-label="API key" autoComplete="off" placeholder="Paste key" required value={value} onChange={(e) => setValue(e.target.value)} />
            <Button type="submit" variant="default" className="flex-none">
              Save
            </Button>
          </span>
          <Hint>Add as many as you like. Pick the one in use here, or a different one in a project's Voice setting.</Hint>
        </form>
      </CardContent>
    </Card>
  );
}

function GlobalPreview() {
  const { app } = useStore();
  const settings = { ...app.defaults, ...app.global };
  return <LivePreview settings={settings} brand={DEFAULT_BRAND} title={settings.frame === "app" ? "Your app" : "your-app.com"} caption={null} clip={null} />;
}

export function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" sub="Video settings here apply to every project. A project can change any of them for itself." />
      <div className="grid grid-cols-[minmax(0,1fr)_420px] items-start gap-5 max-[1100px]:grid-cols-1">
        <div className="grid min-w-0 gap-5">
          <SettingsForm scope={{ kind: "global" }} />
          <BrowserPanel />
          <KeysPanel />
        </div>
        <div className="sticky top-5 max-[1100px]:static max-[1100px]:order-first">
          <GlobalPreview />
        </div>
      </div>
    </>
  );
}
