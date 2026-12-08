# walklab

Turn your web app into a narrated walkthrough video. You pick the look in a local dashboard; your AI agent writes the
script and runs the steps over MCP. Works with Claude Code, Cursor, Windsurf, Codex or any MCP client.

```
 intro card  →  your app, recorded in a browser frame  →  outro card
               auto zoom · captions · voice · music · pointer and clicks
```

## Quick start

In your app's folder:

```sh
npx walklab
```

That opens the dashboard and adds the folder as a project. Then connect your agent once:

```sh
claude mcp add walklab -- npx -y walklab mcp
```

Other agents take the same command in their MCP settings:

```json
{ "mcpServers": { "walklab": { "command": "npx", "args": ["-y", "walklab", "mcp"] } } }
```

Then ask your agent: *"Make a walkthrough video of this app with walklab."*

Installing globally (`npm i -g walklab`, or pnpm, yarn or bun) makes later starts instant, because the
first `npx` run downloads Remotion and its renderer (a few hundred MB).

Needs Node.js 22.13+ or 24+ (for the built-in SQLite).

## How it works

| Who | Does |
|---|---|
| **You**, in the dashboard | Projects, and for each one or for all of them: shape (16:9, 9:16, 1:1), length, frame, zoom, caption style, background, voice, music, recording browser, API keys |
| **Your agent**, over MCP | Builds the app, outlines pages to find selectors, writes the script, then runs voice, record, render and QA |
| **walklab** | Production build, browser recording with loading time cut out, Remotion render |

One background server runs the dashboard for all your projects, and every agent's MCP server talks to it, so a
choice you make in the dashboard is what the agent sees, and the other way round.

### Projects and settings

Each app folder is a project. The sidebar lists them all; add one with **+**, or by running `npx walklab`
in its folder. Removing a project only forgets it: its folder and videos stay on disk.

Settings live in two layers. **Settings** in the sidebar holds the global ones, used by every project. A project's
**Video settings** tab can change any of them for that project alone; each changed setting is marked *This project*,
with **Use global** to hand it back. Anything nobody chose uses the built-in defaults.

Projects and settings are stored in a SQLite database, `studio.db`, in your user folder (see API keys below). They
are per computer and are not written into your project.

### Files in your project

- `.walklab/`: script, recordings and the rendered video. Added to `.gitignore` for you.

### API keys

Paid voices (ElevenLabs, Sarvam) need a key. Paste it in the dashboard. It is saved in your user folder
(`%APPDATA%\walklab` on Windows, `~/Library/Application Support/walklab` on macOS,
`~/.config/walklab` on Linux; `WALKLAB_HOME` overrides it), never in your project, and never shown to the agent. The environment
variables `ELEVENLABS_API_KEY` and `SARVAM_API_KEY` work too. No key is needed for "No voice" or Piper (free, offline).

### Recording browser

walklab records with Chrome Headless Shell when it is downloaded (one click in the dashboard, about 100 MB,
also downloaded on the first render). Otherwise it uses an installed Chrome, Edge, Brave or Chromium. Safari and
Firefox cannot be driven for recording; the dashboard lists them so you know why they are skipped.

## Commands

```
walklab [folder]          open the dashboard; the folder (or an app in this folder) is added as a project
walklab mcp [folder]      MCP server for agents (stdio), for that folder's project
walklab doctor            check Node, browsers and API keys
walklab stop              stop the background server
walklab serve             run the server in the foreground (debugging; --port N)
```

### MCP tools

| Tool | Does |
|---|---|
| `open_dashboard` | Opens the dashboard in the user's browser |
| `get_state` | Settings, script, styles, browsers, which keys are set, jobs, latest video |
| `update_settings` | Changes this project's settings, or the global ones with `scope: "global"` |
| `save_script` | Validates and saves the video script |
| `run_step` | Starts `build`, `snapshot`, `preview`, `voice`, `record`, `render`, `qa` or `browser` |
| `job_status` | State and recent output of a step |

## Styles

Caption styles, backgrounds and music live in [`registry/`](registry/README.md), apart from the code, so they can
be updated on their own. Add a style by dropping a JSON file into `registry/captions/` or `registry/backgrounds/`.

## Security

The dashboard server listens on `127.0.0.1` only, on a random port. Every API call needs a random token that the CLI
hands to the browser in the URL fragment. It also rejects requests whose `Host` or `Origin` is not this machine, so
other websites cannot reach it.

## Development

```sh
npm install
npm run typecheck
npm test
npm run dev -- serve --port 4848
```

- `src/cli.ts`: commands
- `src/server/`: dashboard server and request guard
- `src/mcp/`: MCP tools
- `src/core/`: SQLite store (projects, settings), key store, browsers, jobs, style registry
- `src/engine/`: build, snapshot, voice, record, render and QA steps
- `remotion/`: the video scenes
- `web/`: the dashboard

## Licences

walklab is MIT. It renders with [Remotion](https://www.remotion.dev), which is free for individuals and
companies of up to 3 people; larger companies need a [Remotion company licence](https://www.remotion.dev/license).
Voice providers and voice models have their own terms.
