# MEMREC

[![CI](https://github.com/Lowississimo/MemRec/actions/workflows/ci.yml/badge.svg)](https://github.com/Lowississimo/MemRec/actions/workflows/ci.yml)

A Chrome extension for studying YouTube videos: lectures, lessons, language practice, music. Mark the parts of a video, colour them by how well you know them, loop them, and pin notes on the moments you want to find again.

A playlist only tells you which videos you watched. MEMREC works inside a video: it shows which parts you already know, which ones still need work, and where your notes are.

## Features

- **Coloured progress bar:** green = learned, orange = mixing up, red = not yet.
- **Loop with a pause** after each pass, to repeat out loud. **Chain** mode plays all parts in a row, skipping the gaps.
- **Layers:** a new part sits on top of older ones without cutting them.
- **Flags as notes:** pin a named note on any moment ("Definition", "Exam topic"…) and search them all from the popup.
- **Library page:** every studied video as a thumbnail grid, sorted into **folders** (one per course, language or topic; drag a video onto a folder to move it).
- **Undo** with Ctrl + Z.
- **Private:** everything stays in your browser ([PRIVACY.md](PRIVACY.md)). English and Turkish.

## Install

1. Clone or download this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick this folder.
4. Open a YouTube video. The panel appears under it.

## Keys

| Key | Action |
| --- | --- |
| `R` | Start of a part; press again at its end |
| `E` / `Shift` + `E` | Loop the part (under the playhead, or the last one heard) / play all parts in a row |
| `G` | Change the part's colour |
| `B` | Put or remove a flag |
| `Ctrl` + `Z` / `Ctrl` + `Y` | Undo / redo |
| `Esc` | Cancel / stop |
| Middle button or `Alt` + drag | Move a part's edge |

None of these keys is a YouTube shortcut, so YouTube's own keys (J, K, L, F, M…) keep working. R, E, Shift + E, G and B can be changed on the settings page (one key, or Ctrl, Alt or Shift plus one key), for example if another extension uses them.

## Development

Needs Node.js 20+, no dependencies.

```sh
npm test       # unit tests
npm run pack   # store zip in dist/
```

Tests run on GitHub on every push. After a change, reload the extension in `chrome://extensions` and refresh YouTube.

## License

[MIT](LICENSE)
