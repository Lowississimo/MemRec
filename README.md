# MEMREC

**A memorization map for YouTube videos.** Mark the parts of a video you are learning by heart — lyrics, recitations, lecture passages — as **memorized**, **mixing up** or **not yet**, see them in colour on the video's progress bar, and loop any part with a pause after each pass so you can repeat it out loud.

## Features

- **Colour-coded progress bar** — green = memorized, orange = mixing up, red = not yet. While MEMREC is on, YouTube's red "played" bar turns white, so red always means *not memorized*.
- **Loop with a pause to recite** — after each pass the video stops and counts down: as long as the part itself (× a multiplier), a fixed time, or no pause. Press play or click the countdown to skip it.
- **Painting, not stacking** — marking a range over existing parts trims or splits them, so every moment of a video has exactly one status.
- **Saved per video**, restored when you come back, including YouTube's in-page navigation.
- **Flags and labels** — press B to put a flag on an important moment, and give any part a short label in the panel.
- **Progress meter** — how much of the whole video is memorized, on a red → yellow → green scale.
- **Popup** under the toolbar icon with your videos, an on/off switch and the language menu.
- **Tutorial and settings page** with every marked video, settings, and backup download / restore.
- **Keyboard first**, with shortcuts bound to key *positions* so they work on any layout.
- **Private** — nothing leaves your browser. See [PRIVACY.md](PRIVACY.md).
- English and Turkish.

## Install (developer mode)

1. Download or clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the repository folder (the one containing `manifest.json`).
4. Open any YouTube video. The MEMREC panel appears under it.

Works in Chrome, Edge, Brave and other Chromium browsers (version 116+).

## Usage

| Key (US layout) | Key (Turkish Q) | Action |
| --- | --- | --- |
| `R` | `R` | Mark where a part starts; press again where it ends |
| `` ` `` | `"` | Change the colour of the part being played |
| `J` | `J` | Loop the part being played / stop (on empty space J keeps YouTube's "back 10 s") |
| `B` | `B` | Put a flag on an important moment / remove the flag there |
| `Ctrl` + `Z` | `Ctrl` + `Z` | Undo the last change to parts and flags (`Ctrl` + `Y` redoes it) |
| `Esc` | `Esc` | Cancel marking / stop the loop |
| `Alt` + click on the bar | | Loop the part you clicked |
| Middle button (or `Alt` + left button) + drag on an edge | | Move the edge of a part; drop it onto the other edge to delete the part |
| `Shift` (while dragging or seeking) | | Keep the edge exactly where you let go |

Dragged edges, R presses and the playhead when you seek settle onto nearby part edges and flags, so parts meet without gaps. While you drag an edge, a balloon shows its time.

The tutorial page shows the actual keys of your keyboard layout. New parts are saved with the colour selected under **Save new parts as**. Each row in the list can be labelled, looped, recoloured, trimmed to the current time (⇤ ⇥) or deleted (with undo).

## How it works

```
src/
  core/        pure logic, no DOM — unit-tested with node:test
    segments.js   painting ranges onto a timeline, stats, time formatting
    looper.js     loop state machine: playing → waiting (countdown) → playing
    schema.js     storage format, validation, backup files
    storage.js    chrome.storage.local wrapper (injectable for tests)
    snap.js       magnetic snapping of edges and the playhead
  content/     runs on youtube.com
    youtube.js    every YouTube-specific selector, in one place
    layer.js      coloured layer on the progress bar + countdown
    panel.js      control panel (Shadow DOM, isolated from YouTube's CSS)
    main.js       wiring: navigation, keyboard, saving
  popup/       small window under the toolbar icon: your videos
  options/     tutorial, library, settings and backup page
  fonts/       bundled Bricolage Grotesque (OFL)
  background.js  opens the tutorial on install and on request
```

Design notes:

- **The loop controller has no timers of its own.** It is advanced with `tick(now)`, driven by a 50 ms interval *and* the video's `timeupdate` event — media events keep firing in background tabs where Chrome throttles timers.
- **YouTube changes its markup.** All selectors live in `src/content/youtube.js` as ordered fallback lists, so a YouTube update means fixing one file.
- **Everything read from storage or a backup file is sanitized**, so a corrupted or hand-edited file cannot break the UI.

## Development

Requires Node.js 20+. There are no dependencies to install.

```sh
npm test       # unit tests: segments, loop state machine, storage, package consistency
npm run pack   # builds dist/memrec-<version>.zip for the Chrome Web Store
```

CI runs the tests and builds the store package on every push.

After changing code, click the reload icon on the MEMREC card in `chrome://extensions` and refresh the YouTube tab.

## Türkçe

MEMREC, YouTube videolarında ezberlediğin kısımları **yeşil** (ezberlendi), **turuncu** (karıştırıyorum) ve **kırmızı** (ezberlenmedi) olarak işaretlemeni, bunları videonun ilerleme çubuğunda görmeni ve bir kısmı her tekrardan sonra bekleyen bir döngüyle çalışmanı sağlar. Kurulum için yukarıdaki *Install* adımlarını izle. Verilerin sadece tarayıcında saklanır.

## License

[MIT](LICENSE)
