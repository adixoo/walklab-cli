# Style registry

The catalog of looks the dashboard offers. It is kept apart from the code so it can be updated on its own and, later,
served from a remote index and downloaded on demand. Today the package ships this folder and reads it locally.

| Folder | Holds | Used as |
|---|---|---|
| `captions/` | one JSON per caption style | `settings.captionStyle` = file name without `.json` |
| `backgrounds/` | one JSON per backdrop | `settings.background` = file name without `.json` |
| `music/` | audio tracks (`.mp3`, `.wav`, `.m4a`), each with an optional `<name>.json` `{ "label", "credit", "license" }` | `settings.music.file` = the file name |

Every style file has `label` and `description` for the dashboard. The other fields are read by the renderer:
`CaptionStyle` and `BgStyle` in `remotion/theme.ts`. Colours `"brand"` / `"brandText"` follow the app's colour.

Only add music you are allowed to redistribute (CC0 or a licence that permits it), and fill in `credit` and `license`.
