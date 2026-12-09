// MCP server over stdio for one project folder. Every tool talks to the dashboard server, so agents and people share one state.
// Agents never see or set API keys: people add them in the dashboard.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { api, dashboardUrl, type Lock, openProject } from "../core/daemon.js";
import { STEPS, type Job } from "../core/jobs.js";
import { CAPTION_FONTS } from "../engine/fonts.js";
import { SUBTITLE_MAX_WORDS } from "../engine/plan.js";
import { openUrl } from "../core/open.js";
import { VERSION } from "../paths.js";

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
Narrate sparingly: a subtitle is both the caption and the spoken line. Give one only to the steps that show something new, about one step in three, and leave routine steps (typing, filling fields, opening menus) silent. Each is one short sentence of at most ${SUBTITLE_MAX_WORDS} words; never split a sentence across steps. intro and outro: one short line each.
Settings (look, voice, music, length) come from the dashboard; do not put them in the script.
Captions, backgrounds and fonts are ready-made presets: pick them with update_settings, never write or edit video code.`;

type StepState = { state: "never" | "ok" | "stale"; changed: string[]; from?: number };

/** What the next "make" will run and what it keeps, from get_state's steps. */
export function rerunPlan(steps: Record<string, StepState>, voiceOff: boolean): string {
  const run: string[] = [];
  const kept: string[] = [];
  for (const [step, st] of Object.entries(steps)) {
    if (step === "voice" && voiceOff) continue;
    if (st.state === "ok") kept.push(step);
    else run.push(st.state === "never" ? `${step} (never run)` : `${step}${step === "record" && st.from ? ` from step ${st.from + 1}` : ""} (${st.changed.join(", ")})`);
  }
  if (!run.length) return "Everything is up to date; nothing to run.";
  return `Out of date: ${run.join("; ")}. Kept as they are: ${kept.join(", ") || "nothing"}. Run run_step "make" to update only these.`;
}

const FIX_GUIDE = 'To fix something the user reports, change only the wrong part of the script or settings and save it: the reply says which steps that makes out of date. Then run "make", which runs only those (a caption text change: voice for that line and render; a changed click: record from that step on, then render). Do not rewrite the script, outline pages again or run every step by hand.';

type Brief = { id: string; label: string; description: string };
type AppState = { registry: { captions: Brief[]; backgrounds: Brief[] }; keys: unknown; browsers: unknown };

const text = (value: unknown) => ({ content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] });

/**
 * The project folder: the one given on the command line, else the client's first workspace root, else the working folder.
 * Roots matter because some clients start MCP servers in the home or system folder, not the open project.
 */
async function projectFolder(server: McpServer, given: string | null): Promise<string> {
  if (given) return given;
  if (server.server.getClientCapabilities()?.roots) {
    const { roots } = await server.server.listRoots().catch(() => ({ roots: [] }));
    const root = roots.find((r) => r.uri.startsWith("file:"));
    if (root) return fileURLToPath(root.uri);
  }
  return process.cwd();
}

export async function runMcp(folder: string | null): Promise<void> {
  const server = new McpServer({ name: "walklab", version: VERSION });
  // The server and the project are looked up on first use, so the MCP handshake never waits for them.
  let opened: Promise<{ lock: Lock; id: number }> | null = null;
  const project = () => (opened ??= projectFolder(server, folder).then(openProject));
  const call = async <T>(route: string, init?: { method?: string; body?: unknown }) => {
    const { lock, id } = await project();
    return api<T>(lock, route.replace(":project", `/api/projects/${id}`), init);
  };

  /** After a change: what it made out of date, so the agent runs only that. */
  const whatChanged = async (): Promise<string> => {
    const state = await call<{ steps: Record<string, StepState>; settings: { voice?: { provider?: string } } }>(":project");
    return rerunPlan(state.steps, state.settings.voice?.provider === "none");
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
      description: "This project's settings (global settings plus its own overrides), script, jobs, latest video and versions, plus the available caption and background styles, browsers and which API keys are set (never their values). steps says, for build, voice, record and render, whether each is up to date ('ok'), out of date ('stale', with what changed) or never run. versions lists every rendered video (v1, v2, ...); 'current' marks the one matching the script and settings now.",
      inputSchema: {},
    },
    async () => {
      const app = await call<AppState>("/api/app");
      const proj = await call<Record<string, unknown>>(":project");
      const brief = (list: Brief[]) => list.map(({ id, label, description }) => ({ id, label, description }));
      return text({ ...proj, styles: { captions: brief(app.registry.captions), backgrounds: brief(app.registry.backgrounds) }, keys: app.keys, browsers: app.browsers });
    },
  );

  server.registerTool(
    "update_settings",
    {
      title: "Update settings",
      description: "Changes video settings, e.g. { aspect: '9:16', captionStyle: 'bold', captionSize: 1.2, captionFont: 'Poppins', background: 'midnight', maxSeconds: 45, quality: 'draft' }. captionSize: 0.8 small, 1 normal, 1.2 large, 1.4 extra large. captionFont: one of the caption fonts, all Google Fonts (downloaded once): " + CAPTION_FONTS.join(", ") + ". These are presets: never write or edit video code to change the look. scope 'project' (default) changes only this project; 'global' changes the default for every project. A null value removes a project override. Prefer letting the user choose in the dashboard.",
      inputSchema: { settings: z.record(z.string(), z.unknown()), scope: z.enum(["project", "global"]).default("project") },
    },
    async ({ settings, scope }) => {
      await call(scope === "global" ? "/api/settings" : ":project/settings", { method: "PUT", body: { settings } });
      return text(`Saved to the ${scope} settings. ${await whatChanged()}`);
    },
  );

  server.registerTool(
    "save_script",
    { title: "Save the video script", description: `Saves the walkthrough script for this project after checking it.\n\n${SCRIPT_GUIDE}`, inputSchema: { script: z.record(z.string(), z.unknown()) } },
    async ({ script }) => {
      await call(":project/script", { method: "PUT", body: script });
      return text(`Saved. For a new script, run the 'preview' step to show the user the timed script before recording. ${await whatChanged()}`);
    },
  );

  server.registerTool(
    "run_step",
    {
      title: "Run a step",
      description: `Starts one step in the background and returns a job id; poll job_status until it is done. Steps: ${Object.entries(STEPS)
        .map(([k, v]) => `${k} (${v.label})`)
        .join(", ")}. Usual order for a new video: build, snapshot (outline a page to find selectors; give page, e.g. "pricing"), save_script, preview, voice and record, then open_preview and confirm the quality with the user, then make (renders), then qa. A step that is already up to date is skipped unless force is true; use force for build after the app's code changed. ${FIX_GUIDE}`,
      inputSchema: {
        step: z.enum(Object.keys(STEPS) as [keyof typeof STEPS, ...(keyof typeof STEPS)[]]),
        page: z.string().max(300).optional().describe("snapshot only: path to outline, without the leading slash"),
        aspect: z.enum(["16:9", "1:1", "9:16"]).optional().describe("snapshot only"),
        force: z.boolean().optional().describe("run even when the step is up to date, e.g. build after the app's code changed"),
      },
    },
    async (args) => {
      const job = await call<Job>(":project/jobs", { method: "POST", body: args });
      return text({ job: job.id, step: job.step, state: job.state });
    },
  );

  server.registerTool(
    "open_preview",
    {
      title: "Preview the video",
      description:
        "Opens this project in the dashboard, whose player plays the video at once from the recording: nothing is encoded, so it is cheap. Needs a recording. It follows the script and settings as they change. Before a render, open it, tell the user the length and render times from get_state estimate, and ask which quality to render at (draft, standard, high: set with update_settings quality) before running make or render.",
      inputSchema: {},
    },
    async () => {
      await call(":project/props"); // fails with the reason (no recording yet) before anything opens
      const { lock, id } = await project();
      const url = dashboardUrl(lock, id);
      if (!(await openUrl(url))) return text(`Could not open a browser here. Ask the user to open ${url} and play the preview.`);
      return text("The preview is open in the dashboard. Ask the user whether it looks right and which quality to render at.");
    },
  );

  server.registerTool(
    "restore_version",
    {
      title: "Restore a version",
      description: "Puts back the script and settings of an earlier version (see get_state versions), e.g. after a change made the video worse. Then run the steps get_state shows as stale.",
      inputSchema: { number: z.number().int().min(1) },
    },
    async ({ number }) => {
      await call(`:project/versions/${number}/restore`, { method: "POST" });
      return text(`Restored v${number}'s script and settings. Check get_state for the steps to rerun.`);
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
