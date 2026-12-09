#!/usr/bin/env node
// walklab: open the dashboard, make videos from an AI agent's commands, or check this machine.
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
  walklab doctor            check Node, browsers and API keys
  walklab stop              stop the dashboard server
  walklab serve             run the dashboard server in the foreground (debugging; --port N)

For AI agents, run in the app's folder (the walklab skill explains the workflow and the script format)
  walklab state                       settings, script, steps (up to date or not), versions, styles, as JSON
  walklab set key=value... [--global] change settings, e.g. aspect=9:16 captionSize=1.2 (null removes a project override)
  walklab script <file | ->           save the video script (video.json format)
  walklab run <step> [--force]        run a step and wait for it: build, snapshot, preview, voice, record, render, qa, make
              [--page p] [--aspect a] snapshot only: the page to outline and its shape
  walklab job [id]                    wait for a job (the latest by default) and print its output
  walklab restore <n>                 bring back version n's script and settings

Making a video (the short version of the skill's workflow)
  1. Read the app: what it is, who uses it, the one job the video follows, the screen where that job pays off
  2. Tell the user what the app does and propose the video (who it is for, the job, the screens, the length); wait for their OK
  3. run build, snapshot each page for selectors, write the script, save it with "walklab script", run preview
  4. Show the user the script and wait for their OK before voice, record or make
  Lines say what the viewer gets, not what the screen is: "You see who still owes you", not "This is the clients page"`;

const argv = process.argv.slice(2);
const portAt = argv.indexOf("--port");
const port = portAt >= 0 ? Number(argv.splice(portAt, 2)[1]) : null;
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
    case "--version":
    case "version": {
      const { VERSION } = await import("./paths.js");
      console.log(VERSION);
      return;
    }
    case "serve": {
      const { serve } = await import("./server/server.js");
      if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new Error("--port must be a number from 1 to 65535");
      const running = await serve(port);
      console.log(`Dashboard server at ${running.url}`);
      const stop = () => void running.close().then(() => process.exit(0));
      process.on("SIGINT", stop);
      process.on("SIGTERM", stop);
      return;
    }
    case "state":
    case "set":
    case "script":
    case "run":
    case "job":
    case "restore": {
      const { runAgent } = await import("./agent.js");
      await runAgent(command, rest);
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
      for (const p of maskedKeys()) {
        const using = p.keys.find((k) => k.active);
        const detail = using ? `"${using.label}" ${using.hint}${p.keys.length > 1 ? ` (${p.keys.length} saved)` : ""}` : p.envHint ? `${p.env} ${p.envHint}` : "no key (optional: add one in the dashboard)";
        line(!!using || !!p.envHint, p.label, detail);
      }
      return;
    }
    case "ui":
    default: {
      const given = command === "ui" ? rest[0] : command;
      const project = folder(given);
      if (given && !existsSync(project)) throw new Error(`"${given}" is not a command or a folder. Run walklab help.`);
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
  process.exitCode = 1; // not process.exit(): on Windows it can abort while fetch sockets are still closing
});
