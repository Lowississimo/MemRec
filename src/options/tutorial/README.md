# Tutorial GIFs

The "How to use" page shows one animation per step. Drop the files here with
these exact names; until a file exists, its step shows a "coming soon" box.

| File         | Step                                             |
|--------------|--------------------------------------------------|
| `open.gif`   | 1. Open a YouTube video, the panel appears       |
| `mark.gif`   | 2. Press R at the start, R again at the end      |
| `drag.gif`   | 3. Pull an edge, the time balloon, delete by drop |
| `loop.gif`   | 4. Loop a part and the pause between passes      |
| `status.gif` | 5. Change the colour as you learn it             |
| `flag.gif`   | 6. Press B to put a flag on an important moment  |

Shown at 16:9, about 260 px wide; keep each file small (about 1 MB).

They are recorded automatically from a local demo page that runs the real
MEMREC scripts (`tools/demo/`):

    pip install playwright pillow
    python tools/demo/record.py          # all six
    python tools/demo/record.py loop     # just one
