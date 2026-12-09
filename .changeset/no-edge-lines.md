---
"walklab": patch
---

No more border lines around the recording. The native recorder now also drops Chrome's 1 px title-bar separator on top of the page (it already dropped the window frame on the left, right and bottom), and the render fills the screen with the recording (`objectFit="cover"`) and keeps the zoomed camera inside it, so the frame's white background never shows as a hairline at an edge. Record again to remove the top line from an existing recording.
