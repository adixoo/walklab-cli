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

Or let your agent do the setup: ask it to *"Install walklab by following its INSTALL.md"*. [INSTALL.md](INSTALL.md) tells
AI apps how to register walklab in Claude Code, Cursor, Windsurf, VS Code, Codex, Gemini CLI and Claude Desktop.

Installing globally (`npm i -g walklab`, or pnpm, yarn or bun) makes later starts instant, because the
first `npx` run downloads Remotion and its renderer (a few hundred MB).

Needs Node.js 22.13+ or 24+ (for the built-in SQLite).

## How it works

| Who | Does |
|---|---|
| **You**, in the dashboard | Projects, and for each one or for all of them: shape (16:9, 9:16, 1:1), length, frame, zoom, caption style, size and font (a short list of popular sans-serif Google fonts, downloaded once and then used offline), background, voice, music, recording browser, API keys |
| **Your agent**, over MCP | Builds the app, outlines pages to find selectors, writes the script, then runs voice, record, render and QA |
| **walklab** | Production build, browser recording with loading time cut out, Remotion render |

One background server runs the dashboard for all your projects, and every agent's MCP server talks to it, so a
choice you make in the dashboard is what the agent sees, and the other way round.

### Projects and settings

Each app folder is a project. The sidebar lists them all; add one with **+** (a folder on this computer, or clone a
repo: it uses GitHub CLI when it is signed in, so private repos work, and git otherwise), or by running `npx walklab`
in its folder. Removing a project deletes its walklab files (the `.walklab` folder: script, recordings, videos and
versions) and its settings; your app's own code is never touched.

Settings live in two layers. **Settings** in the sidebar holds the global ones, used by every project. A project's
**Video settings** tab can change any of them for that project alone; each changed setting is marked *This project*,
with **Use global** to hand it back. Anything nobody chose uses the built-in defaults.

Projects and settings are stored in a SQLite database, `studio.db`, in your user folder (see API keys below). They
are per computer and are not written into your project.

### Preview and quality before the render

Rendering is the slow part, so before it the project page shows how long the video will be and how long a render takes
on this computer at each quality:

- **Draft**: half size at 30 fps, for checking.
- **Standard**: full size.
- **High**: full size, least compression, for the final copy.

The length comes from the recording where it is still good. Steps that are not recorded yet are guessed from the
script and voice clips, adjusted to how fast this app went in the steps already recorded. Render times start from
typical speeds and then follow this computer's own renders.

The project page's **Preview** plays the video at once with Remotion's player: nothing is encoded. It follows every
change to the script or settings, so a caption fix shows up without a new render. Agents use `open_preview` to open it
and ask which quality to render at.

### Versions and out-of-date steps

Every finished render becomes the project's next version: v1, v2, and so on. Each keeps its own copy of the video,
the script and settings that made it, and a note of what changed since the one before. The project page shows which
version is current, plays any of them, and can **Restore** one (its script and settings come back) or delete it.

Build, voice, record and render remember what they last ran with. After a change, only the steps it affects are marked
**Out of date**, with what changed, and **Update video** runs just those, in order:

- Caption text, callouts, caption style, size or font, background, music, quality, zoom off or lighter: render only.
- A spoken line that changed: voice for that line, then render. If the line got longer than its step's time on screen,
  the recording is redone from that step.
- A changed or added step: the recording is redone **from that step on**. walklab replays the steps before it off
  camera to reach the same screen, checks that the screen matches the earlier recording, and joins the new part on.
  If the app looks different there (its data changed, say), it records everything again.
- A new shape or frame, or a deeper zoom than the recording is sharp for: a full new recording.

A step started on its own that is already up to date is skipped (agents can pass `force`; the dashboard's step buttons
always run). Agents see the same in `get_state`, and `save_script` / `update_settings` reply with what is now out of
date, so a fix never means starting over.

### Files in your project

- `.walklab/`: script, recordings and the rendered video. Added to `.gitignore` for you.
- `.walklab/versions/`: the video of each version (`v1.mp4`, `v2.mp4`, ...).

### API keys

Paid voices (ElevenLabs, Sarvam) need a key. In the dashboard's Settings, pick the provider, give the key a name
and paste it. You can save several keys per provider: mark one as in use there, or pick a different one in a
project's Voice setting. Keys are saved in your user folder
(`%APPDATA%\walklab` on Windows, `~/Library/Application Support/walklab` on macOS,
`~/.config/walklab` on Linux; `WALKLAB_HOME` overrides it), never in your project, and never shown to the agent. The environment
variables `ELEVENLABS_API_KEY` and `SARVAM_API_KEY` are used when no key is saved for that provider. No key is needed for
"No voice" or Piper (free, offline).

### Recording browser

walklab records with Chrome Headless Shell when it is downloaded (one click in the dashboard, about 100 MB,
also downloaded on the first render). Otherwise it uses an installed Chrome, Edge, Brave or Chromium. Safari and
Firefox cannot be driven for recording; the dashboard lists them so you know why they are skipped.

On Windows, when Chrome, Edge or Brave is installed, walklab records the
app in its own window instead, at a steady 60 fps: a browser window opens on your screen while it records. Leave it open
and don't resize or minimize it. The page is drawn as large as the screen allows, up to 2×; if the screen is smaller than
the video's page, walklab falls back to the headless recording above.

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
| `get_state` | Settings, script, styles, browsers, which keys are set, jobs, latest video, versions, which steps are out of date, predicted length and render times |
| `open_preview` | Opens the project in the dashboard, whose player plays the video before paying for a render |
| `update_settings` | Changes this project's settings, or the global ones with `scope: "global"` |
| `save_script` | Validates and saves the video script |
| `run_step` | Starts `make` (only the out-of-date steps), `build`, `snapshot`, `preview`, `voice`, `record`, `render`, `qa` or `browser` |
| `job_status` | State and recent output of a step |
| `restore_version` | Puts back an earlier version's script and settings |

## Styles

Caption styles, backgrounds and music live in [`registry/`](registry/README.md), apart from the code, so they can
be updated on their own. Add a style by dropping a JSON file into `registry/captions/` or `registry/backgrounds/`.

## Security

The dashboard server listens on `127.0.0.1` only, on port 4747 (or the next free one up to 4756; `walklab serve --port N`
to choose). Every API call needs a random token that the CLI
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
- `src/core/`: SQLite store (projects, settings, versions), key store, browsers, jobs, versions and out-of-date steps, style registry
- `src/engine/`: build, snapshot, voice, record, render and QA steps
- `capture/`: Rust window recorder, the default way to record on Windows (the npm package ships it prebuilt as `capture/bin/walklab-capture.exe`; from source, run `npm run build:capture`, which needs Rust. Without it, or with `record.js --screencast`, walklab uses Chrome's screencast)
- `remotion/`: the video scenes
- `web/`: the dashboard (React 19, Tailwind, shadcn/ui components in `web/src/components/ui`, Motion); `npm run build` bundles it into `web/dist` with Vite

### Releasing

Versions follow [Changesets](https://changesets.dev). With a change, run `npm run changeset` and describe it; to release,
`npm run release:version` bumps `package.json` and writes [CHANGELOG.md](CHANGELOG.md).

## Licences

walklab is MIT. It renders with [Remotion](https://www.remotion.dev), which is free for individuals and
companies of up to 3 people; larger companies need a [Remotion company licence](https://www.remotion.dev/license).
Voice providers and voice models have their own terms.
