"""Unit tests for Content Studio backend helpers (zero external dependencies).

Run from content_studio/ directory:
    python3 -m unittest tests/test_content_studio.py -v
"""
from __future__ import annotations

import re
import tempfile
import unittest
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse


# Load _inject_asset_versions directly from content_studio.py without booting HTTP server
def _load_inject_asset_versions(assets_dir: Path):
    src = Path(__file__).resolve().parent.parent / "content_studio.py"
    code = src.read_text(encoding="utf-8")
    m = re.search(r"(_RE_ASSET_URL\s*=.*?def _inject_asset_versions\(.*?return _RE_ASSET_URL\.sub\(_repl, html_text\))", code, re.S)
    assert m, "_inject_asset_versions not found in content_studio.py"
    ns = {"re": re, "ASSETS_DIR": assets_dir}
    exec(m.group(1), ns)
    return ns["_inject_asset_versions"]


# Load _audit_markdown_refs & regexes directly from studio_tools.py with minimal ops stub
def _load_audit_markdown_refs():
    src = Path(__file__).resolve().parent.parent / "studio_tools.py"
    code = src.read_text(encoding="utf-8")
    i1 = code.index("_RE_MD_IMG_REF =")
    i2 = code.index("def audit_content_health(")
    snippet = code[i1:i2]

    class _OpsStub:
        @staticmethod
        def _resolve_media_with_fallback(p: Path):
            return (p, False) if p.is_file() else (None, False)

    def _mask_code(text: str) -> str:
        # Strip fenced code blocks and inline code spans
        text = re.sub(r"```[\s\S]*?```", "", text)
        text = re.sub(r"`[^`\n]+`", "", text)
        return text

    ns = {
        "re": re,
        "os": __import__("os"),
        "Path": Path,
        "Any": object,
        "parse_qs": parse_qs,
        "unquote": unquote,
        "urlparse": urlparse,
        "ops": _OpsStub,
        "_normalize_lf": lambda s: s.replace("\r\n", "\n"),
        "mask_markdown_code": _mask_code,
    }
    exec(snippet, ns)
    return ns["_audit_markdown_refs"]


class TestContentStudioBackend(unittest.TestCase):
    def test_inject_asset_versions(self):
        with tempfile.TemporaryDirectory() as td:
            assets = Path(td)
            (assets / "app.js").write_text("console.log(1);", encoding="utf-8")
            (assets / "studio.css").write_text("body{}", encoding="utf-8")
            inject = _load_inject_asset_versions(assets)
            html = (
                '<link rel="stylesheet" href="/assets/studio.css">'
                '<script src="/assets/app.js"></script>'
                '<script src="/assets/missing.js"></script>'
                '<script src="/assets/app.js?v=already"></script>'
            )
            out = inject(html)
            self.assertRegex(out, r'/assets/studio\.css\?v=\d+')
            self.assertRegex(out, r'/assets/app\.js\?v=\d+')
            self.assertIn('src="/assets/missing.js"', out)
            self.assertIn('src="/assets/app.js?v=already"', out)

    def test_audit_markdown_refs_links_anchors_and_images(self):
        audit_refs = _load_audit_markdown_refs()
        with tempfile.TemporaryDirectory() as td:
            site_root = Path(td)
            proj_root = site_root / "projects"
            art_dir = proj_root / "writing" / "01_demo" / "articles" / "01_intro"
            art_dir.mkdir(parents=True)
            (art_dir / "ok.webp").write_bytes(b"img")

            md = "\n".join([
                "![ok](./ok.webp)",
                "![missing](./missing.png)",
                '<img src="./also_missing.jpg" alt="x">',
                '<audio src="./bgm.mp3"></audio>',
                '<iframe src="/embed/demo"></iframe>',
                "[good self](#sec-1)",
                "[bad self](#no-such-sec)",
                "[good art](/?p=demo&a=intro#sec-1)",
                "[bad art](/?p=demo&a=ghost)",
                "[bad art anchor](/?p=demo&a=intro#wrong-h)",
                "[bad proj](/?p=nope)",
                "```md\n![ignored](./not_real.png)\n[ignored](/?p=fake)\n```",
            ])
            issues, b_lnk, b_img = audit_refs(
                md,
                art_dir,
                proj_root,
                site_root,
                own_anchors={"sec-1"},
                valid_projects={"demo"},
                valid_articles={("demo", "intro"): {"sec-1"}},
                project_anchors={"demo": set()},
            )
            msgs = [x["message"] for x in issues]
            self.assertEqual(b_img, 2, f"Unexpected image issues: {msgs}")
            self.assertEqual(b_lnk, 4, f"Unexpected link issues: {msgs}")
            self.assertFalse(any("bgm.mp3" in m for m in msgs))
            self.assertFalse(any("embed/demo" in m for m in msgs))
            self.assertFalse(any("not_real.png" in m for m in msgs))


if __name__ == "__main__":
    unittest.main()
