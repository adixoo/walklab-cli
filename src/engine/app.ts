// Builds the user's app for production and serves it locally, so the video never shows dev-mode overlays,
// watermarks or slow dev compiles. Also prints facts found in the code (name, icons, colours) for the code auditor.
// Usage: node app.js build <sourceDir>     fresh production build + facts
//        node app.js serve <sourceDir>     start the production server and print its URL (Ctrl+C to stop)
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { runMain } from "./main.js";

const READY_TIMEOUT_MS = 90000;
const STATIC_DIRS = ["dist", "build", "out", ".output/public", "."]; // where static builds land, "." = plain HTML site
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".mp4": "video/mp4", ".webm": "video/webm", ".txt": "text/plain" };

// package.json, manifests and tauri.conf.json are arbitrary user JSON.
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const readJson = (file: string): Json => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);

// Tauri desktop apps are built into their own folder with a separate app id, so the recording runs on a fresh
// profile and never shows or changes the user's real data.
const TAURI_TARGET = ["src-tauri", "target", "walkthrough"];
const TAURI_ORIGIN = "http://tauri.localhost"; // where Tauri 2 serves the app on Windows

export interface TauriApp { name: string; id: string; target: string; exe: string }
export type Serve =
  | { kind: "tauri"; tauri: TauriApp }
  | { kind: "next" }
  | { kind: "node"; entry: string }
  | { kind: "static"; root: string }
  | { kind: "start" };
export interface RunningApp { url: string; kind: Serve["kind"]; cdp?: string; stop: () => void }

/** The Tauri desktop setup of an app folder, or null when it is not a Tauri app. */
export function tauriApp(dir: string): TauriApp | null {
  const conf = readJson(path.join(dir, "src-tauri", "tauri.conf.json"));
  if (!conf) return null;
  const cargoFile = path.join(dir, "src-tauri", "Cargo.toml");
  const cargo = existsSync(cargoFile) ? readFileSync(cargoFile, "utf8") : "";
  const bin: string = /\[package\][^[]*?^name\s*=\s*"([^"]+)"/m.exec(cargo)?.[1] ?? conf.productName;
  const target = path.join(dir, ...TAURI_TARGET);
  return {
    name: conf.productName ?? bin,
    id: `${conf.identifier}.walkthrough`,
    target,
    exe: path.join(target, "release", process.platform === "win32" ? `${bin}.exe` : bin),
  };
}

/** Package manager from the lockfile. */
export function packageManager(dir: string): "pnpm" | "yarn" | "bun" | "npm" {
  if (existsSync(path.join(dir, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(path.join(dir, "yarn.lock"))) return "yarn";
  if (existsSync(path.join(dir, "bun.lockb")) || existsSync(path.join(dir, "bun.lock"))) return "bun";
  return "npm";
}

/** How to serve this app after its build: next start, a static folder, a Nuxt server, or the package's start script. */
export function detectServe(dir: string): Serve | null {
  const tauri = tauriApp(dir);
  if (tauri) return existsSync(tauri.exe) ? { kind: "tauri", tauri } : null;
  const pkg = readJson(path.join(dir, "package.json"));
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const staticDir = STATIC_DIRS.map((d) => path.join(dir, d)).find((d) => existsSync(path.join(d, "index.html")));
  const exported = readJson(path.join(dir, ".next", "export-detail.json")); // written by output: "export", which next start refuses
  if (deps.next && exported?.success && typeof exported.outDirectory === "string" && existsSync(exported.outDirectory)) return { kind: "static", root: exported.outDirectory };
  if (deps.next && existsSync(path.join(dir, ".next", "BUILD_ID"))) return { kind: "next" };
  if (existsSync(path.join(dir, ".output", "server", "index.mjs"))) return { kind: "node", entry: path.join(dir, ".output", "server", "index.mjs") };
  if (staticDir) return { kind: "static", root: staticDir };
  if (pkg?.scripts?.start) return { kind: "start" };
  return null;
}

/** Runs a package-manager command in the app folder. Fixed command words only, never user input. */
function run(pm: string, args: string[], dir: string, env: Record<string, string> = {}): void {
  const res = spawnSync(`${pm} ${args.join(" ")}`, { cwd: dir, stdio: "inherit", shell: true, env: { ...process.env, ...env } });
  if (res.status !== 0) throw new Error(`"${pm} ${args.join(" ")}" failed in ${dir}`);
}

/** Fresh production build: installs dependencies when missing, then runs the build script. */
export function buildApp(dir: string): void {
  const pkg = readJson(path.join(dir, "package.json"));
  if (!pkg) return; // plain HTML site, nothing to build
  const pm = packageManager(dir);
  if (!existsSync(path.join(dir, "node_modules"))) run(pm, ["install"], dir);
  const tauri = tauriApp(dir);
  if (tauri) {
    if (!pkg.scripts?.tauri) throw new Error('Tauri app without a "tauri" script in package.json; add "tauri": "tauri"');
    mkdirSync(tauri.target, { recursive: true });
    const override = path.join(tauri.target, "tauri.walkthrough.json");
    writeFileSync(override, JSON.stringify({ identifier: tauri.id }));
    run(pm, ["run", "tauri", "build", "--no-bundle", "--config", `"${override}"`], dir, { CARGO_TARGET_DIR: tauri.target });
    return;
  }
  if (pkg.scripts?.build) run(pm, ["run", "build"], dir, { NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" });
}

export const freePort = (): Promise<number> => new Promise((resolve, reject) => {
  const srv = net.createServer().once("error", reject).listen(0, "127.0.0.1", () => {
    const { port } = srv.address() as net.AddressInfo;
    srv.close(() => resolve(port));
  });
});

/** Static file server with single-page-app fallback. Paths are confined to root. */
function serveStatic(root: string, port: number): Promise<http.Server> {
  const base = path.resolve(root);
  const server = http.createServer((req, res) => {
    let rel: string;
    try { rel = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname); } catch { res.writeHead(400).end(); return; }
    let file = path.resolve(base, `.${rel}`);
    if (file !== base && !file.startsWith(base + path.sep)) { res.writeHead(403).end(); return; }
    if (existsSync(`${file}.html`) && !existsSync(path.join(file, "index.html"))) file = `${file}.html`; // Next export: about.html beside an about/ folder
    if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!existsSync(file) && !path.extname(rel)) file = path.join(base, "index.html"); // client-side routes
    if (!existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "content-type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

export function killTree(child: ChildProcess): void {
  if (child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else process.kill(-(child.pid as number), "SIGTERM");
}

/** Waits until url answers; stops the child when it never does. what names it in errors. */
export async function waitReady(url: string, child: ChildProcess, what = "The app's server"): Promise<void> {
  const fail = (message: string) => { killTree(child); return new Error(message); };
  const until = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw fail(`${what} stopped while starting (see output above)`);
    try {
      await fetch(url, { redirect: "manual" });
      return;
    } catch { /* not listening yet */ }
    await sleep(300);
  }
  throw fail(`${what} did not answer at ${url} within ${READY_TIMEOUT_MS / 1000} s`);
}

/** Starts the built app. Run buildApp first. */
export async function startApp(dir: string): Promise<RunningApp> {
  const how = detectServe(dir);
  if (!how) throw new Error(`Don't know how to serve ${dir}: no build output (dist, build, out, .next) and no "start" script`);
  const port = await freePort();
  if (how.kind === "tauri") return startDesktop(how.tauri, port);
  const url = `http://127.0.0.1:${port}`;
  if (how.kind === "static") {
    const server = await serveStatic(how.root, port);
    return { url, kind: how.kind, stop: () => { server.close(); } };
  }
  const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" };
  const opts = { cwd: dir, env, stdio: ["ignore", "ignore", "inherit"] as ["ignore", "ignore", "inherit"], detached: process.platform !== "win32" };
  const child = how.kind === "next"
    ? spawn(process.execPath, [path.join(dir, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(port), "-H", "127.0.0.1"], opts)
    : how.kind === "node"
      ? spawn(process.execPath, [how.entry], opts)
      : spawn(`${packageManager(dir)} run start`, { ...opts, shell: true });
  await waitReady(url, child);
  return { url, kind: how.kind, stop: () => killTree(child) };
}

/** App data folders of a Tauri app id. */
const profileDirs = (id: string): string[] => [process.env.APPDATA, process.env.LOCALAPPDATA].filter((d): d is string => !!d).map((d) => path.join(d, id));

/**
 * Opens the desktop app with its web view reachable over the DevTools protocol, on a fresh profile each time.
 * shortcut: Windows only (WebView2 has the DevTools protocol; macOS and Linux web views do not), say so when asked elsewhere.
 */
async function startDesktop(tauri: TauriApp, port: number): Promise<RunningApp> {
  if (process.platform !== "win32") throw new Error("Recording a desktop (Tauri) app works on Windows only");
  for (const d of profileDirs(tauri.id)) rmSync(d, { recursive: true, force: true }); // only the walkthrough's own profile
  const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` };
  const child = spawn(tauri.exe, [], { cwd: path.dirname(tauri.exe), env, stdio: ["ignore", "ignore", "inherit"] });
  const cdp = `http://127.0.0.1:${port}`;
  await waitReady(`${cdp}/json/version`, child);
  return { url: TAURI_ORIGIN, cdp, kind: "tauri", stop: () => killTree(child) };
}

/** Name, description, colours and icon files found in the code: hints for the code auditor. */
export function appFacts(dir: string): Record<string, unknown> & { framework?: string; manifestName?: string; themeColor?: string; titles?: string[]; iconFiles?: string[] } {
  const facts: Record<string, unknown> & { themeColor?: string; titles?: string[]; iconFiles?: string[] } = {};
  const pkg = readJson(path.join(dir, "package.json"));
  if (pkg) Object.assign(facts, { packageName: pkg.name, productName: pkg.productName, description: pkg.description });
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  facts.framework = ["next", "nuxt", "@sveltejs/kit", "@remix-run/react", "astro", "vite", "react-scripts", "@angular/core", "vue", "react"].find((d) => deps[d]) ?? (pkg ? "node" : "static html");
  for (const m of ["public/manifest.json", "public/site.webmanifest", "public/manifest.webmanifest", "static/manifest.json", "manifest.json"]) {
    const manifest = readJson(path.join(dir, m));
    if (manifest) Object.assign(facts, { manifest: m, manifestName: manifest.name ?? manifest.short_name, themeColor: manifest.theme_color, manifestIcons: manifest.icons?.map((i: { src: string }) => i.src) });
  }
  const titles: string[] = [];
  const layouts = ["app/layout", "src/app/layout", "pages/_document", "src/pages/_document", "pages/_app", "src/pages/_app"].flatMap((b) => ["tsx", "jsx", "ts", "js"].map((e) => `${b}.${e}`));
  for (const f of ["index.html", "public/index.html", "nuxt.config.ts", "src/app.html", ...layouts]) {
    const file = path.join(dir, f);
    if (!existsSync(file)) continue;
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/<title>([^<]{1,80})<\/title>|title:\s*["'`]([^"'`]{1,80})["'`]|name="theme-color"\s+content="([^"]+)"/g)) {
      if (m[3]) facts.themeColor ??= m[3];
      else titles.push(`${m[1] ?? m[2]} (${f})`);
    }
  }
  if (titles.length) facts.titles = titles;
  const tauri = tauriApp(dir);
  if (tauri) facts.desktopApp = `Tauri: ${tauri.name}`;
  const iconDirs = ["public", "static", "src/app", "app", "src/assets", "assets", "."];
  facts.iconFiles = iconDirs.flatMap((d) => {
    const full = path.join(dir, d);
    return existsSync(full) ? readdirSync(full).filter((f) => /^(favicon|icon|apple-icon|apple-touch-icon|logo)[\w.-]*\.(svg|png|ico|jpe?g|webp)$/i.test(f)).map((f) => path.join(full, f)) : [];
  });
  return facts;
}

/** The CLI: `build <sourceDir>` or `serve <sourceDir>`. */
export async function appCommand([cmd, dir]: string[]): Promise<void> {
  if (!["build", "serve"].includes(cmd) || !dir) throw new Error("Usage: node app.js build|serve <sourceDir>");
  const src = path.resolve(dir);
  if (!existsSync(src) || !statSync(src).isDirectory()) throw new Error(`Not a folder: ${src}`);
  if (cmd === "build") {
    const t = Date.now();
    buildApp(src);
    const how = detectServe(src);
    if (!how) throw new Error("Build finished but no way to serve it was found (no dist/build/out/.next, no start script, no desktop app)");
    console.log(`\n✓ Production build ready in ${((Date.now() - t) / 1000).toFixed(0)} s, served as: ${how.kind}`);
    console.log(`FACTS ${JSON.stringify(appFacts(src))}`);
    return;
  }
  const app = await startApp(src);
  console.log(`✓ ${app.kind} server: ${app.url}  (Ctrl+C to stop)`);
  process.on("SIGINT", () => { app.stop(); process.exit(0); });
}

runMain(import.meta.url, () => appCommand(process.argv.slice(2)));
