#!/usr/bin/env python3
"""Serve dist/ at /brickbreaker/ for local verification on port 8936."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "dist"
PREFIX = "/brickbreaker/"


class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        rel = path[len(PREFIX):] if path.startswith(PREFIX) else path.lstrip("/")
        return str(ROOT / rel)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8936), partial(Handler, directory=str(ROOT))).serve_forever()
