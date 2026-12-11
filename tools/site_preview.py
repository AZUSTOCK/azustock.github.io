"""Lightweight local static site preview server for AzuWorkflows Project Hub."""
from __future__ import annotations

import argparse
import atexit
import os
import sys
import threading
import urllib.parse
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent
SHELL_HTML_PATH = TOOLS_DIR / "site_preview_shell.html"

_BG_LOCK = threading.Lock()
_BG_PREVIEW: dict[str, object] = {"server": None, "thread": None, "root": "", "url": ""}


def _ensure_fresh_main_js(serve_dir: Path) -> None:
    try:
        if not (serve_dir / "src" / "js" / "01_config.js").is_file():
            return
        if str(TOOLS_DIR) not in sys.path:
            sys.path.insert(0, str(TOOLS_DIR))
        try:
            import bundle_frontend
            bundle_frontend.bundle_frontend(serve_dir, add_headers=False)
            return
        except ImportError:
            pass
        if str(serve_dir) not in sys.path:
            sys.path.insert(0, str(serve_dir))
        from tools.build.bundle_frontend import bundle_js, has_js_modules
        if has_js_modules(serve_dir):
            bundle_js(serve_dir)
    except (ImportError, OSError, ValueError) as exc:
        if os.environ.get("AZU_PREVIEW_VERBOSE"):
            print(f"[WARN] site_preview: {exc}", file=sys.stderr, flush=True)


class SitePreviewHandler(SimpleHTTPRequestHandler):
    """Serve static site with no-store cache headers and GitHub-Pages-style 404.html fallback."""

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        super().end_headers()

    def _resolve_site_entry(self) -> str:
        base = Path(self.directory)
        return "/index_local.html" if (base / "index_local.html").is_file() else "/index.html"

    def _serve_preview_shell(self) -> bool:
        if not SHELL_HTML_PATH.is_file():
            return False
        html = SHELL_HTML_PATH.read_text(encoding="utf-8").replace("__SITE_ENTRY__", self._resolve_site_entry())
        body = html.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)
        return True

    def do_GET(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path == "/main.js":
            _ensure_fresh_main_js(Path(self.directory))
        elif parsed.path in ("", "/"):
            qs = urllib.parse.parse_qs(parsed.query)
            raw_flag = (qs.get("raw") or [""])[0].strip().lower()
            if raw_flag not in ("1", "true", "yes") and self._serve_preview_shell():
                return
            self.path = self._resolve_site_entry() + (f"?{parsed.query}" if parsed.query else "")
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
    _ensure_fresh_main_js(serve_dir)
    handler_cls = partial(SitePreviewHandler, directory=str(serve_dir))
    try:
        return ThreadingHTTPServer(("127.0.0.1", port), handler_cls)
    except OSError:
        return ThreadingHTTPServer(("127.0.0.1", 0), handler_cls)


def stop_background_preview() -> dict:
    with _BG_LOCK:
        srv = _BG_PREVIEW.get("server")
        _BG_PREVIEW["server"] = None
        _BG_PREVIEW["thread"] = None
        _BG_PREVIEW["root"] = ""
        _BG_PREVIEW["url"] = ""
    if srv is not None:
        try:
            srv.shutdown()
            srv.server_close()
        except (OSError, RuntimeError, webbrowser.Error):
            pass
    return {"ok": True}


atexit.register(stop_background_preview)


def start_background_preview(serve_dir: Path, port: int = 8786) -> dict:
    resolved = Path(serve_dir).resolve()
    if not resolved.is_dir():
        raise FileNotFoundError(f"Preview directory does not exist: {resolved}")
    with _BG_LOCK:
        cur_srv = _BG_PREVIEW.get("server")
        cur_thread = _BG_PREVIEW.get("thread")
        if (
            cur_srv is not None
            and cur_thread is not None
            and getattr(cur_thread, "is_alive", lambda: False)()
            and _BG_PREVIEW.get("root") == str(resolved)
        ):
            return {"ok": True, "url": str(_BG_PREVIEW.get("url") or "")}
    stop_background_preview()
    srv = create_preview_server(resolved, port=port)
    actual_port = srv.server_address[1]
    url = f"http://127.0.0.1:{actual_port}/"
    th = threading.Thread(target=srv.serve_forever, daemon=True, name="AzuSitePreview")
    th.start()
    with _BG_LOCK:
        _BG_PREVIEW["server"] = srv
        _BG_PREVIEW["thread"] = th
        _BG_PREVIEW["root"] = str(resolved)
        _BG_PREVIEW["url"] = url
    return {"ok": True, "url": url}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Serve a static website locally for live preview.")
    ap.add_argument("--root", default=".", help="Website root directory (default: current directory)")
    ap.add_argument("--port", type=int, default=8786, help="Port to listen on (default: 8786, 0 for random)")
    ap.add_argument("--no-open", "--no-browser", dest="no_open", action="store_true", help="Do not auto-open browser")
    ap.add_argument("--staged", action="store_true", help="Serve .gh-pages-temp instead of root directory")
    args = ap.parse_args(argv)

    base_dir = Path(args.root).resolve()
    serve_dir = (base_dir / ".gh-pages-temp") if args.staged else base_dir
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
        except (OSError, RuntimeError, webbrowser.Error):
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
