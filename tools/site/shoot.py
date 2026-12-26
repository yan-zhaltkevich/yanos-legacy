"""Screenshots of the demo YanOS (tools/site/demo.py running) for the public site, with headless Chrome.

    .venv/bin/python tools/site/shoot.py --lang ru      # -> site/shots/ru/<name>-phone.webp, <name>-desk.webp

Chrome runs with a throwaway profile; the demo session cookie is read from the demo's own folder.
"""
import argparse
import asyncio
import base64
import glob
import io
import json
import os
import shutil
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

import websockets
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
BASE = "http://os.yanos.localhost:7790/"
CHROME = shutil.which("google-chrome") or shutil.which("chromium") or "google-chrome"

# name: (hash of the launcher, extra JS to run before the shot)
SHOTS = {
    "home": ("#/", ""),
    "apps": ("#/", "document.querySelector('button[data-dot=\"1\"]')?.click()"),
    "todo": ("#/a/todo", ""),
    "notes": ("#/a/notes", "document.querySelector('.section .row.tappable')?.click()"),
    "calendar": ("#/a/calendar", ""),
    "finance": ("#/a/finance", ""),
    "games": ("#/a/gamecenter", ""),
    "calories": ("#/a/calories", ""),
    "settings": ("#/settings", ""),
}
DEVICES = {
    "phone": {"width": 390, "height": 844, "deviceScaleFactor": 3, "mobile": True},
    "desk": {"width": 1440, "height": 900, "deviceScaleFactor": 2, "mobile": False},
}


class CDP:
    def __init__(self, ws):
        self.ws, self.n = ws, 0

    async def __call__(self, method, **params):
        self.n += 1
        my = self.n
        await self.ws.send(json.dumps({"id": my, "method": method, "params": params}))
        while True:
            msg = json.loads(await self.ws.recv())
            if msg.get("id") == my:
                if "error" in msg:
                    raise RuntimeError(f"{method}: {msg['error']}")
                return msg.get("result", {})


async def shoot(port, token, out: Path, only):
    tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/json"))
    page = next(t for t in tabs if t["type"] == "page")
    async with websockets.connect(page["webSocketDebuggerUrl"], max_size=1 << 28) as ws:
        cdp = CDP(ws)
        await cdp("Network.enable")
        await cdp("Network.setCookie", name="__Host-yanos", value=token, url=BASE, path="/", secure=True)
        await cdp("Emulation.setEmulatedMedia", features=[{"name": "prefers-color-scheme", "value": "dark"}])
        # the splash plays once per session (boot.js): mark it played, and close the first-visit tips once
        await cdp("Page.navigate", url=BASE)
        await asyncio.sleep(3)
        await cdp("Runtime.evaluate", expression="sessionStorage.setItem('yanos-splash', '1')")
        await cdp("Runtime.evaluate", expression="document.querySelectorAll('[data-tip]').forEach(b => b.click())")
        await asyncio.sleep(1)
        for dev, metrics in DEVICES.items():
            await cdp("Emulation.setDeviceMetricsOverride", **metrics)
            await cdp("Emulation.setTouchEmulationEnabled", enabled=metrics["mobile"])
            for name, (hash_, js) in SHOTS.items():
                if only and name not in only:
                    continue
                await cdp("Page.navigate", url=BASE + hash_)
                await asyncio.sleep(2.5)
                await cdp("Runtime.evaluate", expression="document.querySelectorAll('[data-tip]').forEach(b => b.click())")
                if js:
                    await cdp("Runtime.evaluate", expression=js)
                    await asyncio.sleep(1.2)
                shot = await cdp("Page.captureScreenshot", format="png")
                img = Image.open(io.BytesIO(base64.b64decode(shot["data"])))
                path = out / f"{name}-{dev}.webp"
                img.save(path, "WEBP", quality=86, method=6)
                print(path.relative_to(ROOT), img.size)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lang", default="ru")
    ap.add_argument("only", nargs="*")
    args = ap.parse_args()
    demo = max(glob.glob(os.path.join(tempfile.gettempdir(), "yanos-demo-*")), key=os.path.getmtime)
    token = Path(demo, "token").read_text().strip()
    out = ROOT / "site" / "shots" / args.lang
    out.mkdir(parents=True, exist_ok=True)
    profile = tempfile.mkdtemp(prefix="yanos-shoot-")
    port = 9333
    chrome = subprocess.Popen([CHROME, "--headless=new", f"--remote-debugging-port={port}", f"--user-data-dir={profile}",
                               "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--mute-audio",
                               "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(50):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/json/version")
                break
            except OSError:
                time.sleep(0.2)
        asyncio.run(shoot(port, token, out, set(args.only)))
    finally:
        chrome.terminate()
        chrome.wait(10)
        shutil.rmtree(profile, ignore_errors=True)


if __name__ == "__main__":
    main()
