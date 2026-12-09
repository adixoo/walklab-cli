<div align="center">

# walklab

**Turn your web app into a narrated walkthrough video.**<br>
Your AI agent writes the script and runs the steps. You pick the look in a local dashboard.

[![npm version](https://img.shields.io/npm/v/walklab?color=2f6fed&label=npm)](https://www.npmjs.com/package/walklab)
[![node](https://img.shields.io/node/v/walklab?color=339933)](https://nodejs.org)
[![license](https://img.shields.io/npm/l/walklab?color=6e40c9)](LICENSE)
[![platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-555)](#install)

[Install](#install) · [Quick start](#quick-start) · [Features](#features) · [Commands](#commands) · [Why walklab](#why-walklab)

</div>

```
 intro card  →  your app, recorded in a browser frame  →  outro card
               auto zoom · captions · voice · music · pointer and clicks
```

Works with Claude Code, Codex, Cursor or any agent that can run terminal commands.

## Install

You need [Node.js](https://nodejs.org) 22.13+ or 24+ (check with `node --version`).

### For people

| | Command | When |
|---|---|---|
| **Global install** (recommended) | `npm i -g walklab` | Later starts are instant. Then run `walklab --version` |
| **No install** | `npx -y walklab` | Try it once. The first run downloads a few hundred MB; later runs use the cache |
| **Update** | `npm i -g walklab@latest` | Get the newest version |

pnpm, yarn and bun work too: `pnpm add -g walklab` · `yarn global add walklab` · `bun add -g walklab`.

> 💡 **Windows PowerShell says "running scripts is disabled on this system"?** Use `npm.cmd` and `npx.cmd` instead of
> `npm` and `npx` (for example `npm.cmd i -g walklab`). They do the same thing without changing any Windows setting.

### For AI agents

Give your agent the **walklab skill** once. It teaches the commands, the workflow and the script format, and if walklab
is not installed it asks you first, then installs only the `walklab` package from npm (globally, or with `npx`).

**Claude Code**

```sh
claude plugin marketplace add adixoo/walklab-skill
claude plugin install walklab@walklab
```

**Codex, Cursor, Windsurf, Copilot, Gemini CLI and others:** follow the
[skill's README](https://github.com/adixoo/walklab-skill#readme). It shows where each agent keeps skills or
instructions.

**No skill?** Paste this into any agent that can run terminal commands:

```text
Install the walklab CLI from npm (npm i -g walklab, or use npx -y walklab), run "walklab help",
then make a walkthrough video of this app with walklab.
```

`walklab help` gives agents a short version of the skill's workflow.

## Quick start

### For people

**Easiest:** open your agent (Claude Code, Codex, Cursor, ...) in your app's folder and paste this:

```text
Set up walklab for me:
1. Install the walklab CLI: npm i -g walklab (on Windows PowerShell use npm.cmd), then check with walklab --version.
2. Install the walklab skill. In Claude Code run:
   claude plugin marketplace add adixoo/walklab-skill
   claude plugin install walklab@walklab
   For any other agent, follow https://github.com/adixoo/walklab-skill#readme
3. Run walklab in this folder to open the dashboard.
Then tell me when it's ready.
```

Restart the agent after it installs the skill, then ask it: *"Make a walkthrough video of this app with walklab."*

**Or by hand:**

1. Install [Node.js](https://nodejs.org) 22.13+ or 24+.
2. Install walklab: `npm i -g walklab`
3. Open your app's folder and run `walklab`. The dashboard opens.
4. Pick a look (optional): shape, captions, voice, music.
5. Ask your agent: *"Make a walkthrough video of this app with walklab."*
6. Say yes to its plan, then to its script.
7. Watch the video in the dashboard. To fix something, tell the agent or press **Update video**.

### For AI agents: step by step

Run every command in the app's folder. Each `walklab run` waits for its step and exits with code 1 if it fails.

1. **Make sure walklab runs:** `walklab --version`. If it is missing, ask the user, then install it with
   `npm i -g walklab` (on Windows PowerShell use `npm.cmd`), or use `npx -y walklab` for every command below.
2. **Read the workflow:** `walklab help`. With the walklab skill installed, follow `SKILL.md` and its references instead.
3. **See the project:** `walklab state` prints settings, script, steps (up to date or not), versions and styles as JSON.
4. **Read the app's code.** Work out what it is, who uses it, the one job the video follows and the screen where that
   job pays off.
5. **Propose the video to the user** (who it is for, the job, the screens, the length) and **wait for their OK.**
6. **Build the app:** `walklab run build`.
7. **Outline each page** to find selectors: `walklab run snapshot --page settings --aspect 16:9` (write the page path without a leading slash; Git Bash
   rewrites `/settings` into a folder path).
8. **Write the script** (`video.json` format, see the skill's `references/script-format.md`) and save it:
   `walklab script video.json` (or pipe it in with `walklab script -`). It is validated on save.
9. **Time it:** `walklab run preview`. Show the user the script and **wait for their OK** before any voice or recording.
10. **Make the video:** `walklab run make` runs voice, record and render, only the ones that are out of date.
11. **Check it:** `walklab run qa` checks stills from the render. Tell the user the video is ready in the dashboard.
12. **Fixes:** change the script (`walklab script ...`) or a setting (`walklab set captionSize=1.2`, add `--global` for
    every project). Both reply with what is now out of date. Then `walklab run make` again. Never start over.

If a command is interrupted, the step keeps running: `walklab job` waits for it and prints its output.

## Features

| | |
|---|---|
| 🎬 **Written by your agent** | It reads your app, finds the one job worth showing and writes natural narration |
| 🖥️ **Real recording** | Your production build, clicked through in a real browser, with loading time cut out |
| 🔍 **Auto zoom and spotlight** | The camera follows each click and dims the screen around what matters |
| 💬 **Captions, voice and music** | Many caption styles, free offline voices (Piper) or ElevenLabs and Sarvam (Indian languages) |
| 📐 **Any shape** | 16:9, 9:16 or 1:1, in a browser, app, laptop or desktop frame |
| ⚡ **Fixes without starting over** | A change reruns only what it touches: a caption fix never records again |
| 🕘 **Versions** | Every render is kept as v1, v2, ... with the script and settings that made it |
| 🔒 **Local and open source** | Runs on your computer, MIT licensed. Your code stays with you |

## Why walklab

I got the idea from [Replix](https://replix.pro), which turns an app into a product video. I liked it a lot. The one
thing I wasn't comfortable with was sharing my code to get there. So I built walklab and made it open source: it runs on
your own computer, and your code, recordings and videos stay there.

The only things that leave your machine are the ones you choose: the spoken lines, if you pick a paid voice (ElevenLabs
or Sarvam), and whatever your AI agent already sends its own provider when it reads your code.

## How it works

| Who | Does |
|---|---|
| **You**, in the dashboard | Projects, and for each one or for all of them: shape (16:9, 9:16, 1:1), length, frame, zoom, caption style and size, font (one font for the captions and the intro and outro cards; a short list of popular sans-serif Google fonts, downloaded once and then used offline), background, voice, music, recording browser, API keys |
| **Your agent**, with walklab's commands | Builds the app, outlines pages to find selectors, writes the script, then runs voice, record, render and QA |
| **walklab** | Production build, browser recording with loading time cut out, Remotion render |

One background server runs the dashboard for all your projects, and every agent command talks to it, so a choice
you make in the dashboard is what the agent sees, and the other way round.

More detail:

<details>
<summary><b>Projects and settings</b></summary>

Each app folder is a project. The sidebar lists them all; add one with **+** (a folder on this computer, or clone a
repo: it uses GitHub CLI when it is signed in, so private repos work, and git otherwise), or by running `npx walklab`
in its folder. Removing a project deletes its walklab files (the `.walklab` folder: script, recordings, videos and
versions) and its settings; your app's own code is never touched.

Settings live in two layers. **Settings** in the sidebar holds the global ones, used by every project. A project's
**Video settings** tab can change any of them for that project alone; each changed setting is marked *This project*,
with **Use global** to hand it back. Anything nobody chose uses the built-in defaults.

Projects and settings are stored in a SQLite database, `studio.db`, in your user folder (see API keys below). They
are per computer and are not written into your project.

</details>

<details>
<summary><b>Preview and quality before the render</b></summary>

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

</details>

<details>
<summary><b>Versions and out-of-date steps</b></summary>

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

</details>

<details>
<summary><b>Files in your project</b></summary>

- `.walklab/`: script, recordings and the rendered video. Added to `.gitignore` for you.
- `.walklab/versions/`: the video of each version (`v1.mp4`, `v2.mp4`, ...).

</details>

<details>
<summary><b>API keys</b></summary>

Paid voices (ElevenLabs, Sarvam) need a key. In the dashboard's Settings, pick the provider, give the key a name
and paste it. You can save several keys per provider: mark one as in use there, or pick a different one in a
project's Voice setting. Keys are saved in your user folder
(`%APPDATA%\walklab` on Windows, `~/Library/Application Support/walklab` on macOS,
`~/.config/walklab` on Linux; `WALKLAB_HOME` overrides it), never in your project, and never shown to the agent. The environment
variables `ELEVENLABS_API_KEY` and `SARVAM_API_KEY` are used when no key is saved for that provider. No key is needed for
"No voice" or Piper (free, offline).

</details>

<details>
<summary><b>Recording browser</b></summary>

walklab records with Chrome Headless Shell when it is downloaded (one click in the dashboard, about 100 MB,
also downloaded on the first render). Otherwise it uses an installed Chrome, Edge, Brave or Chromium. Safari and
Firefox cannot be driven for recording; the dashboard lists them so you know why they are skipped.

On Windows, when Chrome, Edge or Brave is installed, walklab records the
app in its own window instead, at a steady 60 fps: a browser window opens on your screen while it records. Leave it open
and don't resize or minimize it. The page is drawn as large as the screen allows, up to 2×; if the screen is smaller than
the video's page, walklab falls back to the headless recording above.

</details>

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
