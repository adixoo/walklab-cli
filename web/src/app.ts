// Dashboard: projects in a sidebar, global settings, and per-project settings that override them.
import { aspectArt, captionArt, folderToVideoArt, frameArt, stepArt, zoomArt } from "./illustrations.js";
import { backdropCss, captionCss } from "./preview.js";

type StyleEntry = { id: string; label: string; description: string; style: Record<string, unknown> };
type Track = { id: string; label: string; credit: string | null; license: string | null };
type Browser = { id: string; name: string; path: string; chromium: boolean; builtIn: boolean };
type KeyStatus = { set: boolean; hint: string | null; from: "file" | "env" | null };
type Settings = Record<string, unknown>;
type ProjectRow = { id: number; name: string; path: string; missing: boolean; running: string | null; hasScript: boolean; hasVideo: boolean; overrides: number };
type JobSummary = { id: string; step: string; state: "running" | "done" | "failed"; startedAt: number; endedAt: number | null; last: string | null };
type Job = JobSummary & { log: string[] };
type AppState = {
  version: string;
  defaults: Settings;
  frames: Record<string, string[]>;
  registry: { captions: StyleEntry[]; backgrounds: StyleEntry[]; music: Track[] };
  steps: Record<string, string>;
  browsers: { found: Browser[]; using: Browser | null };
  browser: string | null;
  keys: Record<string, KeyStatus>;
  global: Settings;
  projects: ProjectRow[];
};
type ProjectState = {
  project: { id: number; name: string; path: string };
  overrides: Settings;
  script: { app?: { name?: string; color?: string }; steps?: unknown[] } | null;
  jobs: JobSummary[];
  output: { name: string; bytes: number; at: number } | null;
};
type Route = { page: "project"; id: number; tab: "overview" | "settings" } | { page: "settings" } | { page: "new" } | { page: "home" };

const DEFAULT_BRAND = "#0b5d7a";
const POLL_MS = 1500;
const SAMPLE = "Track every order in one place";
const ASPECTS: Record<string, string> = { "16:9": "YouTube & web", "9:16": "Shorts, Reels, TikTok", "1:1": "Square posts" };
const FRAME_LABELS: Record<string, string> = { plain: "No frame", browser: "Browser", app: "App window", laptop: "Laptop", desktop: "Desktop" };
const ZOOMS: Record<string, string> = { off: "No zoom", subtle: "Subtle", strong: "Close up" };
const CAPTION_SPOTS: Record<string, string> = { bottom: "Bottom", top: "Top", off: "No captions" };
const VOICES: [string, string][] = [
  ["none", "No voice"],
  ["piper", "Piper · free, offline"],
  ["elevenlabs", "ElevenLabs"],
  ["sarvam", "Sarvam · Indian languages"],
];
const VOICE_KEY: Record<string, string> = { elevenlabs: "ELEVENLABS_API_KEY", sarvam: "SARVAM_API_KEY" };
const KEY_LABELS: Record<string, string> = { ELEVENLABS_API_KEY: "ElevenLabs", SARVAM_API_KEY: "Sarvam" };
const SARVAM_LANGS = ["en-IN", "hi-IN", "bn-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN", "mr-IN", "gu-IN", "pa-IN", "od-IN"];
const PIPELINE: { step: string; title: string; what: string }[] = [
  { step: "build", title: "Build", what: "A fresh production build of your app, so the video shows what users get." },
  { step: "preview", title: "Script", what: "Every scene, what is said and when. Your agent writes it." },
  { step: "voice", title: "Voice", what: "Each caption read aloud. Skipped when the voice is off." },
  { step: "record", title: "Record", what: "A real browser clicks through your app. Loading waits are cut." },
  { step: "render", title: "Render", what: "Intro, the recording in its frame, captions, sound and outro." },
];
const AGENT_PROMPT = "Make a walkthrough video of this app with walklab.";
const MCP_COMMAND = "claude mcp add walklab -- npx -y walklab mcp";

// ---------- token and API ----------
const firstHash = new URLSearchParams(location.hash.slice(1));
if (firstHash.get("token")) {
  sessionStorage.setItem("token", firstHash.get("token") ?? "");
  const project = firstHash.get("project");
  history.replaceState(null, "", `${location.pathname}${project ? `#/project/${project}` : "#/"}`); // keep the token out of the address bar
}
const token = sessionStorage.getItem("token") ?? "";

async function api<T>(route: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(route, {
    method,
    headers: { "x-walklab-token": token, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

// ---------- DOM helpers ----------
type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown> & { class?: string; style?: Partial<CSSStyleDeclaration> };

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") el.className = String(value);
    else if (key === "style") Object.assign(el.style, value);
    else if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2), value as EventListener);
    else if (key in el && typeof value !== "string") (el as unknown as Record<string, unknown>)[key] = value;
    else el.setAttribute(key, String(value));
  }
  el.append(...children.filter((c): c is Node | string => !!c));
  return el;
}

const $ = (id: string) => document.getElementById(id) as HTMLElement;

let toastTimer = 0;
function toast(message: string, bad = false) {
  const el = $("toast");
  el.textContent = message;
  el.className = bad ? "toast bad" : "toast";
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.hidden = true), bad ? 6000 : 1600);
}

const fail = (err: unknown) => toast(err instanceof Error ? err.message : String(err), true);

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied");
  } catch {
    toast("Select the text and copy it with Ctrl+C", true);
  }
}

// ---------- state and routing ----------
let app: AppState;
let current: ProjectState | null = null;
let watchedJob: string | null = null;
let showOwnMusic = false;

function route(): Route {
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  if (parts[0] === "project" && Number(parts[1]) > 0) return { page: "project", id: Number(parts[1]), tab: parts[2] === "settings" ? "settings" : "overview" };
  if (parts[0] === "settings") return { page: "settings" };
  if (parts[0] === "new") return { page: "new" };
  return { page: "home" };
}

const projectStatus = (p: ProjectRow): [string, string] =>
  p.missing ? ["bad", "Folder not found"] : p.running ? ["busy", `${app.steps[p.running] ?? p.running}…`] : p.hasVideo ? ["ok", "Video ready"] : p.hasScript ? ["", "Script ready"] : ["", "Waiting for a script"];

// ---------- sidebar ----------
function renderSidebar() {
  const r = route();
  const active = r.page === "project" ? r.id : null;
  $("projects").replaceChildren(
    app.projects.length
      ? h(
          "ul",
          { class: "project-list" },
          ...app.projects.map((p) => {
            const [tone, label] = projectStatus(p);
            return h(
              "li",
              {},
              h(
                "a",
                { href: `#/project/${p.id}`, class: p.id === active ? "project-link active" : "project-link", "aria-current": p.id === active ? "page" : undefined },
                h("span", { class: "project-name" }, p.name),
                h("span", { class: "project-meta" }, h("span", { class: `dot ${tone}`, "aria-hidden": "true" }), label),
              ),
            );
          }),
        )
      : h("p", { class: "side-empty" }, "No projects yet."),
  );
  $("nav-settings").className = r.page === "settings" ? "side-link active" : "side-link";
  const busy = app.projects.filter((p) => p.running).length;
  $("status").textContent = busy ? `${busy} running` : `v${app.version}`;
}

// ---------- settings form (global or one project) ----------
type Scope = { kind: "global" } | { kind: "project"; id: number; overrides: Settings; brand: string };

function settingsForm(scope: Scope): HTMLElement {
  const isProject = scope.kind === "project";
  const overrides = scope.kind === "project" ? scope.overrides : {};
  const globalValue = (k: string) => app.global[k] ?? app.defaults[k];
  const value = <T>(k: string): T => (k in overrides ? overrides[k] : globalValue(k)) as T;
  const brand = scope.kind === "project" ? scope.brand : DEFAULT_BRAND;
  // A project redraws its whole page so the override count on its tab stays right.
  const rerender = () => (scope.kind === "project" ? renderProject(scope.id, "settings") : document.getElementById("settings-form")?.replaceWith(settingsForm(scope)));

  async function save(patch: Settings) {
    try {
      if (scope.kind === "project") current = await api<ProjectState>(`/api/projects/${scope.id}/settings`, "PUT", { settings: patch });
      else app = await api<AppState>("/api/settings", "PUT", { settings: patch });
      if (scope.kind === "project") await refreshApp();
      toast(isProject ? "Saved for this project" : "Saved for all projects");
      rerender();
      renderSidebar();
    } catch (err) {
      fail(err);
      rerender();
    }
  }

  /** A setting's heading, with where its value comes from and a way back to the global value. */
  const field = (keys: string[], title: string, hint: string | null, ...body: Child[]) => {
    const custom = keys.some((k) => k in overrides);
    return h(
      "fieldset",
      { class: "field-group" },
      h(
        "legend",
        {},
        h("span", { class: "field-title" }, title),
        isProject
          ? custom
            ? h("span", { class: "origin custom" }, "This project", h("button", { type: "button", class: "link", onclick: () => void save(Object.fromEntries(keys.map((k) => [k, null]))) }, "Use global"))
            : h("span", { class: "origin" }, "From global settings")
          : null,
      ),
      hint ? h("p", { class: "field-hint" }, hint) : null,
      ...body,
    );
  };

  /** Picture cards backed by radio inputs. */
  const cards = <T>(name: string, options: { value: T; label: string; sub?: string; art: Node; disabled?: boolean }[], selected: T, pick: (v: T) => void, wide = false) =>
    h(
      "div",
      { class: wide ? "cards wide" : "cards" },
      ...options.map((o) =>
        h(
          "label",
          { class: "card-option" },
          h("input", { type: "radio", name: `${name}-${scope.kind}`, checked: String(o.value) === String(selected), disabled: !!o.disabled, onchange: () => pick(o.value) }),
          h("span", { class: "card-body" }, h("span", { class: "card-art" }, o.art), h("span", { class: "card-label" }, o.label), o.sub ? h("span", { class: "card-sub" }, o.sub) : null),
        ),
      ),
    );

  const pills = <T>(name: string, options: [T, string, boolean?][], selected: T, pick: (v: T) => void) =>
    h(
      "div",
      { class: "seg" },
      ...options.map(([v, label, disabled]) =>
        h("label", {}, h("input", { type: "radio", name: `${name}-${scope.kind}`, checked: String(v) === String(selected), disabled: !!disabled, onchange: () => pick(v) }), h("span", {}, label)),
      ),
    );

  const aspect = value<string>("aspect");
  const frames = app.frames[aspect] ?? [];
  const bgStyle = (id: string) => app.registry.backgrounds.find((b) => b.id === id)?.style ?? {};
  const voice = value<{ provider: string; voice?: string; language?: string } | null>("voice") ?? { provider: "none" };
  const music = value<{ file: string; volume?: number } | null>("music");
  const tracks = app.registry.music;
  const ownFile = !!music && !tracks.some((t) => t.id === music.file);
  const volume = Math.round((music?.volume ?? 0.15) * 100);
  const keyName = VOICE_KEY[voice.provider];

  const format = h(
    "section",
    { class: "panel" },
    h("h2", {}, "Format"),
    field(
      ["aspect"],
      "Where it goes",
      "The shape of the video. Tall videos record your app at phone width.",
      cards(
        "aspect",
        Object.entries(ASPECTS).map(([v, sub]) => ({ value: v, label: v, sub, art: aspectArt(v) })),
        aspect,
        (v) => void save({ aspect: v, ...((app.frames[v] ?? []).includes(value("frame")) ? {} : { frame: "browser" }) }),
      ),
    ),
    field(
      ["frame"],
      "Frame",
      "What surrounds your app on screen.",
      cards(
        "frame",
        Object.entries(FRAME_LABELS).map(([v, label]) => ({ value: v, label, art: frameArt(v), disabled: !frames.includes(v) })),
        value("frame"),
        (v) => void save({ frame: v }),
      ),
      frames.length < 5 ? h("p", { class: "field-hint" }, "Laptop and desktop frames are only for 16:9.") : null,
    ),
    field(
      ["zoom"],
      "Auto zoom",
      "The camera pushes in on whatever is clicked or pointed at, then pulls back.",
      cards(
        "zoom",
        Object.entries(ZOOMS).map(([v, label]) => ({ value: v, label, art: zoomArt(v) })),
        value("zoom"),
        (v) => void save({ zoom: v }),
      ),
    ),
    field(["maxSeconds"], "Length", "Auto fits the script. A limit makes the agent cut lines until it fits.", pills<number | null>("maxSeconds", [[null, "Auto"], [30, "30 s"], [60, "60 s"], [90, "90 s"], [120, "2 min"]], value("maxSeconds"), (v) => void save({ maxSeconds: v }))),
    h(
      "div",
      { class: "two" },
      field(["format"], "File", null, pills("format", [["mp4", "MP4"], ["webm", "WebM"], ["gif", "GIF"]], value("format"), (v) => void save({ format: v }))),
      field(["fps"], "Smoothness", null, pills<number>("fps", [[30, "30 fps"], [60, "60 fps · slower"]], value("fps"), (v) => void save({ fps: v }))),
    ),
  );

  const look = h(
    "section",
    { class: "panel" },
    h("h2", {}, "Look"),
    field(
      ["captions"],
      "Captions",
      "Each line the voice says, written on screen.",
      cards(
        "captions",
        Object.entries(CAPTION_SPOTS).map(([v, label]) => ({ value: v, label, art: captionArt(v) })),
        value("captions"),
        (v) => void save({ captions: v }),
      ),
    ),
    field(
      ["captionStyle"],
      "Caption style",
      null,
      cards(
        "captionStyle",
        app.registry.captions.map((c) => ({
          value: c.id,
          label: c.label,
          sub: c.description,
          art: h(
            "span",
            { class: "preview", style: { background: backdropCss(bgStyle(value("background")), brand) } },
            h("span", { class: "mock-screen", "aria-hidden": "true" }),
            h("span", { class: "sample-caption", style: captionCss(c.style, brand) }, c.style.uppercase ? SAMPLE.toUpperCase() : SAMPLE),
          ),
        })),
        value("captionStyle"),
        (v) => void save({ captionStyle: v }),
        true,
      ),
    ),
    field(
      ["background"],
      "Background",
      "Behind the title cards and around the frame. It takes your app's colour.",
      cards(
        "background",
        app.registry.backgrounds.map((b) => ({
          value: b.id,
          label: b.label,
          sub: b.description,
          art: h("span", { class: "preview", style: { background: backdropCss(b.style, brand) } }, h("span", { class: "mock-screen", "aria-hidden": "true" })),
        })),
        value("background"),
        (v) => void save({ background: v }),
        true,
      ),
    ),
  );

  const sound = h(
    "section",
    { class: "panel" },
    h("h2", {}, "Sound"),
    field(
      ["voice"],
      "Voice",
      "Reads every caption aloud.",
      pills("voice", VOICES, voice.provider, (p) => void save({ voice: p === "none" ? { provider: "none" } : { provider: p, ...(p === "piper" ? { voice: "en_US-lessac-medium" } : {}) } })),
      voice.provider === "none"
        ? null
        : h(
            "label",
            { class: "input" },
            h("span", { class: "label" }, voice.provider === "piper" ? "Voice model" : "Voice ID (empty = default)"),
            h("input", { type: "text", value: voice.voice ?? "", spellcheck: false, onchange: (e: Event) => void save({ voice: { ...voice, voice: (e.target as HTMLInputElement).value.trim() || undefined } }) }),
          ),
      voice.provider === "sarvam"
        ? h(
            "label",
            { class: "input" },
            h("span", { class: "label" }, "Language"),
            h("select", { onchange: (e: Event) => void save({ voice: { ...voice, language: (e.target as HTMLSelectElement).value } }) }, ...SARVAM_LANGS.map((l) => h("option", { value: l, selected: l === (voice.language ?? "en-IN") }, l))),
          )
        : null,
      keyName && !app.keys[keyName]?.set ? h("p", { class: "field-hint warn" }, `Needs your ${KEY_LABELS[keyName]} key. `, h("a", { href: "#/settings" }, "Add it in Settings")) : null,
      voice.provider === "piper" ? h("p", { class: "field-hint" }, "Piper runs on this computer. Install it once with: pip install piper-tts") : null,
    ),
    field(
      ["music"],
      "Music",
      "Plays under the whole video and dips while the voice speaks.",
      pills<string>(
        "music",
        [["none", "No music"], ...tracks.map((t) => [t.id, t.label] as [string, string]), ["own", "My own file"]],
        !music ? "none" : ownFile ? "own" : music.file,
        (v) => {
          showOwnMusic = v === "own";
          if (v === "none") void save({ music: null });
          else if (v === "own") rerender();
          else void save({ music: { file: v, volume: volume / 100 } });
        },
      ),
      ownFile || showOwnMusic
        ? h(
            "label",
            { class: "input" },
            h("span", { class: "label" }, "File: a path inside the project, or a full path"),
            h("input", {
              type: "text",
              value: ownFile ? music?.file : "",
              placeholder: "assets/music/calm.mp3",
              spellcheck: false,
              onchange: (e: Event) => {
                const file = (e.target as HTMLInputElement).value.trim();
                void save({ music: file ? { file, volume: volume / 100 } : null });
              },
            }),
          )
        : null,
      music
        ? h(
            "label",
            { class: "input" },
            h("span", { class: "label" }, `Volume ${volume}%`),
            h("input", { type: "range", min: 5, max: 60, step: 1, value: String(volume), onchange: (e: Event) => void save({ music: { ...music, volume: Number((e.target as HTMLInputElement).value) / 100 } }) }),
          )
        : null,
    ),
  );

  return h("div", { id: "settings-form", class: "stack" }, format, look, sound);
}

// ---------- pages ----------
function pageHeader(title: string, sub: Child, ...actions: Child[]) {
  return h("header", { class: "page-head" }, h("div", { class: "page-title" }, h("h1", {}, title), sub ? h("p", { class: "page-sub" }, sub) : null), actions.length ? h("div", { class: "actions" }, ...actions) : null);
}

function renderHome() {
  if (app.projects.length) {
    location.hash = `#/project/${app.projects[0].id}`;
    return;
  }
  renderNew();
}

function renderNew() {
  const input = h("input", { type: "text", id: "new-path", placeholder: "D:\\projects\\my-app", spellcheck: false, autocomplete: "off", required: true });
  const name = h("input", { type: "text", id: "new-name", placeholder: "Taken from the folder name", maxLength: 80 });
  const submit = async (e: Event) => {
    e.preventDefault();
    try {
      const p = await api<{ id: number }>("/api/projects", "POST", { path: input.value, name: name.value.trim() });
      await refreshApp();
      location.hash = `#/project/${p.id}`;
    } catch (err) {
      fail(err);
    }
  };
  $("main").replaceChildren(
    pageHeader("New project", "A project is your app's folder. Each one keeps its own videos and can change any setting."),
    h(
      "div",
      { class: "explain" },
      folderToVideoArt(),
      h(
        "ol",
        { class: "explain-steps" },
        h("li", {}, h("strong", {}, "Add the folder"), " that holds your app's code."),
        h("li", {}, h("strong", {}, "Ask your AI agent"), " to make the video. It writes the script and runs each step."),
        h("li", {}, h("strong", {}, "Watch it here."), " Recordings and videos stay inside the folder, in .walklab/."),
      ),
    ),
    h(
      "form",
      { class: "panel form", onsubmit: submit },
      h("label", { class: "input" }, h("span", { class: "label" }, "App folder (full path)"), input),
      h("label", { class: "input" }, h("span", { class: "label" }, "Name (optional)"), name),
      h("div", { class: "actions" }, h("button", { class: "btn primary", type: "submit" }, "Add project")),
      h("p", { class: "field-hint" }, "Tip: running ", h("code", {}, "npx walklab"), " inside a folder adds it for you."),
    ),
  );
  input.focus();
}

function renderSettingsPage() {
  const { found, using } = app.browsers;
  const busy = app.projects.some((p) => p.running);
  const browserPanel = h(
    "section",
    { class: "panel" },
    h("h2", {}, "Recording browser"),
    h("p", { class: "field-hint" }, using ? `Videos are recorded with ${using.name}.` : "No browser can record yet. Download the built-in recorder below."),
    h(
      "fieldset",
      {},
      h("legend", { class: "sr-only" }, "Recording browser"),
      h(
        "ul",
        { class: "list" },
        h("li", {}, h("input", { type: "radio", name: "browser", id: "browser-auto", checked: !app.browser, onchange: () => void pickBrowser(null) }), h("label", { class: "grow", for: "browser-auto" }, "Automatic", h("span", { class: "path" }, "The built-in recorder when downloaded, otherwise the first Chromium browser"))),
        ...found.map((b) =>
          h(
            "li",
            {},
            h("input", { type: "radio", name: "browser", id: `browser-${b.id}`, checked: app.browser === b.id, disabled: !b.chromium, onchange: () => void pickBrowser(b.id) }),
            h("label", { class: "grow", for: `browser-${b.id}` }, b.name, h("span", { class: "path" }, b.path)),
            h("span", { class: b.chromium ? "badge ok" : "badge" }, b.builtIn ? "Built in" : b.chromium ? "Can record" : "Can't record"),
          ),
        ),
      ),
    ),
    found.some((b) => b.builtIn) ? null : h("button", { class: "btn", type: "button", disabled: busy || !app.projects.length, onclick: () => void downloadRecorder() }, "Download built-in recorder (about 100 MB)"),
    found.some((b) => !b.chromium) ? h("p", { class: "field-hint" }, "Only Chromium browsers (Chrome, Edge, Brave) can record. Safari and Firefox are listed so you know why they are skipped.") : null,
  );

  const keysPanel = h(
    "section",
    { class: "panel" },
    h("h2", {}, "API keys"),
    h("p", { class: "field-hint" }, "Only for paid voices. Saved in your user folder on this computer. Never written to a project or shown to the AI."),
    h(
      "ul",
      { class: "list" },
      ...Object.entries(app.keys).map(([name, k]) => {
        const input = h("input", { type: "password", autocomplete: "off", placeholder: k.set ? "Replace key" : "Paste key", "aria-label": `${KEY_LABELS[name] ?? name} key` });
        return h(
          "li",
          { class: "key-row" },
          h("span", { class: "grow" }, KEY_LABELS[name] ?? name, h("span", { class: "path" }, k.set ? `${k.hint}${k.from === "env" ? " · from an environment variable" : ""}` : "Not set")),
          h(
            "span",
            { class: "row" },
            input,
            h("button", { class: "btn primary", type: "button", onclick: () => void saveKey(name, input.value) }, "Save"),
            k.from === "file" ? h("button", { class: "btn", type: "button", onclick: () => void saveKey(name, null) }, "Remove") : null,
          ),
        );
      }),
    ),
  );

  $("main").replaceChildren(
    pageHeader("Settings", "Video settings here apply to every project. A project can change any of them for itself."),
    h("div", { class: "layout" }, settingsForm({ kind: "global" }), h("div", { class: "stack side" }, browserPanel, keysPanel)),
  );
}

async function pickBrowser(id: string | null) {
  try {
    app = await api<AppState>("/api/settings", "PUT", { browser: id });
    toast("Saved");
    renderSettingsPage();
  } catch (err) {
    fail(err);
  }
}

async function downloadRecorder() {
  // The download runs as a job of the most recent project, so its progress shows in that project's output.
  const p = app.projects[0];
  try {
    await api(`/api/projects/${p.id}/jobs`, "POST", { step: "browser" });
    toast(`Downloading. Follow it in ${p.name}.`);
    await refreshApp();
  } catch (err) {
    fail(err);
  }
}

async function saveKey(name: string, value: string | null) {
  if (value !== null && !value.trim()) return toast("Paste the key first", true);
  try {
    app.keys = await api<AppState["keys"]>("/api/keys", "PUT", { name, value });
    toast(value === null ? "Key removed" : "Key saved");
    renderSettingsPage();
  } catch (err) {
    fail(err);
  }
}

function renderProject(id: number, tab: "overview" | "settings") {
  const row = app.projects.find((p) => p.id === id);
  if (!row || !current || current.project.id !== id) {
    $("main").replaceChildren(pageHeader("Project not found", "It may have been removed.", h("a", { class: "btn", href: "#/new" }, "Add a project")));
    return;
  }
  const brand = current.script?.app?.color ?? DEFAULT_BRAND;
  const tabs = h(
    "nav",
    { class: "tabs", "aria-label": "Project sections" },
    h("a", { href: `#/project/${id}`, class: tab === "overview" ? "tab active" : "tab", "aria-current": tab === "overview" ? "page" : undefined }, "Overview"),
    h("a", { href: `#/project/${id}/settings`, class: tab === "settings" ? "tab active" : "tab", "aria-current": tab === "settings" ? "page" : undefined }, "Video settings", row.overrides ? h("span", { class: "count", title: "Settings changed for this project" }, String(row.overrides)) : null),
  );
  const head = pageHeader(
    row.name,
    h("span", { class: "path-chip", title: row.path }, row.path),
    h("button", { class: "btn", type: "button", onclick: () => void renameProject(id, row.name) }, "Rename"),
    h("button", { class: "btn", type: "button", onclick: () => void removeProject(id, row.name) }, "Remove"),
  );
  const body =
    tab === "settings"
      ? h(
          "div",
          { class: "stack" },
          h("p", { class: "lead-note" }, "Changes here apply only to this project. Anything you leave alone follows ", h("a", { href: "#/settings" }, "global settings"), "."),
          settingsForm({ kind: "project", id, overrides: current.overrides, brand }),
        )
      : overview(row);
  $("main").replaceChildren(head, tabs, body);
  if (tab === "overview") void showLog();
}

function overview(row: ProjectRow): HTMLElement {
  const state = current as ProjectState;
  const busy = state.jobs.some((j) => j.state === "running");
  const lastOf = (step: string) => state.jobs.find((j) => j.step === step);
  const voiceOff = ((state.overrides.voice ?? app.global.voice ?? app.defaults.voice) as { provider?: string } | null)?.provider === "none";
  const stepState = (step: string): [string, string] => {
    const job = lastOf(step);
    if (job?.state === "running") return ["busy", "Running"];
    if (job?.state === "failed") return ["bad", "Failed"];
    if (step === "voice" && voiceOff) return ["", "Off"];
    if (step === "preview" && state.script) return ["ok", `${state.script.steps?.length ?? 0} scene${state.script.steps?.length === 1 ? "" : "s"}`];
    if (step === "render" && state.output) return ["ok", "Done"];
    if (job?.state === "done") return ["ok", "Done"];
    return ["", "Not run"];
  };

  const pipeline = h(
    "ol",
    { class: "pipeline", "aria-label": "Steps to make the video" },
    ...PIPELINE.map(({ step, title, what }, i) => {
      const [tone, label] = stepState(step);
      const needsScript = step !== "build" && !state.script;
      return h(
        "li",
        { class: `stage ${tone}` },
        h("span", { class: "stage-top" }, h("span", { class: "stage-art" }, stepArt(step)), h("span", { class: `badge ${tone}` }, label)),
        h("span", { class: "stage-title" }, h("span", { class: "stage-num" }, `${i + 1}`), title),
        h("span", { class: "stage-what" }, what),
        h("button", { class: step === "render" ? "btn primary small" : "btn small", type: "button", "data-step": step, disabled: busy || needsScript || row.missing || (step === "voice" && voiceOff), onclick: () => void run(row.id, step) }, step === "preview" ? "Show script" : `Run ${title.toLowerCase()}`),
      );
    }),
  );

  const video = state.output
    ? h(
        "section",
        { class: "panel video" },
        h("h2", {}, "Latest video"),
        h("video", { controls: true, preload: "metadata", src: `/api/projects/${row.id}/output?token=${encodeURIComponent(token)}&v=${state.output.at}` }),
        h("p", { class: "field-hint" }, `${state.output.name} · ${(state.output.bytes / 1e6).toFixed(1)} MB · in .walklab/ inside the project`),
      )
    : null;

  const start = state.script
    ? null
    : h(
        "section",
        { class: "spotlight" },
        h("h2", {}, "Ask your AI agent to start"),
        h("p", {}, "The agent reads your code, picks what to show and writes the script. Paste this into Claude Code, Cursor or any agent with walklab connected:"),
        h("div", { class: "copy-row" }, h("code", {}, AGENT_PROMPT), h("button", { class: "btn light small", type: "button", onclick: () => void copy(AGENT_PROMPT) }, "Copy")),
        h("p", { class: "small" }, "Not connected yet? Run this once in a terminal:"),
        h("div", { class: "copy-row" }, h("code", {}, MCP_COMMAND), h("button", { class: "btn light small", type: "button", onclick: () => void copy(MCP_COMMAND) }, "Copy")),
      );

  const missing = row.missing ? h("p", { class: "banner bad" }, `The folder ${row.path} is gone. Move it back, or remove this project.`) : null;
  const log = h("section", { class: "panel" }, h("h2", {}, "Output"), h("pre", { class: "log", id: "log", tabindex: 0 }, state.jobs.length ? "" : "Output from each step shows here."));
  return h("div", { class: "stack" }, missing, start, pipeline, video, log);
}

async function run(id: number, step: string) {
  try {
    const job = await api<Job>(`/api/projects/${id}/jobs`, "POST", { step });
    watchedJob = job.id;
    await tick();
  } catch (err) {
    fail(err);
  }
}

async function renameProject(id: number, name: string) {
  const next = prompt("Project name", name)?.trim();
  if (!next || next === name) return;
  try {
    await api(`/api/projects/${id}`, "PATCH", { name: next });
    await refreshApp();
    void render();
  } catch (err) {
    fail(err);
  }
}

async function removeProject(id: number, name: string) {
  if (!confirm(`Remove "${name}" from walklab?\n\nIts folder, recordings and videos stay on disk. Only the project and its custom settings are forgotten.`)) return;
  try {
    await api(`/api/projects/${id}`, "DELETE");
    toast("Project removed");
    await refreshApp();
    location.hash = "#/";
  } catch (err) {
    fail(err);
  }
}

async function showLog() {
  const el = document.getElementById("log");
  const id = watchedJob ?? current?.jobs[0]?.id;
  if (!el || !id || !current) return;
  const job = await api<Job>(`/api/projects/${current.project.id}/jobs/${id}`);
  const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
  el.textContent = `${app.steps[job.step] ?? job.step} · ${job.state}\n\n${job.log.join("\n")}`;
  if (atBottom) el.scrollTop = el.scrollHeight;
}

// ---------- render loop ----------
async function refreshApp() {
  app = await api<AppState>("/api/app");
}

async function render() {
  const r = route();
  if (r.page === "project") {
    try {
      current = await api<ProjectState>(`/api/projects/${r.id}`);
    } catch {
      current = null;
    }
  }
  renderSidebar();
  if (r.page === "project") renderProject(r.id, r.tab);
  else if (r.page === "settings") renderSettingsPage();
  else if (r.page === "new") renderNew();
  else renderHome();
}

/** Polling: keeps the sidebar and the project's steps current without redrawing forms someone may be using. */
async function tick() {
  await refreshApp();
  renderSidebar();
  const r = route();
  if (r.page !== "project" || r.tab !== "overview") return;
  const snapshot = (s: ProjectState | null) => JSON.stringify([s?.jobs.map((j) => [j.id, j.state]), s?.output, s?.script?.steps?.length]);
  const before = snapshot(current);
  current = await api<ProjectState>(`/api/projects/${r.id}`);
  if (before !== snapshot(current)) renderProject(r.id, "overview");
  else if (current.jobs.some((j) => j.state === "running") || watchedJob) void showLog();
  if (!current.jobs.some((j) => j.state === "running")) watchedJob = null;
}

async function start() {
  if (!token) {
    $("main").replaceChildren(pageHeader("Open walklab from the CLI", "Run npx walklab in your app's folder. It opens this page with a private access key."));
    return;
  }
  try {
    await refreshApp();
    await render();
  } catch (err) {
    fail(err);
  }
  window.addEventListener("hashchange", () => {
    watchedJob = null;
    showOwnMusic = false;
    void render().then(() => $("main").focus({ preventScroll: true }));
  });
  setInterval(() => void tick().catch(() => ($("status").textContent = "Server stopped")), POLL_MS);
}

void start();
