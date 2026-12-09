import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { appFacts, detectServe, packageManager, startApp, type Serve } from "./app.js";

const project = (files: Record<string, string>): string => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "vw-app-"));
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), body);
  }
  return dir;
};

test("detectServe picks next, static build, start script, or nothing", () => {
  const next = project({ "package.json": JSON.stringify({ dependencies: { next: "16" } }), ".next/BUILD_ID": "x", "public/index.html": "" });
  assert.equal(detectServe(next)!.kind, "next");
  const exported = project({ "package.json": JSON.stringify({ dependencies: { next: "16" } }), ".next/BUILD_ID": "x", "out/index.html": "" });
  writeFileSync(path.join(exported, ".next", "export-detail.json"), JSON.stringify({ outDirectory: path.join(exported, "out"), success: true }));
  assert.deepEqual(detectServe(exported), { kind: "static", root: path.join(exported, "out") }); // output: "export" cannot run next start
  const vite = project({ "package.json": JSON.stringify({ devDependencies: { vite: "7" } }), "index.html": "src", "dist/index.html": "built" });
  assert.equal((detectServe(vite) as Extract<Serve, { kind: "static" }>).root, path.join(vite, "dist")); // the build, not the source index.html
  assert.equal(detectServe(project({ "package.json": JSON.stringify({ scripts: { start: "node server.js" } }) }))!.kind, "start");
  assert.equal(detectServe(project({ "package.json": "{}" })), null);
});

test("packageManager follows the lockfile", () => {
  assert.equal(packageManager(project({ "pnpm-lock.yaml": "" })), "pnpm");
  assert.equal(packageManager(project({ "yarn.lock": "" })), "yarn");
  assert.equal(packageManager(project({ "package-lock.json": "{}" })), "npm");
});

test("appFacts finds name, title, theme colour and icons", () => {
  const dir = project({
    "package.json": JSON.stringify({ name: "acme-web", dependencies: { next: "16" } }),
    "public/manifest.json": JSON.stringify({ name: "Acme", theme_color: "#123456" }),
    "app/layout.tsx": 'export const metadata = { title: "Acme Invoices" };',
    "app/icon.svg": "<svg/>",
  });
  const f = appFacts(dir);
  assert.equal(f.framework, "next");
  assert.equal(f.manifestName, "Acme");
  assert.equal(f.themeColor, "#123456");
  assert.deepEqual(f.titles, ["Acme Invoices (app/layout.tsx)"]);
  assert.deepEqual(f.iconFiles, [path.join(dir, "app", "icon.svg")]);
});

test("static server serves the build, falls back for client routes, and blocks paths outside it", async () => {
  // dist/about/ without an index.html, as Next's static export writes next to about.html
  const dir = project({ "dist/index.html": "home", "dist/about.html": "about", "dist/about/__next.txt": "rsc", "secret.txt": "nope" });
  const app = await startApp(dir);
  try {
    const get = async (p: string): Promise<[number, string]> => { const r = await fetch(app.url + p); return [r.status, await r.text()]; };
    assert.deepEqual(await get("/"), [200, "home"]);
    assert.deepEqual(await get("/about"), [200, "about"]);
    assert.deepEqual(await get("/dashboard/42"), [200, "home"]);
    assert.notEqual((await get("/%2e%2e/secret.txt"))[1], "nope");
    assert.notEqual((await get("/..%5csecret.txt"))[1], "nope");
  } finally {
    app.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("detectServe finds a built Tauri desktop app and keeps it on its own profile", () => {
  const conf = JSON.stringify({ productName: "Pad", identifier: "com.pad.app" });
  const cargo = '[package]\nname = "pad"\n\n[lib]\nname = "pad_lib"\n';
  const unbuilt = project({ "package.json": "{}", "src-tauri/tauri.conf.json": conf, "src-tauri/Cargo.toml": cargo, "dist/index.html": "" });
  assert.equal(detectServe(unbuilt), null); // never falls back to the web build, which has no desktop runtime
  const exe = process.platform === "win32" ? "pad.exe" : "pad";
  const built = project({ "package.json": "{}", "src-tauri/tauri.conf.json": conf, "src-tauri/Cargo.toml": cargo, [`src-tauri/target/walkthrough/release/${exe}`]: "" });
  const how = detectServe(built) as Extract<Serve, { kind: "tauri" }>;
  assert.equal(how.kind, "tauri");
  assert.equal(how.tauri.id, "com.pad.app.walkthrough");
  assert.equal(how.tauri.exe, path.join(built, "src-tauri", "target", "walkthrough", "release", exe));
});
