// MCP server over stdio for one project folder. Every tool talks to the dashboard server, so agents and people share one state.
// Agents never see or set API keys: people add them in the dashboard.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { api, dashboardUrl, type Lock, openProject } from "../core/daemon.js";
import { STEPS, type Job } from "../core/jobs.js";
import { openUrl } from "../core/open.js";
import { VERSION } from "../server/server.js";

const SCRIPT_GUIDE = `A script is the video.json object:
{
  "app": { "name": "Acme", "tagline": "Invoices in one click", "icon": "public/logo.svg", "color": "#2f6fed", "link": "acme.com" },
  "intro": "Spoken line over the intro card.",
  "url": "/",
  "steps": [
    { "action": "goto", "subtitle": "Spoken and captioned line." },
    { "action": "click", "target": "#nav-reports", "label": "Reports", "subtitle": "..." },
    { "action": "hover", "target": "#pricing .card", "label": "the pricing cards", "subtitle": "...", "callout": "Three plans" }
  ],
  "outro": "Spoken line over the outro card."
}
Actions: goto (url: a path), click, hover, type (text), press (key), scroll (by px), scrollTo, wait (ms).
Optional per step: label, subtitle, subtitlePosition (top|bottom), holdMs, zoom (false to skip), highlight (bool), callout (<= 40 chars).
Settings (look, voice, music, length) come from the dashboard; do not put them in the script.`;

type Brief = { id: string; label: string; description: string };
type AppState = { registry: { captions: Brief[]; backgrounds: Brief[] }; global: Record<string, unknown>; keys: unknown; browsers: unknown; defaults: unknown };

const text = (value: unknown) => ({ content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] });

export async function runMcp(folder: string): Promise<void> {
  const server = new McpServer({ name: "walklab", version: VERSION });
  // The server and the project are looked up on first use, so the MCP handshake never waits for them.
  let opened: Promise<{ lock: Lock; id: number }> | null = null;
  const project = () => (opened ??= openProject(folder));
  const call = async <T>(route: string, init?: { method?: string; body?: unknown }) => {
    const { lock, id } = await project();
    return api<T>(lock, route.replace(":project", `/api/projects/${id}`), init);
  };

  server.registerTool(
    "open_dashboard",
    {
      title: "Open the dashboard",
      description: "Opens the walklab dashboard on this project in the user's browser, where they pick captions, background, voice, music and the recording browser, and add API keys. Ask the user to choose there before rendering.",
      inputSchema: {},
    },
    async () => {
      const { lock, id } = await project();
      const url = dashboardUrl(lock, id);
      return text((await openUrl(url)) ? "Opened the dashboard in the user's browser." : `Could not open a browser here. Ask the user to open: ${url}`);
    },
  );

  server.registerTool(
    "get_state",
    {
      title: "Get project state",
      description: "This project's settings (global settings plus its own overrides), script, jobs and latest video, plus the available caption and background styles, browsers and which API keys are set (never their values).",
      inputSchema: {},
    },
    async () => {
      const app = await call<AppState>("/api/app");
      const proj = await call<Record<string, unknown>>(":project");
      const brief = (list: Brief[]) => list.map(({ id, label, description }) => ({ id, label, description }));
      const settings = { ...(app.defaults as object), ...app.global, ...(proj.overrides as object) };
      return text({ ...proj, settings, styles: { captions: brief(app.registry.captions), backgrounds: brief(app.registry.backgrounds) }, keys: app.keys, browsers: app.browsers });
    },
  );

  server.registerTool(
    "update_settings",
    {
      title: "Update settings",
      description: "Changes video settings, e.g. { aspect: '9:16', captionStyle: 'bold', background: 'midnight', maxSeconds: 45 }. scope 'project' (default) changes only this project; 'global' changes the default for every project. A null value removes a project override. Prefer letting the user choose in the dashboard.",
      inputSchema: { settings: z.record(z.string(), z.unknown()), scope: z.enum(["project", "global"]).default("project") },
    },
    async ({ settings, scope }) => {
      await call(scope === "global" ? "/api/settings" : ":project/settings", { method: "PUT", body: { settings } });
      return text(`Saved to the ${scope} settings.`);
    },
  );

  server.registerTool(
    "save_script",
    { title: "Save the video script", description: `Saves the walkthrough script for this project after checking it.\n\n${SCRIPT_GUIDE}`, inputSchema: { script: z.record(z.string(), z.unknown()) } },
    async ({ script }) => {
      await call(":project/script", { method: "PUT", body: script });
      return text("Saved. Run the 'preview' step to show the user the timed script before recording.");
    },
  );

  server.registerTool(
    "run_step",
    {
      title: "Run a step",
      description: `Starts one step in the background and returns a job id; poll job_status until it is done. Steps: ${Object.entries(STEPS)
        .map(([k, v]) => `${k} (${v.label})`)
        .join(", ")}. Usual order: build, snapshot (outline a page to find selectors; give page, e.g. "pricing"), save_script, preview, voice, record, render, qa.`,
      inputSchema: {
        step: z.enum(Object.keys(STEPS) as [keyof typeof STEPS, ...(keyof typeof STEPS)[]]),
        page: z.string().max(300).optional().describe("snapshot only: path to outline, without the leading slash"),
        aspect: z.enum(["16:9", "1:1", "9:16"]).optional().describe("snapshot only"),
      },
    },
    async (args) => {
      const job = await call<Job>(":project/jobs", { method: "POST", body: args });
      return text({ job: job.id, step: job.step, state: job.state });
    },
  );

  server.registerTool(
    "job_status",
    {
      title: "Job status",
      description: "State of a job and the last lines of its output. Lines starting with ✗ are errors to fix.",
      inputSchema: { id: z.string().max(64), lines: z.number().int().min(1).max(200).default(25) },
    },
    async ({ id, lines }) => {
      const job = await call<Job>(`:project/jobs/${encodeURIComponent(id)}`);
      return text({ ...job, log: job.log.slice(-lines) });
    },
  );

  await server.connect(new StdioServerTransport());
}
