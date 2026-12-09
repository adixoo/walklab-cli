# walklab

## 1.2.1

### Patch Changes

- The README's install steps now cover a global install (npm, pnpm, yarn or bun) and `npx` without installing, updating with `@latest`, and Windows PowerShell's "running scripts is disabled" error (`npm.cmd`). The walklab skill installs from GitHub (`claude plugin marketplace add adixoo/walklab-skill`). The npm page now links to the GitHub repository.

## 1.2.0

### Minor Changes

- A changed script or settings is saved as a version right away, before it is rendered; the render that follows adds its video to that version instead of making another one. In the voice picker you can star voices: starred ones are kept in this browser and listed first, under Favorites. The Sarvam language list shows language names ("Hindi") instead of codes ("hi-IN").

### Patch Changes

- 6530c1b: `walklab help` now ends with the short version of the agent workflow: read the app, tell the user what it does and propose one video (who it is for, the one job it follows, the screens), and wait for their OK before writing the script, and again before voice, record or make. It also says how to word the lines: what the viewer gets, not what the screen is. `walklab script` reminds the agent to show the script to the user before voice or record. This matches the walklab skill's new storytelling guide.

## 1.1.0

### Minor Changes

- d2e9c79: The MCP server is replaced by plain commands that any agent with a terminal can run in the app's folder: `walklab state`, `walklab set key=value`, `walklab script <file>`, `walklab run <step>` (waits for the step and prints its output), `walklab job [id]` and `walklab restore <n>`. `walklab mcp` is gone, and so are the `@modelcontextprotocol/sdk` and `zod` dependencies. The agent instructions moved out of the package into the separate walklab skill (`walklab-skill`), which installs as a Claude Code plugin or as an Agent Skill or instructions file for other agents. INSTALL.md is removed: the skill's README covers setup.
- d5fd70a: Smoother camera: zooms that follow each other closely stay zoomed in and pan to the next target, instead of pulling out and pushing back in every step. Shorter narration: each subtitle (the caption and the spoken line) is one sentence of at most 12 words, and the AI is told to narrate only about one step in three.
- d5fd70a: Caption size and font. New `captionSize` setting (small 0.8, medium 1, large 1.2, extra large 1.4) scales caption text and its box, and `captionFont` takes any Google Fonts family (validated against the catalogue, loaded at the style's weight or the nearest one the font has). Video settings has a size picker and a searchable font box with a live sample; the caption style cards show the chosen font and size. Both change only the render. Title cards keep their own font.
- 4e75221: The intro and outro cards use the caption font (`captionFont`) instead of Archivo, at the weights the cards draw in. The font picker now shows even when captions are off.
- 4e75221: The setting `captionFont` is now `font` (dashboard: **Font**), since it sets the captions and the intro and outro cards. Saved settings and old versions move to the new name on their own; `walklab set captionFont=...` no longer works. The npm package now ships `tsconfig.json`, which Remotion needs beside `remotion.config.ts`: without it a global install failed to encode recordings ("Could not find a tsconfig.json file").
- d5fd70a: Live preview in Video settings: a few seconds of the video as the settings make it (shape, frame, background, caption style, size and font), played by the same components that render the video, with the project's own recording once it is recorded. The quality is no longer a setting on the page: Update video and Run render ask for it, with how long each quality takes on this computer.
- d5fd70a: Caption fonts. The font picker offers a short list of popular sans-serif Google fonts (Inter, Roboto, Open Sans, Montserrat, Poppins, Lato, Nunito Sans, Source Sans 3, Work Sans, DM Sans, Manrope, Plus Jakarta Sans), each name drawn in its own font, and Inter is the default. A font is downloaded once into walklab's settings folder and used from there, so later previews and renders work offline. `captionFont` accepts only these fonts; a saved font that is not on the list is replaced by the default. The caption style, size and font settings are hidden when captions are off.
- 6103a56: Twelve more caption styles: Film subtitle, Neon, Highlighter, Newsroom, Smoke, Brand sticker, Brand karaoke, Retro, Terminal, Red label, Lime pill and Mega. Four new backgrounds: Spotlight, Graphite, Studio and Dusk. The Mesh background is gone; pick another one if a project used it.
- 3bce2c0: Remotion Studio is gone: the preview is the player on the project page, which already plays the video from the recording with the script and settings as they are now. `open_preview` now opens the project in the dashboard instead of starting a Studio server, and the "Open in Remotion" buttons are removed.
- d5fd70a: Preview before the render. The project page shows the predicted length (from the recording where it is still good, else from the script and voice, adjusted to the app's measured pace) and how long a render takes here at each quality: draft (half size, 30 fps), standard or high. Render times are learned from this computer's renders. **Preview** opens the video in Remotion Studio, which follows script and settings changes live; agents get `open_preview`. New `quality` setting.
- d5fd70a: Smart reruns: a fix reruns only what it touches. Caption text, callouts and zoom level are now applied at render, so changing them no longer needs a new recording. A changed or added step records again only from that step: the steps before it are replayed off camera, the screen is checked against the earlier recording, and the new part is joined on with a plain cut (or everything is recorded again if the app looks different). A step that now needs more time, or a deeper zoom than the recording is sharp for, is detected too. New `make` step and dashboard **Update video** button run only the out-of-date steps; a step started on its own that is up to date is skipped unless `force` is set. `save_script` and `update_settings` tell the agent what is now out of date.
- d5fd70a: Pick a voice from a list in Sound → Voice, filtered by female/male, type of voice and name. Sarvam and Piper voices come with walklab; ElevenLabs voices are read from your account. Sarvam requests now send only `language_code`.
  
  A music path pasted with quotes (Windows "Copy as path") is now saved without them.

### Patch Changes

- d5fd70a: Faster render: the recording is saved at the size the video's deepest zoom needs instead of twice the screen size, and Remotion renders with a quarter of the CPU threads (at most 4) instead of half, because every render tab decodes the recording on its own. A 23-second test video went from 86 s to 35 s (41 s with subtle zoom). The intermediate recording also encodes with a faster preset.
- 52c7870: Recording works with Edge and Brave again, and the recording window is hidden. Edge signed the recording profile in to the Windows account and dimmed the page with a sync dialog, so every recording failed; Brave's analytics bar pushed the page down, so the video came out cropped and stretched. Both are now turned off, and a page that a browser bar still covers stops the recording with a clear error instead of saving a stretched video. The window now records off-screen and without a taskbar button, so the user can keep working without clicking it by accident.
- 52c7870: No more border lines around the recording. The native recorder now also drops Chrome's 1 px title-bar separator on top of the page (it already dropped the window frame on the left, right and bottom), and the render fills the screen with the recording (`objectFit="cover"`) and keeps the zoomed camera inside it, so the frame's white background never shows as a hairline at an edge. Record again to remove the top line from an existing recording.
- d5fd70a: The dashboard is rebuilt in React 19 with shadcn/ui components and Motion animations: pages fade in, the active project and tab slide, the steps come in one after another, and confirmations open in a dialog instead of the browser's prompt. Motion follows the computer's reduce-motion setting. Same pages and features as before.
- 3bce2c0: The Windows window recorder now ships in the npm package, prebuilt and with no Visual C++ runtime needed, so `npx walklab` records at a steady 60 fps on Windows instead of always falling back to the screencast.
- d5fd70a: Smoother pointer and recording: the page now animates the pointer on its own frame clock, so it glides evenly instead of jumping with each mouse event; screencast frames are acknowledged before they are saved, so fewer frames drop (pointer moves went from about 36 to 48 captured frames per second on a test app). The pointer hides while typing and comes back on the next move. The record step prints the frame rate it reached during pointer moves.

## 1.0.0

### Major Changes

- First stable release.
- Versions: every finished render is saved as the project's next version (v1, v2, ...), with its own copy of the video, the script and settings that made it, and a note of what changed since the version before. The dashboard shows which version is current, plays any version, and can restore or delete one. Agents get the same through `get_state` and the new `restore_version` tool.
- Out-of-date steps: build, voice, record and render remember what they last ran with, so after a fix only the steps it affects are marked "Out of date" (a new caption style: render only; a changed step: record, then render). Step status now survives a dashboard restart.
- Tab capture records at the video's full size: it runs headless, so the monitor no longer crops the page, and it stops with an error instead of saving a cropped recording.
- Rendering finds Remotion wherever npm installed it, so `npx walklab` installs render.
- Piper voice no longer leaves a temporary WAV behind for every line.
- Removing a project now deletes its walklab files (`.walklab`: script, recordings, videos, versions) as well as its settings, after a confirmation that shows what goes and its size. The app's own code is never touched.
