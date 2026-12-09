---
"walklab": patch
---

Smoother pointer and recording: the page now animates the pointer on its own frame clock, so it glides evenly instead of jumping with each mouse event; screencast frames are acknowledged before they are saved, so fewer frames drop (pointer moves went from about 36 to 48 captured frames per second on a test app). The pointer hides while typing and comes back on the next move. The record step prints the frame rate it reached during pointer moves.
