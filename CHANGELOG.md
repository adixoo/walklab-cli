# walklab

## 1.0.0

### Major Changes

- First stable release.
- Versions: every finished render is saved as the project's next version (v1, v2, ...), with its own copy of the video, the script and settings that made it, and a note of what changed since the version before. The dashboard shows which version is current, plays any version, and can restore or delete one. Agents get the same through `get_state` and the new `restore_version` tool.
- Out-of-date steps: build, voice, record and render remember what they last ran with, so after a fix only the steps it affects are marked "Out of date" (a new caption style: render only; a changed step: record, then render). Step status now survives a dashboard restart.
- Tab capture records at the video's full size: it runs headless, so the monitor no longer crops the page, and it stops with an error instead of saving a cropped recording.
- Rendering finds Remotion wherever npm installed it, so `npx walklab` installs render.
- Piper voice no longer leaves a temporary WAV behind for every line.
- Removing a project now deletes its walklab files (`.walklab`: script, recordings, videos, versions) as well as its settings, after a confirmation that shows what goes and its size. The app's own code is never touched.
