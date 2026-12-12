"""
Records the tutorial animations (src/options/tutorial/*.gif) from the demo
page, with the real MEMREC scripts running in it.

    pip install playwright pillow
    python tools/demo/record.py            # every scene
    python tools/demo/record.py mark loop  # only these

Uses the installed Microsoft Edge (or Chrome with --chrome). Frames come from
the browser's screencast; the mouse moves smoothly, a drawn cursor and a key
badge show what is pressed, and each scene pans / zooms to what matters.
"""
import asyncio
import base64
import functools
import http.server
import io
import math
import sys
import threading
import time
from pathlib import Path

from PIL import Image
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / 'src' / 'options' / 'tutorial'
VIEW = {'width': 1280, 'height': 900}
FPS = 12
SKIP = 0.3  # the first moment, before the scene has set the video up
OUT_SIZE = (640, 360)

# The whole first screen; other crops are measured on the page (Stage.work,
# Stage.near) so they follow the layout.
FULL = (0, 0, 1280, 720)


# ---------------------------------------------------------------- local server

def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    handler = functools.partial(Quiet, directory=str(ROOT))
    httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd.server_address[1]


# ---------------------------------------------------------------- helpers used by scenes

def ease(k):
    return 4 * k ** 3 if k < 0.5 else 1 - (-2 * k + 2) ** 3 / 2


class Stage:
    """A page being recorded, plus a log of camera moves."""

    def __init__(self, page, t0):
        self.page = page
        self.t0 = t0
        self.mouse = (640, 800)
        self.camera = []  # (time, rect, seconds to move there)

    def now(self):
        return time.monotonic() - self.t0

    def cam(self, rect, move=0.8):
        self.camera.append((self.now(), rect, move))

    async def measure(self):
        box = await self.page.locator('.ytp-progress-bar').bounding_box()
        self.bar = box
        self.bar_y = box['y'] + box['height'] / 2

    def work(self):
        """The bottom of the player and the panel under it, 16:9."""
        w, h = 856, 481.5
        return (24, self.bar_y - 175, w, h)

    def rest(self):
        """Where the cursor waits: over the video, away from buttons."""
        return 700, self.bar_y - 150

    def near(self, sec, w=400, up=0.55):
        """A close-up of the progress bar around `sec`, w pixels wide."""
        h = w * 9 / 16
        x = self.bar['x'] + sec / 600 * self.bar['width'] - w / 2
        x = min(max(0, x), VIEW['width'] - w)
        return (x, self.bar_y - h * up, w, h)

    async def wait(self, sec):
        await asyncio.sleep(sec)

    async def glide(self, x, y, sec=0.7):
        x0, y0 = self.mouse
        steps = max(2, int(sec * 60))
        for i in range(1, steps + 1):
            k = ease(i / steps)
            await self.page.mouse.move(x0 + (x - x0) * k, y0 + (y - y0) * k)
            await asyncio.sleep(sec / steps)
        self.mouse = (x, y)

    async def key(self, combo, hold=0.08):
        await self.page.keyboard.press(combo, delay=int(hold * 1000))

    async def js(self, code):
        return await self.page.evaluate(code)

    def bar_point(self, sec):
        return self.bar['x'] + sec / 600 * self.bar['width'], self.bar_y

    async def box(self, selector):
        b = await self.page.locator(selector).first.bounding_box()
        return b['x'] + b['width'] / 2, b['y'] + b['height'] / 2


# ---------------------------------------------------------------- scenes

async def scene_open(s):
    await s.js('demo.at(30)')
    s.cam(FULL, 0)
    await s.glide(700, 300, 1.0)
    await s.wait(0.8)
    s.cam(s.work(), 1.4)
    await s.glide(300, s.bar_y + 120, 1.2)
    await s.wait(2.4)


async def scene_mark(s):
    await s.js('demo.at(57)')
    s.cam(s.work(), 0)
    await s.glide(*s.rest(), 0.6)
    await s.wait(0.5)
    s.cam(s.near(68, 300), 1.0)
    await s.key('r')
    await s.wait(0.4)
    await s.js('demo.rate(8)')  # fast forward through the part
    await s.wait(2.2)
    await s.js('demo.rate(1)')
    await s.key('r')
    await s.wait(1.2)
    s.cam(s.work(), 1.0)
    await s.wait(2.0)


async def scene_drag(s):
    await s.js('demo.at(100, false)')
    s.cam(s.work(), 0)
    await s.wait(0.4)
    s.cam(s.near(135, 380), 1.0)
    x, y = s.bar_point(120)
    await s.glide(x, y, 1.0)
    await s.wait(0.3)
    await s.page.mouse.down(button='middle')
    await s.wait(0.4)
    x2, _ = s.bar_point(146)
    await s.glide(x2, y, 1.4)  # the edge settles onto the next part
    await s.wait(0.7)
    await s.page.mouse.up(button='middle')
    await s.wait(0.4)
    await s.glide(x2 - 40, y + 70, 0.8)
    await s.wait(1.4)


async def scene_loop(s):
    await s.js('demo.rate(6)')  # a 30 s part plays in 5 s
    await s.js('demo.at(52)')
    s.cam(s.work(), 0)
    await s.glide(*s.rest(), 0.6)
    await s.wait(0.4)
    # The bar and the countdown in the middle of the player.
    s.cam((110, s.bar_y - 290, 640, 360), 1.0)
    await s.key('e')
    await s.wait(5.2)  # the part plays
    await s.wait(2.4)  # the countdown
    await s.wait(1.6)  # and it plays again


async def scene_status(s):
    await s.js('demo.at(120, false)')
    s.cam(s.work(), 0)
    await s.glide(*s.rest(), 0.6)
    await s.wait(0.6)
    for _ in range(2):
        await s.key('g')
        await s.wait(1.5)
    await s.wait(1.0)


async def scene_flag(s):
    await s.js('demo.at(113)')
    s.cam(s.work(), 0)
    await s.glide(*s.rest(), 0.6)
    await s.wait(0.7)
    await s.key('b')
    await s.wait(0.8)
    await s.js('demo.at(116, false)')
    # The toast offers to name the flag.
    x, y = await s.box('text=Name it')
    await s.glide(x, y, 0.8)
    await s.page.mouse.click(x, y)
    await s.wait(0.3)
    await s.page.keyboard.type('Chorus', delay=110)
    await s.key('Enter')
    await s.wait(0.4)
    fx, fy = s.bar_point(114)
    s.cam(s.near(114, 420), 1.0)
    await s.glide(fx, fy - 5, 1.0)  # hover: the name shows under the flag
    await s.wait(2.2)


async def scene_chain(s):
    await s.js('demo.rate(3)')
    await s.js('demo.at(55)')
    s.cam(s.work(), 0)
    await s.glide(*s.rest(), 0.6)
    await s.wait(0.6)
    await s.key('Shift+E')
    await s.wait(9)


SCENES = {
    'open': scene_open,
    'mark': scene_mark,
    'drag': scene_drag,
    'loop': scene_loop,
    'status': scene_status,
    'flag': scene_flag,
    'chain': scene_chain,
}


# ---------------------------------------------------------------- recording

async def record(browser, port, name):
    context = await browser.new_context(viewport=VIEW, color_scheme='dark', device_scale_factor=1)
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    await page.goto(f'http://127.0.0.1:{port}/tools/demo/index.html?scene={name}')
    await page.wait_for_timeout(1200)  # fonts, MEMREC loads the record

    frames = []  # (time, jpeg bytes)
    cdp = await context.new_cdp_session(page)
    t0 = time.monotonic()

    async def ack(session_id):
        try:
            await cdp.send('Page.screencastFrameAck', {'sessionId': session_id})
        except Exception:
            pass  # the page closed meanwhile

    def on_frame(params):
        frames.append((time.monotonic() - t0, base64.b64decode(params['data'])))
        asyncio.ensure_future(ack(params['sessionId']))

    cdp.on('Page.screencastFrame', on_frame)
    await cdp.send('Page.startScreencast', {'format': 'jpeg', 'quality': 92, 'everyNthFrame': 1})
    stage = Stage(page, t0)
    await stage.measure()
    await page.mouse.move(*stage.mouse)
    await SCENES[name](stage)
    end = stage.now()
    await cdp.send('Page.stopScreencast')
    await asyncio.sleep(0.2)
    await context.close()
    if errors:
        print('  page errors:', *errors, sep='\n   ')
    return frames, stage.camera, end


def camera_at(camera, t):
    """The crop rectangle at time t, easing between camera moves."""
    rect = camera[0][1] if camera else FULL
    for start, target, move in camera:
        if t < start:
            break
        k = 1 if move <= 0 else min(1, (t - start) / move)
        k = ease(k)
        rect = tuple(a + (b - a) * k for a, b in zip(rect, target))
    return rect


# MEMREC's colours must survive the palette even where they cover few pixels.
KEEP = ['#ef4444', '#f59e0b', '#22c55e', '#60a5fa', '#facc15', '#ffffff', '#f1f1f1', '#000000',
        '#7a2222', '#7b5006', '#11632e', '#272727', '#0f0f0f', '#aaaaaa', '#3b82f6', '#16a34a']


def shared_palette(images):
    """One palette for the whole GIF, from frames across it plus KEEP."""
    picks = images[:: max(1, len(images) // 12)]
    w, h = picks[0].size
    mosaic = Image.new('RGB', (w * len(picks), h))
    for k, im in enumerate(picks):
        mosaic.paste(im, (k * w, 0))
    base = mosaic.quantize(colors=256 - len(KEEP), method=Image.Quantize.MEDIANCUT)
    colours = base.getpalette()[: (256 - len(KEEP)) * 3]
    for c in KEEP:
        colours += [int(c[i : i + 2], 16) for i in (1, 3, 5)]
    pal = Image.new('P', (1, 1))
    pal.putpalette(colours)
    return pal


def build_gif(frames, camera, end, path):
    if not frames:
        raise RuntimeError('no frames recorded')
    images = []
    i = 0
    last = Image.open(io.BytesIO(frames[0][1])).convert('RGB')
    n = int((end - SKIP) * FPS)
    for f in range(n):
        t = SKIP + f / FPS
        while i < len(frames) and frames[i][0] <= t:
            last = Image.open(io.BytesIO(frames[i][1])).convert('RGB')
            i += 1
        x, y, w, h = camera_at(camera, t)
        crop = last.crop((round(x), round(y), round(x + w), round(y + h))).resize(OUT_SIZE, Image.LANCZOS)
        images.append(crop)
    palette = shared_palette(images)
    gif = [im.quantize(palette=palette, dither=Image.Dither.NONE) for im in images]
    gif[0].save(path, save_all=True, append_images=gif[1:], duration=int(1000 / FPS), loop=0, optimize=True, disposal=1)
    return path.stat().st_size


async def main(names, channel):
    port = serve()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel=channel)
        for name in names:
            print('recording', name)
            frames, camera, end = await record(browser, port, name)
            size = build_gif(frames, camera, end, OUT_DIR / f'{name}.gif')
            print(f'  {len(frames)} frames, {end:.1f} s -> {name}.gif ({size / 1024:.0f} KB)')
        await browser.close()


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    channel = 'chrome' if '--chrome' in sys.argv else 'msedge'
    names = args or ['open', 'mark', 'drag', 'loop', 'status', 'flag']
    unknown = [n for n in names if n not in SCENES]
    if unknown:
        sys.exit('unknown scene: ' + ', '.join(unknown))
    asyncio.run(main(names, channel))
