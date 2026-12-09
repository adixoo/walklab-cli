# walklab

Turn your web app into a narrated walkthrough video. You pick the look in a local dashboard; your AI agent writes the
script and runs the steps with walklab's commands. Works with Claude Code, Codex, Cursor or any agent that can run
terminal commands.

```
 intro card  →  your app, recorded in a browser frame  →  outro card
               auto zoom · captions · voice · music · pointer and clicks
```

## Install

You need [Node.js](https://nodejs.org) 22.13+ or 24+ (check with `node --version`). Windows, macOS and Linux all work;
on Windows walklab records with its own native recorder, which comes in the package.

**Install it globally** (recommended: later starts are instant):

```sh
npm i -g walklab        # or: pnpm add -g walklab · yarn global add walklab · bun add -g walklab
walklab --version
```

Update later with `npm i -g walklab@latest`.

**Or run it without installing**, by putting `npx` in front of every command:

```sh
npx -y walklab --version
```

The first `npx` run downloads walklab and Remotion's renderer (a few hundred MB), so it takes a while; later runs use
the cache.

> **Windows PowerShell says "running scripts is disabled on this system"?** Use `npm.cmd` and `npx.cmd` instead of
> `npm` and `npx` (for example `npm.cmd i -g walklab`). They do the same thing without changing any Windows setting.

## Quick start

1. In your app's folder, open the dashboard: `walklab` (or `npx -y walklab`). It adds the folder as a project.
2. Give your agent the **walklab skill** once. It explains the commands, the workflow and the script format. In
   Claude Code:

   ```sh
   claude plugin marketplace add adixoo/walklab-skill
   claude plugin install walklab@walklab
   ```

   For Codex, Cursor and other agents, see the [skill's README](https://github.com/adixoo/walklab-skill#readme).
3. Ask your agent: *"Make a walkthrough video of this app with walklab."*

With the skill, the agent reads your app first, tells you what it thinks the app does and proposes one video: who it is
for, the one job it follows and the screens it shows. It writes the script only after you agree, and voices, records or
renders only after you approve the script. If walklab is not installed yet, the skill asks you before installing it.
Agents without the skill get a short version of this in `walklab help`.

## How it works

| Who | Does |
|---|---|
| **You**, in the dashboard | Projects, and for each one or for all of them: shape (16:9, 9:16, 1:1), length, frame, zoom, caption style and size, font (one font for the captions and the intro and outro cards; a short list of popular sans-serif Google fonts, downloaded once and then used offline), background, voice, music, recording browser, API keys |
| **Your agent**, with walklab's commands | Builds the app, outlines pages to find selectors, writes the script, then runs voice, record, render and QA |
| **walklab** | Production build, browser recording with loading time cut out, Remotion render |

One background server runs the dashboard for all your projects, and every agent command talks to it, so a choice
you make in the dashboard is what the agent sees, and the other way round.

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
change to the script or settings, so a caption fix shows up without a new render. Agents open it with `walklab`
and ask which quality to render at.

### Versions and out-of-date steps

Every finished render becomes the project's next version: v1, v2, and so on. Each keeps its own copy of the video,
the script and settings that made it, and a note of what changed since the one before. The project page shows which
version is current, plays any of them, and can **Restore** one (its script and settings come back) or delete it.

Build, voice, record and render remember what they last ran with. After a change, only the steps it affects are marked
**Out of date**, with what changed, and **Update video** runs just those, in order:

- Caption text, callouts, caption style or size, font, background, music, quality, zoom off or lighter: render only.
- A spoken line that changed: voice for that line, then render. If the line got longer than its step's time on screen,
  the recording is redone from that step.
- A changed or added step: the recording is redone **from that step on**. walklab replays the steps before it off
  camera to reach the same screen, checks that the screen matches the earlier recording, and joins the new part on.
  If the app looks different there (its data changed, say), it records everything again.
- A new shape or frame, or a deeper zoom than the recording is sharp for: a full new recording.

A step started on its own that is already up to date is skipped (agents can pass `--force`; the dashboard's step buttons
always run). Agents see the same in `walklab state`, and `walklab script` / `walklab set` reply with what is now out of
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
walklab [folder]                    open the dashboard; the folder (or an app in this folder) is added as a project
walklab doctor                      check Node, browsers and API keys
walklab stop                        stop the background server
walklab serve                       run the server in the foreground (debugging; --port N)
```

For agents, run in the app's folder:

```
walklab state                       settings, script, steps (up to date or not), versions, styles, as JSON
walklab set key=value... [--global] change settings (null removes a project override)
walklab script <file | ->           validate and save the video script
walklab run <step> [--force]        run a step and wait for it: build, snapshot (--page p --aspect a), preview,
                                    voice, record, render, qa, or make (only the out-of-date steps)
walklab job [id]                    wait for a job (the latest by default) and print its output
walklab restore <n>                 bring back version n's script and settings
```

`set`, `script` and `restore` reply with the steps that are now out of date. `run` exits with code 1 when the step
fails; if the command is stopped, the step keeps running and `walklab job` waits for it again.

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
- `src/agent.ts`: the agent commands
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
