// The dashboard server for all projects: static UI plus a small JSON API, on 127.0.0.1 only.
import { randomBytes } from "node:crypto";
import { createReadStream, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import path from "node:path";
import { listBrowsers, pickBrowser } from "../core/browsers.js";
import { checkSettings, effectiveSettings, ignoreWorkDir, readScript, workDir, writeScript } from "../core/config.js";
import { lockFile, type Lock } from "../core/daemon.js";
import { type Project, type Settings, Store } from "../core/db.js";
import { isStep, JobRunner, STEPS } from "../core/jobs.js";
import { isKeyName, maskedKeys, setKey } from "../core/keys.js";
import { readRegistry } from "../core/registry.js";
import { DEFAULT_SETTINGS, FRAMES } from "../engine/plan.js";
import { ROOT, WEB_DIR } from "../paths.js";
import { sameMachine, tokenMatches } from "./guard.js";

export const VERSION = (JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { version: string }).version;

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
};

/** Whitelisted static files: request path -> file on disk. Nothing else under web/ or node_modules is served. */
function staticFiles(): Record<string, string> {
  const require = createRequire(import.meta.url);
  return {
    "/": path.join(WEB_DIR, "index.html"),
    "/app.js": path.join(WEB_DIR, "dist", "app.js"),
    "/preview.js": path.join(WEB_DIR, "dist", "preview.js"),
    "/illustrations.js": path.join(WEB_DIR, "dist", "illustrations.js"),
    "/styles.css": path.join(WEB_DIR, "styles.css"),
    "/fonts/inter.woff2": require.resolve("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"),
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

export type Running = { readonly url: string; readonly lock: Lock; close(): Promise<void> };

/** Starts the server and writes its lock file. */
export async function serve(port = 0, store: Store = new Store()): Promise<Running> {
  const token = randomBytes(24).toString("base64url");
  const files = staticFiles();
  const runners = new Map<number, JobRunner>();
  const browserChoice = () => (store.settings("machine").browser as string | undefined) ?? null;
  const runner = (p: Project) => {
    let r = runners.get(p.id);
    if (!r) runners.set(p.id, (r = new JobRunner(p.path, () => effectiveSettings(store, p.id), browserChoice)));
    return r;
  };
  const projectOr404 = (id: number) => {
    const p = store.project(id);
    if (!p) throw new HttpError(404, "No such project");
    return p;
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
      hasScript: existsSync(p.path) && !!readScript(p.path),
      hasVideo: existsSync(p.path) && !!latestOutput(p.path),
      overrides: Object.keys(store.settings(p.id)).length,
    })),
  });

  const projectState = (p: Project) => {
    const output = existsSync(p.path) ? latestOutput(p.path) : null;
    return {
      project: p,
      overrides: store.settings(p.id),
      script: existsSync(p.path) ? readScript(p.path) : null,
      jobs: runner(p)
        .list()
        .map(({ log, ...job }) => ({ ...job, last: log.at(-1) ?? null })),
      output: output ? { name: path.basename(output), bytes: statSync(output).size, at: statSync(output).mtimeMs } : null,
    };
  };

  async function route(req: IncomingMessage, res: ServerResponse, url: URL) {
    const method = req.method ?? "GET";
    const at = (m: string, p: string) => method === m && url.pathname === p;

    if (at("GET", "/api/health")) return send(res, 200, { ok: true, version: VERSION });
    if (at("GET", "/api/app")) return send(res, 200, app());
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
    if (at("PUT", "/api/keys")) {
      const body = await readBody(req);
      if (!isKeyName(body.name)) throw new HttpError(400, "Unknown key name");
      if (body.value !== null && typeof body.value !== "string") throw new HttpError(400, '"value" must be text or null');
      setKey(body.name, typeof body.value === "string" ? body.value.trim() : null);
      return send(res, 200, maskedKeys());
    }
    if (at("POST", "/api/projects")) {
      const body = await readBody(req);
      const folder = projectFolder(body.path);
      const p = store.addProject(folder, body.name === undefined || body.name === "" ? path.basename(folder) || folder : projectName(body.name));
      ignoreWorkDir(folder);
      return send(res, 200, p);
    }
    if (at("POST", "/api/shutdown")) {
      send(res, 200, { ok: true });
      setImmediate(() => void running.close());
      return;
    }

    const m = /^\/api\/projects\/(\d+)(?:\/(settings|script|jobs|output)(?:\/([\w-]+))?)?$/.exec(url.pathname);
    if (!m) throw new HttpError(404, "Not found");
    const p = projectOr404(Number(m[1]));
    const [, , part, sub] = m;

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
    if (part === "script" && method === "PUT") return send(res, 200, writeScript(p.path, await readBody(req), effectiveSettings(store, p.id)));
    if (part === "jobs" && method === "POST" && !sub) {
      const body = await readBody(req);
      if (!isStep(body.step)) throw new HttpError(400, `"step" must be one of: ${Object.keys(STEPS).join(", ")}`);
      const job = runner(p).start(body.step, { aspect: typeof body.aspect === "string" ? body.aspect : undefined, page: typeof body.page === "string" ? body.page : undefined });
      return send(res, 202, job);
    }
    if (part === "jobs" && method === "GET" && sub) {
      const job = runner(p).get(sub);
      if (!job) throw new HttpError(404, "No such job");
      return send(res, 200, job);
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
      const file = req.method === "GET" ? files[url.pathname] : undefined;
      if (!file || !existsSync(file)) return send(res, 404, { error: "Not found" });
      res.setHeader("content-security-policy", "default-src 'self'; img-src 'self' data:; media-src 'self'; style-src 'self' 'unsafe-inline'");
      res.setHeader("x-content-type-options", "nosniff");
      return streamFile(req, res, file);
    }
    // The video element cannot send headers, so a project's /output also accepts the token as a query parameter.
    const given = req.headers["x-walklab-token"] ?? (url.pathname.endsWith("/output") ? url.searchParams.get("token") : undefined);
    if (!tokenMatches(given, token)) return send(res, 401, { error: "Missing or wrong token. Open the dashboard from the CLI." });

    route(req, res, url).catch((err: unknown) => {
      if (err instanceof HttpError) return send(res, err.status, { error: err.message });
      // Errors thrown by our own validation are written for the user; anything else is logged and hidden.
      if (err instanceof Error && !(err as NodeJS.ErrnoException).code) return send(res, 400, { error: err.message });
      console.error(err);
      send(res, 500, { error: "Something went wrong. See the server log." });
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const lock: Lock = { port: (server.address() as AddressInfo).port, token, pid: process.pid, version: VERSION };
  writeFileSync(lockFile(), JSON.stringify(lock), { mode: 0o600 });

  const running: Running = {
    url: `http://127.0.0.1:${lock.port}`,
    lock,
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
