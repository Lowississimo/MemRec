# Changelog

## Unreleased

- Fix: typing a label in the panel no longer triggers YouTube shortcuts (Space paused the video).
- Fix: new parts behind the playhead were hidden under YouTube's played bar until the page was reloaded.
- Parts can overlap: a new part goes on top as a layer and no longer cuts or merges the part underneath.
- Ctrl + Z undoes the last change to parts and flags; Ctrl + Y (or Ctrl + Shift + Z) redoes it.
- Library page (popup → Library): every studied video as a grid of thumbnails with its memorization map, share learned and clickable flag/label tags; filter and sort.
- R marks the start of a part; the next R marks its end (replaces the [ and ] keys).
- Middle button + drag on the progress bar moves the edge of a part. Dropping one edge onto the other deletes the part (with undo).
- Magnetic edges: dragged edges, R presses and the playhead when seeking snap to nearby part edges and the start of the video. Hold Shift to turn the magnet off.
- The toolbar icon opens a small popup with your videos instead of a new tab.
- The full page is now a step-by-step tutorial with room for an animation per step.
- New bundled font (Bricolage Grotesque) and warmer colours on the extension pages.
- J loops the part under the playhead (was ;). Where there is no part, J still does YouTube's "back 10 s".
- On/off switch in the popup; the toolbar icon shows OFF while MEMREC is switched off.
- Language menu in the popup (English, Türkçe). English is the default.
- Simpler panel under the video: the Start/End buttons and the shortcut list moved to the tutorial page.
- After the extension is updated, open YouTube tabs ask for a refresh instead of silently losing changes.
- B puts a small flag on an important moment of the video; B at the same spot removes it. Edges and the playhead also snap to flags.
- Alt + left drag on an edge moves it too, and a balloon above the bar shows the edge's time while dragging.
- Clearer, friendlier tutorial texts.

## 0.1.0 — 2026-11-25

First version.

- Mark parts of a YouTube video as memorized (green), mixing up (orange) or not yet (red).
- Marks are drawn on the video's progress bar and saved per video.
- Loop a part with a pause after each pass: as long as the part (× a multiplier), a fixed time, or none.
- Keyboard shortcuts based on key position, so they work on any keyboard layout.
- Alt + click on the progress bar loops the part you clicked.
- Library page: every marked video with its memorization map, settings, backup download and restore.
- English and Turkish.
