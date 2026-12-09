---
"walklab": minor
---

Smart reruns: a fix reruns only what it touches. Caption text, callouts and zoom level are now applied at render, so changing them no longer needs a new recording. A changed or added step records again only from that step: the steps before it are replayed off camera, the screen is checked against the earlier recording, and the new part is joined on with a plain cut (or everything is recorded again if the app looks different). A step that now needs more time, or a deeper zoom than the recording is sharp for, is detected too. New `make` step and dashboard **Update video** button run only the out-of-date steps; a step started on its own that is up to date is skipped unless `force` is set. `save_script` and `update_settings` tell the agent what is now out of date.
