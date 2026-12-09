---
"walklab": minor
---

The setting `captionFont` is now `font` (dashboard: **Font**), since it sets the captions and the intro and outro cards. Saved settings and old versions move to the new name on their own; `walklab set captionFont=...` no longer works. The npm package now ships `tsconfig.json`, which Remotion needs beside `remotion.config.ts`: without it a global install failed to encode recordings ("Could not find a tsconfig.json file").
