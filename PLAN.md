# walklab fixes: plan (v2)

Status: proposal, nothing changed yet. Each item says what exists today, the problem, and the fix.

Changed in v2, after review:
- The pointer **stays drawn in the page** (a Remotion pointer drifted from the recording and showed wrong
  animations). Smoothness now comes from animating it inside the browser and from capturing frames without drops.
- Skipping finished work is now driven by **what the change touches**: when the user tells the agent something is
  wrong, walklab works out from the change itself which steps (and which parts of a step) must rerun, and skips the rest.

---

## 1. Hide the pointer while typing

- **Exists:** `src/engine/page.ts` draws the pointer in the page and shows it on every `mousemove`.
- **Fix:** in `page.ts`, fade the pointer out (120 ms) on the first `keydown` and back in on the next pointer move.
  No change to the recorder; the hide is part of the recording, so it is always in sync.

## 2. Choose 30 or 60 fps

- **Exists:** `settings.fps` (30 | 60), validated in `plan.ts`, a "Smoothness" switch in the dashboard,
  and Remotion renders at that rate. The recording is always captured at 60 fps.
- **Gap:** agents are not told about it, and the user only sees it buried in Video settings.
- **Fix:** put the fps choice in the render confirmation (item 5) and in the `update_settings` / `run_step`
  descriptions. Show that 60 fps takes about twice the render time.

## 3. Faster render (done)

Measured on a 23 s test video (690 frames), 16-thread laptop:

| Setup | Render |
|---|---|
| Before: recording at 2× screen size, Remotion default 8 tabs | 86 s |
| 2× recording, 4 tabs | 60 s |
| 2× recording, 16 tabs | 172 s |
| Recording at 1× (zoom off), 4 tabs | **35 s** |
| Recording at 1.3× (subtle zoom), 4 tabs | **41 s** |
| No recording in the video at all | 26 s (the floor) |

- **Done:** the recording is saved at the screen size times the deepest zoom the video uses (frames are still captured
  at 2×, so it stays sharp); render tabs = a quarter of the CPU threads, at most 4; faster preset for the intermediate encode.
- **Dropped after measuring:** bundle cache (bundling is ~4 s), frequent keyframes (no change), `--gl=angle`
  (≈8 %, from one run, and it can fail on machines without a usable GPU).

## 4. Smart reruns: only redo what the change touches

The user says "step 3's caption is wrong" or "the click on Reports misses". The agent edits the script or settings.
walklab, not the agent, decides what reruns, from the difference between the old and new script.

- **Exists:** `src/core/versions.ts` compares each step's last inputs with the current ones and marks whole steps
  **Out of date**; `tts.ts` caches voice clips by text + voice. It is advisory: `run_step` reruns anything, and
  record is stale on almost any edit (its inputs include subtitle text and the voice-clip file hash).
- **Fix:**
  1. **Change classifier** (`src/core/changes.ts`, pure, unit-tested): diff the saved script against the one the
     last run used and sort every change by what it touches:

     | Change | Reruns | Skips |
     |---|---|---|
     | Caption / spoken text of step N, intro, outro | voice for those lines only, render | build, record |
     | Spoken line now longer than the time step N had on screen | record from step N, render | build, steps before N |
     | Step N action, target, typed text, url, hold | record from step N, render | build, voice, steps before N |
     | Steps added or removed at N | record from step N, render | build, voice of unchanged lines |
     | Caption style, size, font, background, music, fps, quality, app name/colour/icon, zoom level | render | everything else |
     | Voice provider or voice | voice (all lines), render; record only if a line got longer | build |
     | Aspect or frame (screen size changes) | record, render | build, voice |
     | App code changed (agent says so, or files newer than the build) | build, record, render | voice |

     To make zoom render-only, record logs each step's target box; render computes the zoom from it.
     To make caption text render-only, render reads subtitles, callouts and voice clips from `video.json` /
     `voice.json` instead of `timeline.json`.
  2. **Answer the agent with the plan:** `save_script` and `update_settings` reply with what changed and what will
     run, e.g. `step 3 caption → voice (1 line), render · skipped: build, record`. `get_state` shows the same.
  3. **`make` step** (MCP `run_step make`, dashboard "Update video"): runs exactly that list in order and nothing
     else. A tracked step that is up to date is skipped when started on its own too, unless `force: true`.
  4. **Partial re-record from step N:** replay steps 1..N−1 fast (no capture, no pointer glide, no holds) to reach the
     same app state, then capture from step N and splice onto the old recording at step N's start, with the existing
     join transition. Safety check: compare a frame at the splice point with the old recording; if they differ
     (app with server data that changed, random content) fall back to a full re-record and say why.
  5. Tests for every row of the table and for the fallback.

## 5. Preview in Remotion before rendering, then confirm quality

- **Exists:** `preview` prints the timed script as text; render goes straight to a full encode.
- **Fix:**
  1. Split `writeProps()` out of `render.ts`.
  2. New step **`studio`**: writes `props.json` and starts `remotion studio` with `--props` and `--public-dir=build`
     on a free port; the dashboard opens it. Runs outside the one-step-at-a-time lock, one per project, stopped
     with the project or a Stop button. A settings change rewrites `props.json` and restarts it.
  3. Render asks for a quality first:

     | Quality | Size | fps | Encode | Use |
     |---|---|---|---|---|
     | Draft | 50 % scale (960×540 for 16:9) | 30 | crf 26 | quick check, fastest |
     | Standard | full | 30 or 60 | crf 18 | sharing |
     | High | full | 30 or 60 | crf 14, JPEG 95 | final |

     Dashboard: the Render button opens a small confirm with quality, fps, predicted length (item 6) and
     estimated render time (from this machine's last render speed). MCP: `run_step render` requires `quality`, and
     the description tells the agent to ask the user and offer the studio preview first.

## 6. Predict the video length

- **Exists:** `estimateMs()` in `plan.ts`, printed only by the `preview` step, using fixed guesses per action.
- **Fix:**
  1. Length shown always in the dashboard header and in `get_state`, from the best data available:
     exact after record, voice-clip lengths after voice, word count before that.
  2. After each record, store the real time per action type for the project; later estimates use those averages
     instead of the fixed `ACTION_MS` guesses.
  3. Warn before recording when the estimate is over `maxSeconds`.

## 7. Caption size

- **Fix:** new setting `captionSize`: S 0.8 · M 1 · L 1.2 · XL 1.4 (pills in Video settings, beside caption style).
  `Subtitles` in `remotion/Walkthrough.tsx` multiplies font size and padding by it. Render-only change.

## 8. Caption font from Google Fonts

- **Exists:** `@remotion/google-fonts` is installed; captions are fixed to Archivo in `remotion/theme.ts`.
- **Fix:** new setting `captionFont` (a Google Fonts family name, default Archivo).
  - Server: list from `getAvailableFonts()`; the setting is validated against that list.
  - Remotion: loads the chosen family before rendering, with the preset's weight or the nearest one the font has.
  - Dashboard: searchable font picker with a live sample line.
  - Intro and outro cards keep Archivo (say if you want them to follow).

## 9. Backgrounds and captions as ready-made code

- **Exists already:** caption styles and backgrounds are JSON presets in `registry/` drawn by fixed Remotion
  components; the agent only writes `video.json` and never writes video code.
- **Fix:** add size (7) and font (8) to the same preset system, and state in the MCP guide that the agent must pick
  presets and never write or edit Remotion code.

## 10. Use AI only when needed

- **Fix:**
  1. Settings-only changes need no agent: the dashboard's "Update video" (`make`) runs what the classifier (item 4)
     lists, on its own.
  2. Paid voice (TTS) only for lines whose text or voice changed (cache exists), never when voice is off.
  3. MCP guide: on a fix request, edit only the part that is wrong, save, then run `make`; don't rewrite the
     script, re-outline pages or rerun steps by hand.

## 11. Smooth pointer and recording (pointer stays in the page)

- **Causes:**
  1. `glide()` moves the pointer with one awaited CDP `mouse.move` every 16 ms. Each round trip takes a different
     time, so the pointer advances in uneven steps, and the page only redraws it when a move arrives.
  2. The screencast handler writes each 2×-size JPEG (quality 95) to disk **synchronously** before acking, which
     blocks Node and delays the next frame, so frames drop. A dropped frame becomes a repeated frame in the
     constant-rate encode: visible judder in the pointer and in scrolling.
- **Fix:**
  1. **Animate the pointer inside the page.** `page.ts` gets `__walklabGlide(x, y, ms, hand)`: the drawn pointer
     follows the same eased arc with `requestAnimationFrame`, on the browser's own clock, so every painted frame has
     the exact position. The recorder calls it once per move, waits for it to finish, then sends the real mouse to
     the end point (a few real moves along the way so hover effects still fire). The pointer is still part of the
     recording, so it can never drift from the video.
  2. **Capture without drops:** ack each frame first, then write it with an async queue; JPEG quality 90.
     Log the number of frames received vs expected per second, so dropped frames show in the record output.
  3. **Benchmark tab capture** (steady 60 fps, already built as `--tab-capture`) against the fixed screencast on a
     sample app; make it the default when an installed Chrome/Edge is chosen if it is smoother.

---

## Order of work

1. Items 1 + 11 (in-page pointer animation, typing hide, capture without drops): done
2. Item 3 (render speed): done
3. Items 4 + 10 (change classifier, `make`, partial re-record): done
4. Items 5 + 6 + 2 (studio preview, quality confirm, length prediction, fps in the confirm): done
5. Items 7 + 8 (caption size and font): done

Each phase ends with `npm run typecheck`, `npm test` and a render of a sample project.
