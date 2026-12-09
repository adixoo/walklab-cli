// The dashboard server for all projects: static UI plus a small JSON API, on 127.0.0.1 only.
import { randomBytes } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { listBrowsers, pickBrowser } from "../core/browsers.js";
import { cloneRepo, parseRepo } from "../core/clone.js";
import { checkSettings, currentScript, deleteWorkFiles, effectiveSettings, ignoreWorkDir, readScript, syncScript, workDir, workFiles, writeScript } from "../core/config.js";
import { lockFile, type Lock, tokenFile, urlOf } from "../core/daemon.js";
import { type Project, type Settings, Store } from "../core/db.js";
import { highlights } from "../core/highlights.js";
import { isStep, type Job, JobRunner, progressOf, STEPS } from "../core/jobs.js";
import { elevenLabsVoices } from "../core/elevenlabs.js";
import { addKey, envWithKeys, isKeyProvider, maskedKeys, removeKey, useKey } from "../core/keys.js";
import { pickFolder } from "../core/pick-folder.js";
import { readRegistry } from "../core/registry.js";
import { dropVideo, keepVideo, recordStatus, restoredOverrides, same, stepInputs, stepStatus, TRACKED, versionDetail, versionNote, videoPath, type StepStatus } from "../core/versions.js";
import { DEFAULT_SETTINGS, estimateMs, sourceAt, FRAMES, QUALITIES, renderEstimateMs, renderFps, type Timeline, type Video, type VoiceMap } from "../engine/plan.js";
import { renderSpeed } from "../engine/speed.js";
import { CAPTION_FONTS, fontCacheDir, googleFont, isFont, previewUrl, withKnownFont } from "../engine/fonts.js";
import { writeProps } from "../engine/render.js";
import { VERSION, WEB_DIR } from "../paths.js";
import { fileInside, sameMachine, tokenMatches } from "./guard.js";

const MAX_BODY = 1_000_000;
const VIDEO = /\.(mp4|webm|gif)$/i;
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
};

const WEB_DIST = path.join(WEB_DIR, "dist");
/** /api/projects/<id>/files/<token>/<path in the build folder> */
const BUILD_FILE = /^\/api\/projects\/(\d+)\/files\/([^/]+)\/(.+)$/;

/** Whitelisted static files: request path -> file on disk. Only the built dashboard (web/dist) is served. */
function staticFiles(): Record<string, string> {
  const assets = path.join(WEB_DIST, "assets");
  return {
    "/": path.join(WEB_DIST, "index.html"),
    ...Object.fromEntries((existsSync(assets) ? readdirSync(assets) : []).map((f) => [`/assets/${f}`, path.join(assets, f)])),
  };
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const send = (res: ServerResponse, status: number, data: unknown) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
};

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "Request too large");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    const data: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
    return data as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "Body must be a JSON object");
  }
}

/** Newest rendered video in the work folder. */
function latestOutput(project: string): string | null {
  const dir = workDir(project);
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir)
    .filter((f) => VIDEO.test(f))
    .map((f) => path.join(dir, f));
  return files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] ?? null;
}

/** Streams a file, honouring Range so the dashboard's video player can seek. */
function streamFile(req: IncomingMessage, res: ServerResponse, file: string) {
  const { size } = statSync(file);
  const type = TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) {
      res.writeHead(416, { "content-range": `bytes */${size}` });
      res.end();
      return;
    }
    res.writeHead(206, { "content-type": type, "content-length": end - start + 1, "content-range": `bytes ${start}-${end}/${size}`, "accept-ranges": "bytes" });
    createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { "content-type": type, "content-length": size, "accept-ranges": "bytes" });
  createReadStream(file).pipe(res);
}

const isObject = (v: unknown): v is Settings => !!v && typeof v === "object" && !Array.isArray(v);

/** Validates a folder sent by the dashboard or an agent before it becomes a project. */
export function projectFolder(input: unknown): string {
  if (typeof input !== "string" || !input.trim() || input.length > 1000) throw new HttpError(400, "Give the full path of your app's folder.");
  const raw = input.trim().replace(/^"(.*)"$/, "$1"); // paths copied from Explorer come quoted
  if (!path.isAbsolute(raw)) throw new HttpError(400, "Use the full folder path, like D:\\projects\\my-app or /home/me/my-app.");
  const folder = path.resolve(raw);
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new HttpError(400, `There is no folder at ${folder}`);
  return folder;
}

function projectName(input: unknown): string {
  if (typeof input !== "string" || !input.trim() || input.trim().length > 80) throw new HttpError(400, "A project name is 1 to 80 characters.");
  return input.trim();
}

/** A copy of base with the patch applied (null removes a key), so it can be validated before anything is saved. */
const patched = (base: Settings, patch: Settings): Settings =>
  Object.fromEntries(Object.entries({ ...base, ...patch }).filter(([, v]) => v !== null && v !== undefined));

export type Running = { readonly url: string; close(): Promise<void> };

/** The access token, kept in the config folder so a restart does not lock out dashboards that are already open. */
export function loadToken(file: string): string {
  const saved = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
  if (/^[\w-]{32,}$/.test(saved)) return saved;
  const token = randomBytes(24).toString("base64url");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, token, { mode: 0o600 });
  return token;
}

const DEFAULT_PORT = 4747;
const PORT_TRIES = 10;

/** Ports to try: the one asked for, or 4747 and the next few, so the dashboard address stays the same. */
export const portsToTry = (port: number | null): number[] => (port === null ? Array.from({ length: PORT_TRIES }, (_, i) => DEFAULT_PORT + i) : [port]);

async function listen(server: ReturnType<typeof createServer>, port: number | null): Promise<void> {
  const ports = portsToTry(port);
  for (const p of ports) {
    try {
      await once(server.listen(p, "127.0.0.1"), "listening");
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EADDRINUSE") throw err;
    }
  }
  throw new Error(
    port === null
      ? `Ports ${ports[0]} to ${ports.at(-1)} are all in use. Start walklab with --port and a free port.`
      : `Port ${port} is in use by another app. Pick another one with --port.`,
  );
}

/** Starts the server and writes its lock file. With no port, it uses 4747 (or the next free port after it). */
export async function serve(port: number | null = null): Promise<Running> {
  const store = new Store();
  const token = loadToken(tokenFile());
  if (!existsSync(path.join(WEB_DIST, "index.html"))) throw new Error(`The dashboard is not built: ${WEB_DIST} is missing. Run npm run build.`);
  let files = staticFiles();
  const runners = new Map<number, JobRunner>();
  const browserChoice = () => (store.settings("machine").browser as string | undefined) ?? null;
  const runner = (p: Project) => {
    let r = runners.get(p.id);
    if (!r) runners.set(p.id, (r = new JobRunner(p.path, () => effectiveSettings(store, p.id), browserChoice, () => trackedStatus(p).steps, (job, inputs) => finished(p, job, inputs))));
    return r;
  };

  /** Saves the script and settings as a new version (no video yet) as soon as they differ from every saved version. */
  const saveDraft = (p: Project, next: Settings) => {
    const all = store.versions(p.id);
    if (!all.some((v) => same(v.script, next))) store.addVersion(p.id, next, null, versionNote(all[0]?.script, next), () => null);
  };

  /** Remembers what a step ran with; a finished render also becomes the next version, with its own copy of the video. */
  const finished = (p: Project, job: Job, inputs: Settings | null) => {
    if (job.state !== "done" || !inputs) return;
    try {
      store.saveRun(p.id, job.step, inputs);
      if (job.step !== "render") return;
      const work = workDir(p.path);
      const script = readScript(p.path);
      const { output } = JSON.parse(readFileSync(path.join(work, "build", "props.json"), "utf8")) as { output: string };
      if (!script || !existsSync(output)) return;
      // The version saved when the script changed to this one gets the video; otherwise the render is a new version.
      const draft = store.versions(p.id).find((v) => !v.video && same(v.script, script));
      if (draft) store.setVideo(p.id, draft.number, inputs, keepVideo(work, output, draft.number));
      const n = draft?.number ?? store.addVersion(p.id, script, inputs, versionNote(store.versions(p.id)[0]?.script, script), (number) => keepVideo(work, output, number));
      job.log.push(`Saved as version v${n}`);
    } catch (err) {
      job.log.push(`✗ Could not save the version: ${(err as Error).message}`);
    }
  };
  const app = () => ({
    version: VERSION,
    defaults: DEFAULT_SETTINGS,
    frames: Object.fromEntries(Object.entries(FRAMES).map(([aspect, layout]) => [aspect, Object.keys(layout.screens)])),
    registry: readRegistry(),
    steps: Object.fromEntries(Object.entries(STEPS).map(([k, v]) => [k, v.label])),
    browsers: { found: listBrowsers(), using: pickBrowser(browserChoice()) },
    browser: browserChoice(),
    keys: maskedKeys(),
    global: store.settings("global"),
    projects: store.projects().map((p) => ({
      ...p,
      missing: !existsSync(p.path),
      running: runners.get(p.id)?.running()?.step ?? null,
      hasScript: !!readScript(p.path),
      hasVideo: !!latestOutput(p.path),
      overrides: Object.keys(store.settings(p.id)).filter((k) => k !== "quality" && k !== "format").length, // quality and file type are picked when exporting, not in settings
    })),
  });

  /** Versions, and per tracked step: never run, up to date, or out of date with what changed (and for record, from which step). */
  const trackedStatus = (p: Project) => {
    const settings = effectiveSettings(store, p.id);
    const next = currentScript(p.path, settings); // what the next run will use
    const work = workDir(p.path);
    const runs = store.runs(p.id);
    if (next) saveDraft(p, next);
    const renderNow = next && stepInputs("render", next, work);
    const versions = store.versions(p.id).map(({ script, inputs, video, ...v }) => ({
      ...v,
      detail: versionDetail(script, inputs, renderNow),
      video: !!video && existsSync(videoPath(work, video)),
      current: inputs ? same(inputs, renderNow) : !!next && same(script, next), // versions saved before inputs were kept compare scripts
    }));
    // A restored version already has its video, so its render counts as done.
    const rendered = versions.find((v) => v.current && v.video);
    const status = (s: (typeof TRACKED)[number]): StepStatus => {
      if (s === "render" && rendered) return { state: "ok", at: rendered.createdAt, changed: [] };
      if (s === "record" && next) return recordStatus(runs.record, next, work);
      return stepStatus(runs[s], s === "build" ? {} : next && stepInputs(s, next, work));
    };
    // What the next render will be made from, in the same shape as a version.
    const upcoming = next ? versionDetail(next, renderNow, renderNow) : null;
    return { settings, versions, next: upcoming, steps: Object.fromEntries(TRACKED.map((s) => [s, status(s)])) as Record<(typeof TRACKED)[number], StepStatus> };
  };

  const readBuild = <T>(p: Project, name: string): T | null => {
    const file = path.join(workDir(p.path), "build", name);
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : null;
  };

  /** How long the video will be (from the recording where it is still good) and how long each render quality takes here. */
  const estimate = (p: Project, record: StepStatus) => {
    const video = currentScript(p.path, effectiveSettings(store, p.id)) as Video | null;
    if (!video) return null;
    const voice = readBuild<VoiceMap>(p, "voice.json");
    const timeline = readBuild<Timeline>(p, "timeline.json");
    const keep = record.state === "ok" ? video.steps.length : (record.from ?? 0);
    const ms = estimateMs(video, voice, timeline, keep);
    const basis = timeline && record.state === "ok" ? "recording" : voice ? "voice" : "estimate";
    const speed = renderSpeed();
    const render = Object.fromEntries(QUALITIES.map((q) => [q, renderEstimateMs(ms, renderFps({ ...video.settings, quality: q }), speed[q])]));
    return { lengthMs: ms, basis, renderMs: render };
  };

  /** What the live preview shows: the script's first caption, and the recording at the start of its step once recorded. */
  const look = (p: Project) => {
    const steps = (readScript(p.path)?.steps ?? []) as { subtitle?: string | null }[];
    const i = Math.max(0, steps.findIndex((st) => st.subtitle));
    const timeline = readBuild<Timeline>(p, "timeline.json");
    const step = timeline?.steps[i];
    const clip = timeline && step ? sourceAt(timeline, step.startMs + 300) : null; // a moment in, past the cut into the step
    const recorded = clip && /^[\w-]+\.mp4$/.test(clip.file) && existsSync(path.join(workDir(p.path), "build", clip.file));
    return { caption: steps[i]?.subtitle ?? null, clip: recorded ? { file: clip.file.replace(/\.mp4$/, ""), ms: clip.srcMs } : null };
  };

  const projectState = (p: Project) => {
    const output = latestOutput(p.path);
    const stat = output ? statSync(output) : null;
    const { settings, versions, next, steps } = trackedStatus(p);
    let length = null;
    try {
      length = estimate(p, steps.record);
    } catch (err) {
      console.error(`Length estimate for ${p.path} failed: ${(err as Error).message}`);
    }
    return {
      project: p,
      overrides: store.settings(p.id),
      settings,
      script: readScript(p.path),
      files: workFiles(p.path),
      // Per step: never run, up to date, or out of date with what changed since it ran. Only out-of-date steps need running again.
      steps,
      versions,
      next,
      jobs: runner(p)
        .list()
        .map(({ log, ...job }) => ({ ...job, last: log.at(-1) ?? null, progress: job.step === "render" ? progressOf(log) : null })),
      output: output && stat ? { name: path.basename(output), bytes: stat.size, at: stat.mtimeMs } : null,
      estimate: length,
      look: look(p),
    };
  };

  async function route(req: IncomingMessage, res: ServerResponse, url: URL) {
    const method = req.method ?? "GET";
    const at = (m: string, p: string) => method === m && url.pathname === p;

    if (at("GET", "/api/health")) return send(res, 200, { ok: true, version: VERSION });
    if (at("GET", "/api/app")) return send(res, 200, app());
    if (at("GET", "/api/fonts")) return send(res, 200, CAPTION_FONTS);
    // A caption font for the dashboard to draw with, from its downloaded copy.
    // /preview gives the family's file at Google instead, to draw each name in the picker without saving anything.
    const font = /^\/api\/fonts\/([^/]{1,80})(\/preview)?$/.exec(url.pathname);
    if (font && method === "GET") {
      const family = decodeURIComponent(font[1]);
      if (!isFont(family)) throw new HttpError(404, `"${family}" is not one of the caption fonts`);
      if (font[2]) return send(res, 200, { url: await previewUrl(family) });
      const weight = Number(url.searchParams.get("weight") ?? 600);
      if (!Number.isInteger(weight) || weight < 100 || weight > 900) throw new HttpError(400, "weight must be 100 to 900");
      const face = await googleFont(family, weight);
      const faces = face.faces.map((f) => ({ url: `/fonts/${path.relative(fontCacheDir(), f.file).replaceAll("\\", "/")}`, unicodeRange: f.unicodeRange }));
      return send(res, 200, { ...face, faces });
    }
    if (at("PUT", "/api/settings")) {
      const body = await readBody(req);
      if (body.settings !== undefined) {
        if (!isObject(body.settings)) throw new HttpError(400, '"settings" must be an object');
        checkSettings(patched(store.settings("global"), body.settings));
        store.patchSettings("global", body.settings);
      }
      if (body.browser !== undefined) {
        if (body.browser !== null && (typeof body.browser !== "string" || body.browser.length > 40)) throw new HttpError(400, '"browser" must be a browser id or null');
        store.patchSettings("machine", { browser: body.browser });
      }
      return send(res, 200, app());
    }
    if (at("POST", "/api/keys")) {
      const body = await readBody(req);
      if (!isKeyProvider(body.provider)) throw new HttpError(400, "Unknown voice provider");
      if (typeof body.value !== "string" || (body.label !== undefined && typeof body.label !== "string")) throw new HttpError(400, '"value" and "label" must be text');
      addKey(body.provider, body.label ?? "", body.value.trim());
      return send(res, 200, maskedKeys());
    }
    if (at("PUT", "/api/keys") || at("DELETE", "/api/keys")) {
      const body = await readBody(req);
      if (typeof body.id !== "string") throw new HttpError(400, '"id" must be text');
      if (method === "PUT") useKey(body.id);
      else removeKey(body.id);
      return send(res, 200, maskedKeys());
    }
    if (at("GET", "/api/voices/elevenlabs")) {
      const key = envWithKeys(url.searchParams.get("key")?.slice(0, 40) || undefined).ELEVENLABS_API_KEY;
      if (!key) throw new HttpError(400, "Add your ElevenLabs key in Settings to see its voices.");
      return send(res, 200, await elevenLabsVoices(key));
    }
    if (at("POST", "/api/projects")) {
      const body = await readBody(req);
      const folder = projectFolder(body.path);
      const p = store.addProject(folder, body.name === undefined || body.name === "" ? path.basename(folder) || folder : projectName(body.name));
      ignoreWorkDir(folder);
      return send(res, 200, p);
    }
    if (at("POST", "/api/repo-check")) {
      const { name } = parseRepo((await readBody(req)).repo);
      return send(res, 200, { name });
    }
    if (at("POST", "/api/pick-folder")) {
      const { start } = await readBody(req);
      const from = typeof start === "string" && start.length < 1000 && path.isAbsolute(start) ? start : null;
      return send(res, 200, { path: await pickFolder(from) });
    }
    if (at("POST", "/api/projects/clone")) {
      const body = await readBody(req);
      const repo = parseRepo(body.repo);
      if (typeof body.into !== "string" || !body.into.trim()) throw new HttpError(400, "Choose the folder to clone into.");
      const folder = await cloneRepo(repo, projectFolder(body.into));
      const p = store.addProject(folder, repo.name);
      ignoreWorkDir(folder);
      return send(res, 200, p);
    }
    if (at("POST", "/api/shutdown")) {
      send(res, 200, { ok: true });
      setImmediate(() => void running.close());
      return;
    }

    // A file of the project's build folder (recording, voice clips, fonts, icon, music), for the video played in the dashboard.
    const asset = BUILD_FILE.exec(url.pathname);
    if (asset && method === "GET") {
      const owner = store.project(Number(asset[1]));
      if (!owner) throw new HttpError(404, "No such project");
      const file = fileInside(path.join(workDir(owner.path), "build"), asset[3]);
      if (!file || !existsSync(file) || !statSync(file).isFile()) throw new HttpError(404, "Not found");
      res.setHeader("content-security-policy", "sandbox"); // an SVG opened on its own runs no script
      res.setHeader("x-content-type-options", "nosniff");
      return streamFile(req, res, file);
    }

    const m = /^\/api\/projects\/(\d+)(?:\/(settings|script|jobs|output|versions|recording|props)(?:\/([\w-]+))?(?:\/(restore))?)?$/.exec(url.pathname);
    if (!m) throw new HttpError(404, "Not found");
    const p = store.project(Number(m[1]));
    if (!p) throw new HttpError(404, "No such project");
    const [, , part, sub, action] = m;

    if (!part && method === "GET") {
      store.touchProject(p.id);
      return send(res, 200, projectState(p));
    }
    if (!part && method === "PATCH") {
      store.renameProject(p.id, projectName((await readBody(req)).name));
      return send(res, 200, store.project(p.id));
    }
    if (!part && method === "DELETE") {
      if (runners.get(p.id)?.running()) throw new HttpError(409, "Wait for the running step to finish first.");
      // Files first: if one is in use (a video open in a player), the project stays so Remove can be tried again.
      try {
        deleteWorkFiles(p.path);
      } catch (err) {
        throw new HttpError(409, `Could not delete ${path.join(p.path, ".walklab")}: ${(err as NodeJS.ErrnoException).code === "EBUSY" || (err as NodeJS.ErrnoException).code === "EPERM" ? "a file in it is open in another app. Close it" : (err as Error).message}, then try again.`);
      }
      store.removeProject(p.id);
      runners.delete(p.id);
      return send(res, 200, { ok: true });
    }
    if (part === "settings" && method === "PUT") {
      const body = await readBody(req);
      if (!isObject(body.settings)) throw new HttpError(400, '"settings" must be an object');
      checkSettings({ ...store.settings("global"), ...patched(store.settings(p.id), body.settings) });
      store.patchSettings(p.id, body.settings);
      return send(res, 200, projectState(p));
    }
    if (part === "script" && method === "PUT") {
      return send(res, 200, writeScript(p.path, await readBody(req), effectiveSettings(store, p.id)));
    }
    if (part === "props" && method === "GET") {
      // What the video is made of now, for the dashboard's player: it plays the recording, so nothing is rendered.
      if (!existsSync(path.join(workDir(p.path), "build", "timeline.json"))) throw new HttpError(409, "Record the video first: the preview plays the recording.");
      try {
        syncScript(p.path, effectiveSettings(store, p.id));
        return send(res, 200, (await writeProps(workDir(p.path))).props);
      } catch (err) {
        throw new HttpError(409, (err as Error).message);
      }
    }
    if (part === "jobs" && method === "POST" && !sub) {
      const body = await readBody(req);
      if (!isStep(body.step)) throw new HttpError(400, `"step" must be one of: ${Object.keys(STEPS).join(", ")}`);
      const job = runner(p).start(body.step, { aspect: typeof body.aspect === "string" ? body.aspect : undefined, page: typeof body.page === "string" ? body.page : undefined, force: body.force === true });
      return send(res, 202, job);
    }
    if (part === "jobs" && method === "GET" && sub) {
      const job = runner(p).get(sub);
      if (!job) throw new HttpError(404, "No such job");
      return send(res, 200, { ...job, highlights: highlights(job) }); // the log in a few plain lines, for the dashboard
    }
    if (part === "versions" && sub) {
      const v = store.version(p.id, Number(sub));
      if (!v) throw new HttpError(404, "No such version");
      if (runners.get(p.id)?.running()) throw new HttpError(409, "Wait for the running step to finish first.");
      if (action === "restore" && method === "POST") {
        // Its settings come back as this project's overrides, so they win over whatever global settings are now.
        const overrides = restoredOverrides(withKnownFont((v.script.settings ?? {}) as Settings), { ...DEFAULT_SETTINGS, ...store.settings("global") }, store.settings(p.id));
        checkSettings({ ...store.settings("global"), ...patched(store.settings(p.id), overrides) });
        store.patchSettings(p.id, overrides);
        writeScript(p.path, v.script, effectiveSettings(store, p.id));
        return send(res, 200, projectState(p));
      }
      if (!action && method === "DELETE") {
        dropVideo(workDir(p.path), v.video);
        store.deleteVersion(p.id, v.number);
        return send(res, 200, projectState(p));
      }
    }
    if (part === "output" && method === "GET" && sub) {
      const v = store.version(p.id, Number(sub));
      const file = v?.video ? videoPath(workDir(p.path), v.video) : null;
      if (!file || !existsSync(file)) throw new HttpError(404, "This version has no video");
      return streamFile(req, res, file);
    }
    if (part === "recording" && method === "GET" && sub) {
      const file = path.join(workDir(p.path), "build", `${sub}.mp4`);
      if (!existsSync(file)) throw new HttpError(404, "Not recorded yet");
      return streamFile(req, res, file);
    }
    if (part === "output" && method === "GET") {
      const file = latestOutput(p.path);
      if (!file) throw new HttpError(404, "No video rendered yet");
      return streamFile(req, res, file);
    }
    throw new HttpError(404, "Not found");
  }

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const listening = (server.address() as AddressInfo).port;
    if (!sameMachine(req.headers, listening)) return send(res, 403, { error: "Forbidden" });

    if (!url.pathname.startsWith("/api/")) {
      if (req.method === "GET" && !files[url.pathname]) files = staticFiles(); // the dashboard was rebuilt: its asset names changed
      const fontFile = /^\/fonts\/([a-z0-9-]+)\/([a-z0-9-]+\.woff2)$/.exec(url.pathname); // downloaded Google fonts
      const file = req.method !== "GET" ? undefined : fontFile ? path.join(fontCacheDir(), fontFile[1], fontFile[2]) : files[url.pathname];
      if (!file || !existsSync(file)) return send(res, 404, { error: "Not found" });
      res.setHeader("content-security-policy", "default-src 'self'; img-src 'self' data:; media-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' https://fonts.gstatic.com; connect-src 'self' https://fonts.gstatic.com");
      res.setHeader("x-content-type-options", "nosniff");
      return streamFile(req, res, file);
    }
    // The video element cannot send headers, so a project's /output and /recording also accept the token as a query parameter,
    // and its build files carry it in the path (Remotion's staticFile() adds the file name after a fixed base).
    const given =
      req.headers["x-walklab-token"] ??
      (/\/(output(\/\d+)?|recording\/[\w-]+)$/.test(url.pathname) ? url.searchParams.get("token") : (BUILD_FILE.exec(url.pathname)?.[2] ?? undefined));
    if (!tokenMatches(given, token)) return send(res, 401, { error: "Missing or wrong token. Open the dashboard from the CLI." });

    route(req, res, url).catch((err: unknown) => {
      if (err instanceof HttpError) return send(res, err.status, { error: err.message });
      // Errors thrown by our own validation are written for the user; anything else is logged and hidden.
      if (err instanceof Error && !(err as NodeJS.ErrnoException).code) return send(res, 400, { error: err.message });
      console.error(err);
      send(res, 500, { error: "Something went wrong. See the server log." });
    });
  });

  await listen(server, port);
  const lock: Lock = { port: (server.address() as AddressInfo).port, token, pid: process.pid, version: VERSION };
  writeFileSync(lockFile(), JSON.stringify(lock), { mode: 0o600 });

  const running: Running = {
    url: urlOf(lock),
    close: () =>
      new Promise<void>((resolve) => {
        rmSync(lockFile(), { force: true });
        server.close(() => {
          store.close();
          resolve();
        });
        server.closeAllConnections();
      }),
  };
  return running;
}
