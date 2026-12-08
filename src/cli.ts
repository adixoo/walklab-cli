#!/usr/bin/env node
// walklab: open the dashboard, run the MCP server, or check this machine.
import { existsSync } from "node:fs";
import path from "node:path";

const [major, minor] = process.versions.node.split(".").map(Number);
if (!(major > 22 || (major === 22 && minor >= 13))) {
  console.error(`walklab needs Node.js 22.13+ or 24+. You have ${process.versions.node}. Get the LTS from https://nodejs.org`);
  process.exit(1);
}

const HELP = `walklab — turn your web app into a narrated walkthrough video

Usage
  walklab [ui] [folder]     open the dashboard; a folder (or an app in this folder) is added as a project
  walklab mcp [folder]      run the MCP server for AI agents (stdio), for this folder's project
  walklab doctor            check Node, browsers and API keys
  walklab stop              stop the dashboard server
  walklab serve             run the dashboard server in the foreground (debugging; --port N)

Add it to an agent:  claude mcp add walklab -- npx -y walklab mcp`;

const argv = process.argv.slice(2);
const portAt = argv.indexOf("--port");
const port = portAt >= 0 ? Number(argv.splice(portAt, 2)[1]) : 0;
const [command = "ui", ...rest] = argv;
const folder = (arg?: string) => path.resolve(arg ?? process.cwd());

async function main(): Promise<void> {
  switch (command) {
    case "-h":
    case "--help":
    case "help":
      console.log(HELP);
      return;
    case "-v":
    case "--version": {
      const { VERSION } = await import("./server/server.js");
      console.log(VERSION);
      return;
    }
    case "serve": {
      const { serve } = await import("./server/server.js");
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("--port must be a number from 1 to 65535");
      const running = await serve(port);
      console.log(`Dashboard server at ${running.url}`);
      const stop = () => void running.close().then(() => process.exit(0));
      process.on("SIGINT", stop);
      process.on("SIGTERM", stop);
      return;
    }
    case "mcp": {
      const { runMcp } = await import("./mcp/server.js");
      await runMcp(folder(rest[0]));
      return;
    }
    case "stop": {
      const { api, readLock } = await import("./core/daemon.js");
      const lock = readLock();
      if (!lock) return console.log("The dashboard server is not running.");
      await api(lock, "/api/shutdown", { method: "POST" }).catch(() => undefined);
      console.log("Stopped.");
      return;
    }
    case "doctor": {
      const { listBrowsers, pickBrowser } = await import("./core/browsers.js");
      const { maskedKeys } = await import("./core/keys.js");
      const line = (ok: boolean, label: string, detail: string) => console.log(`${ok ? "✓" : "✗"} ${label.padEnd(18)} ${detail}`);
      line(true, "Node.js", process.versions.node);
      const using = pickBrowser();
      line(!!using, "Recording browser", using ? `${using.name} (${using.path})` : "none: open the dashboard to download the built-in recorder");
      for (const b of listBrowsers().filter((b) => !b.chromium)) line(false, b.name, "found, but only Chromium browsers can record");
      for (const [name, k] of Object.entries(maskedKeys())) line(k.set, name, k.set ? `set (${k.from}) ${k.hint}` : "not set (optional: add it in the dashboard)");
      return;
    }
    case "ui":
    default: {
      const given = command === "ui" ? rest[0] : command;
      const project = folder(given);
      // Without an explicit folder, only add the current one when it looks like an app (not, say, the home folder).
      const add = !!given || ["package.json", "index.html"].some((f) => existsSync(path.join(project, f)));
      const { dashboardUrl, ensureDaemon, openProject } = await import("./core/daemon.js");
      const { openUrl } = await import("./core/open.js");
      const url = add ? await openProject(project).then(({ lock, id }) => dashboardUrl(lock, id)) : dashboardUrl(await ensureDaemon());
      const opened = await openUrl(url);
      console.log(opened ? `Dashboard open${add ? ` for ${project}` : ""}` : `Open this in your browser:\n${url}`);
    }
  }
}

main().catch((err: unknown) => {
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
