"""Lightweight local static site preview server for AZUSTOCK SITE HUB."""
from __future__ import annotations

import argparse
import os
import sys
import urllib.parse
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))


class SitePreviewHandler(SimpleHTTPRequestHandler):
    """Serve static site with no-store cache headers and GitHub-Pages-style 404.html fallback."""

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        super().end_headers()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path in ("", "/"):
            base = Path(self.directory)
            entry = "/index_local.html" if (base / "index_local.html").is_file() else "/index.html"
            self.path = entry + (f"?{parsed.query}" if parsed.query else "")
        super().do_GET()

    def send_error(self, code: int, message: str | None = None, explain: str | None = None) -> None:
        if code == 404:
            not_found = Path(self.directory) / "404.html"
            if not_found.is_file():
                body = not_found.read_bytes()
                self.send_response(404)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(body)
                return
        super().send_error(code, message, explain)

    def log_message(self, format: str, *args) -> None:
        if os.environ.get("AZU_PREVIEW_VERBOSE"):
            super().log_message(format, *args)


def create_preview_server(serve_dir: Path, port: int = 8786) -> ThreadingHTTPServer:
    handler_cls = partial(SitePreviewHandler, directory=str(serve_dir))
    try:
        return ThreadingHTTPServer(("127.0.0.1", port), handler_cls)
    except OSError:
        return ThreadingHTTPServer(("127.0.0.1", 0), handler_cls)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Serve the built Azustock static site locally for live preview.")
    ap.add_argument("--port", type=int, default=8786, help="Port to listen on (default: 8786, 0 for random)")
    ap.add_argument("--no-open", "--no-browser", dest="no_open", action="store_true", help="Do not auto-open browser")
    ap.add_argument("--staged", action="store_true", help="Serve .gh-pages-temp instead of repo root")
    args = ap.parse_args(argv)

    serve_dir = (ROOT_DIR / ".gh-pages-temp") if args.staged else ROOT_DIR
    if not serve_dir.is_dir():
        print(f"[ERR] Preview directory does not exist: {serve_dir}", file=sys.stderr, flush=True)
        return 1

    server = create_preview_server(serve_dir, port=args.port)
    actual_port = server.server_address[1]
    url = f"http://127.0.0.1:{actual_port}/"
    print(f"Site Live Preview running at {url} (dir={serve_dir.name})", flush=True)
    if not args.no_open:
        try:
            webbrowser.open(url)
        except Exception:
            pass
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
