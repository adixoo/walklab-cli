---
"walklab": patch
---

Faster render: the recording is saved at the size the video's deepest zoom needs instead of twice the screen size, and Remotion renders with a quarter of the CPU threads (at most 4) instead of half, because every render tab decodes the recording on its own. A 23-second test video went from 86 s to 35 s (41 s with subtle zoom). The intermediate recording also encodes with a faster preset.
