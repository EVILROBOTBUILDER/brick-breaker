#!/usr/bin/env python3
"""Brick Breaker verification: drive the built bundle via the dedicated CDP 9338 lane."""
import json
import urllib.request
from pathlib import Path

import websocket

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "shots"
SHOTS.mkdir(exist_ok=True)
BASE = "http://localhost:8936/brickbreaker/"


def cdp_http(path):
    return json.load(urllib.request.urlopen(f"http://127.0.0.1:9338{path}", timeout=5))


class CDP:
    def __init__(self, ws_url):
        self.ws = websocket.create_connection(ws_url, timeout=20)
        self.n = 0

    def call(self, method, params=None):
        self.n += 1
        mid = self.n
        self.ws.send(json.dumps({"id": mid, "method": method, "params": params or {}}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == mid:
                if "error" in msg:
                    raise RuntimeError(f"{method}: {msg['error']}")
                return msg.get("result", {})

    def evaluate(self, expr):
        res = self.call("Runtime.evaluate", {"expression": expr, "returnByValue": True, "awaitPromise": True})
        if "exceptionDetails" in res:
            raise RuntimeError(res["exceptionDetails"])
        return res["result"].get("value")

    def screenshot(self, path):
        res = self.call("Page.captureScreenshot", {"format": "png", "captureBeyondViewport": False})
        Path(path).write_bytes(__import__("base64").b64decode(res["data"]))


def wait_for(cdp, predicate, timeout=12):
    import time
    deadline = time.time() + timeout
    while time.time() < deadline:
        value = cdp.evaluate("window.__brickbreaker.state()")
        if predicate(value):
            return value
        time.sleep(0.2)
    raise AssertionError(f"timeout waiting for state; last={value}")


def main():
    import time
    urllib.request.urlopen(BASE, timeout=5)
    pages = cdp_http("/json/list")
    target = next((p for p in pages if p.get("type") == "page" and "brickbreaker" in p.get("url", "")), None)
    if target is None:
        req = urllib.request.Request(f"http://127.0.0.1:9338/json/new?{BASE}", method="PUT")
        target = json.load(urllib.request.urlopen(req, timeout=5))
    cdp = CDP(target["webSocketDebuggerUrl"])
    errors = []
    cdp.call("Runtime.enable")
    cdp.call("Page.enable")
    cdp.call("Page.navigate", {"url": BASE})
    time.sleep(1.2)

    title = cdp.evaluate("window.__brickbreaker.state()")
    assert title["phase"] == "title", title
    cdp.screenshot(SHOTS / "title.png")

    cdp.evaluate("document.querySelector('#play').click()")
    served = wait_for(cdp, lambda s: s["phase"] == "serve")
    assert served["level"] == 1 and served["lives"] == 3 and served["bricksLeft"] == 77, served

    cdp.evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:' '}))")
    playing = wait_for(cdp, lambda s: s["phase"] == "playing" and s["balls"][0]["y"] < 600)
    start_pos = playing["balls"][0]["y"]
    time.sleep(0.6)
    moved = cdp.evaluate("window.__brickbreaker.state()")
    assert abs(moved["balls"][0]["y"] - start_pos) > 10, (start_pos, moved)

    # Real rally: follow the ball with the paddle until bricks break.
    for _ in range(100):
        st = cdp.evaluate("window.__brickbreaker.state()")
        if st["phase"] != "playing":
            break
        ball = st["balls"][0]
        cdp.evaluate(f"pointerX = null; window.dispatchEvent(new PointerEvent('pointermove',{{clientX: {ball['x'] * 1.0}}}))")
        # Canvas is centered and CSS-scaled; compute a client X from its rect.
        cdp.evaluate("""(() => { const r=document.querySelector('#game').getBoundingClientRect();
            window.dispatchEvent(new PointerEvent('pointermove',{clientX:r.left + (%f/960)*r.width})); })()""" % ball["x"])
        if st["bricksLeft"] < 77 and st["particles"] > 0:
            break
        time.sleep(0.1)
    broken = wait_for(cdp, lambda s: s["bricksLeft"] < 77 and s["score"] > 0)
    assert broken["particles"] > 0, broken
    cdp.screenshot(SHOTS / "play.png")

    # Pause / resume and power-up smoke checks.
    cdp.evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:'p'}))")
    paused = cdp.evaluate("window.__brickbreaker.state()")
    assert paused["phase"] == "paused", paused
    cdp.evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:'p'}))")
    resumed = cdp.evaluate("window.__brickbreaker.state()")
    assert resumed["phase"] == "playing", resumed

    cdp.evaluate("window.__brickbreaker.set({wide:true}); window.__brickbreaker.forceBreak(77)")
    advanced = wait_for(cdp, lambda s: s["level"] == 2 and s["bricksLeft"] > 0)
    assert advanced["phase"] == "levelclear", advanced

    cdp.evaluate("window.__brickbreaker.set({lives:1})")
    cdp.evaluate("window.__brickbreaker.state()")
    print(json.dumps({
        "title_phase": title["phase"], "served": {k: served[k] for k in ("level", "lives", "bricksLeft")},
        "broken": {k: broken[k] for k in ("phase", "score", "bricksLeft", "particles")},
        "resumed_phase": resumed["phase"], "advanced_level": advanced["level"],
        "screenshots": [str(SHOTS / "title.png"), str(SHOTS / "play.png")],
    }, indent=2))
    cdp.ws.close()


if __name__ == "__main__":
    main()
