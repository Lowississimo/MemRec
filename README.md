# MEMREC

[![CI](https://github.com/Lowississimo/MemRec/actions/workflows/ci.yml/badge.svg)](https://github.com/Lowississimo/MemRec/actions/workflows/ci.yml)

A Chrome extension for memorizing and studying YouTube videos. Mark parts of a video, colour them by how well you know them, loop them, and tag the moments you want to find again.

## Features

- **Coloured progress bar:** green = memorized, orange = mixing up, red = not yet.
- **Loop with a pause** after each pass, to repeat out loud. **Chain** mode plays 1, 1+2, 1+2+3…
- **Layers:** a new part sits on top of older ones without cutting them.
- **Flags and labels** on important moments, searchable from the popup.
- **Library page:** every studied video as a thumbnail grid.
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
| `` ` `` (TR: `"`) | Change the part's colour |
| `J` / `Shift` + `J` | Loop the part / chain loop |
| `B` | Put or remove a flag |
| `Ctrl` + `Z` / `Ctrl` + `Y` | Undo / redo |
| `Esc` | Cancel / stop |
| Middle button or `Alt` + drag | Move a part's edge |

## Development

Needs Node.js 20+, no dependencies.

```sh
npm test       # unit tests
npm run pack   # store zip in dist/
```

Tests run on GitHub on every push. After a change, reload the extension in `chrome://extensions` and refresh YouTube.

## License

[MIT](LICENSE)
