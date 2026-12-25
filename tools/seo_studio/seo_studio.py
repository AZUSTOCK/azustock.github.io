"""Azustock SEO & Sitemap Studio — 本機視覺化 SEO、Sitemap 與 robots.txt 管理工具。

Python 3.10+, stdlib only. 共用 tools/common/web_server.py 與 tools/build/seo_feeds.py。
"""
from __future__ import annotations

import argparse
import copy
import hashlib
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import re
import secrets
from typing import Any, Mapping
from urllib.parse import urlsplit

from tools.build import seo_feeds
from tools.common.atomic_io import atomic_write_bytes
from tools.common.backup_store import BackupStore, MAX_BACKUPS, build_unified_diff
from tools.common.build_cache import file_lock
from tools.common.cout import cout
from tools.common.json_utils import format_json_pretty, strict_json
from tools.common.paths import BUILD_LOCK_REL, ROOT_DIR, is_ori_stem
from tools.common.web_server import LocalToolHandler, serve_local_http
from tools.config import site_config

HERE = Path(__file__).resolve().parent
MAX_BODY_BYTES = 2 * 1024 * 1024


def _digest(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def _read_optional_json(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _read_optional_text(path: Path) -> str:
    if not path.is_file():
        return ""
    try:
        return path.read_text(encoding="utf-8").replace("\r\n", "\n")
    except OSError:
        return ""


def _collect_parent_folders(rel_paths: list[str]) -> list[str]:
    folders: set[str] = set()
    for rel in rel_paths:
        parts = Path(rel).parts[:-1]
        for depth in range(1, len(parts) + 1):
            folders.add("/" + "/".join(parts[:depth]) + "/")
    return sorted(folders)


def scan_site_media(root: Path) -> tuple[list[dict[str, str]], list[str]]:
    """Scan projects/ for all classified media files (falling back to public_inventory.txt when projects/ is absent).

    Returns (sorted_media_entries, sorted_unique_folder_paths_with_slashes).
    """
    seen: set[str] = set()
    projects_dir = root / "projects"
    if projects_dir.is_dir():
        for p in projects_dir.rglob("*"):
            if not p.is_file() or is_ori_stem(p.stem):
                continue
            rel = p.relative_to(root).as_posix()
            if "/private/" in f"/{rel}/":
                continue
            if seo_feeds.classify_media_type(rel):
                seen.add(rel)
    else:
        inv = root / "tools" / "public-site-inventory" / "public_inventory.txt"
        if inv.is_file():
            for line in inv.read_text(encoding="utf-8", errors="ignore").splitlines():
                rel = line.strip().lstrip("./")
                if not rel or rel.startswith("api/") or "/private/" in f"/{rel}/" or is_ori_stem(Path(rel).stem):
                    continue
                if seo_feeds.classify_media_type(rel):
                    seen.add(rel)

    sorted_paths = sorted(seen)
    items: list[dict[str, str]] = []
    for rel in sorted_paths:
        mtype = seo_feeds.classify_media_type(rel) or "other"
        ext = Path(rel).suffix.lower()
        parent = "/" + "/".join(Path(rel).parts[:-1]) + "/" if len(Path(rel).parts) > 1 else "/"
        items.append({
            "rel": rel,
            "path": "/" + rel.lstrip("/"),
            "type": mtype,
            "ext": ext,
            "folder": parent,
        })
    return items, _collect_parent_folders(sorted_paths)


def scan_site_pdfs(root: Path) -> tuple[list[str], list[str]]:
    """Backward-compatible wrapper returning only PDF paths and their parent folders."""
    media_items, _ = scan_site_media(root)
    pdfs = [it["rel"] for it in media_items if it["type"] == "pdf"]
    return pdfs, _collect_parent_folders(pdfs)


_DYN_TAG_RE = re.compile(r"\?\?\[[^\]]*\]")
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_WS_RE = re.compile(r"\s+")


def _clean_seo_text(value: Any) -> str:
    """Strip ??[...] dynamic syntax, HTML tags, and collapse whitespace for SEO length checks."""
    text = str(value or "")
    text = _DYN_TAG_RE.sub("", text)
    text = _HTML_TAG_RE.sub("", text)
    return _WS_RE.sub(" ", text).strip()


def _audit_seo_health(
    projects_doc: Mapping[str, Any],
    tree: list[dict[str, Any]],
    media_statuses: list[dict[str, Any]],
) -> dict[str, Any]:
    """Run lightweight SEO health checks on included projects/articles and exposed media."""
    issues: list[dict[str, Any]] = []
    proj_map: dict[str, Mapping[str, Any]] = {}
    art_map: dict[str, Mapping[str, Any]] = {}
    for proj in projects_doc.get("projects") or ():
        if not isinstance(proj, Mapping):
            continue
        pid = str(proj.get("id") or "")
        if not pid:
            continue
        proj_map[pid] = proj
        for art in proj.get("articles") or ():
            if isinstance(art, Mapping) and art.get("id"):
                art_map[f"{pid}/{art['id']}"] = art

    title_seen: dict[str, list[str]] = {}
    for pnode in tree:
        nodes = [(pnode, proj_map.get(pnode["key"], {}), "專案")] + [
            (anode, art_map.get(anode["key"], {}), "文章") for anode in pnode.get("articles") or ()
        ]
        for node, raw_obj, kind in nodes:
            if not node.get("included"):
                continue
            title = _clean_seo_text(node.get("title"))
            desc = _clean_seo_text(raw_obj.get("description") or raw_obj.get("summary"))
            if title:
                title_seen.setdefault(title.lower(), []).append(node["key"])
            if len(title) > 65:
                issues.append({
                    "severity": "info",
                    "category": "title",
                    "key": node["key"],
                    "title": title,
                    "message": f"{kind}標題偏長（{len(title)} 字），搜尋結果可能被截斷。",
                })
            if not desc:
                issues.append({
                    "severity": "warn",
                    "category": "description",
                    "key": node["key"],
                    "title": title,
                    "message": f"{kind}缺少 description／簡介，將退回使用主站預設描述。",
                })
            elif len(desc) < 15:
                issues.append({
                    "severity": "info",
                    "category": "description",
                    "key": node["key"],
                    "title": title,
                    "message": f"{kind}簡介過短（{len(desc)} 字），建議補充至 30–140 字。",
                })
            elif len(desc) > 165:
                issues.append({
                    "severity": "info",
                    "category": "description",
                    "key": node["key"],
                    "title": title,
                    "message": f"{kind}簡介偏長（{len(desc)} 字），搜尋結果摘要可能被截斷。",
                })
            if not node.get("lastmod"):
                issues.append({
                    "severity": "info",
                    "category": "date",
                    "key": node["key"],
                    "title": title,
                    "message": f"{kind}沒有有效的 YYYY-MM-DD 日期，sitemap 將省略 <lastmod>。",
                })
            if node.get("is_wip"):
                issues.append({
                    "severity": "warn",
                    "category": "wip",
                    "key": node["key"],
                    "title": title,
                    "message": f"{kind}標記為 is_wip（施工中）但目前處於收錄狀態。",
                })

    for tkey, keys in title_seen.items():
        if len(keys) > 1:
            issues.append({
                "severity": "warn",
                "category": "duplicate",
                "key": ", ".join(keys[:4]),
                "title": tkey,
                "message": f"共有 {len(keys)} 個已收錄頁面使用相同標題，可能分散索引權重。",
            })

    exposed_non_img = [m for m in media_statuses if not m["blocked"] and m["type"] != "image"]
    if exposed_non_img:
        sample = ", ".join(m["path"] for m in exposed_non_img[:3])
        extra = f" 等 {len(exposed_non_img)} 筆" if len(exposed_non_img) > 3 else ""
        issues.append({
            "severity": "warn",
            "category": "media",
            "key": "robots.txt",
            "title": "非圖片媒體允許索引",
            "message": f"目前有 {len(exposed_non_img)} 個 PDF／影片／音訊／壓縮檔未被 robots.txt 封鎖（{sample}{extra}）。",
        })

    warn_count = sum(1 for i in issues if i["severity"] == "warn")
    info_count = len(issues) - warn_count
    return {
        "issues": issues,
        "total": len(issues),
        "warn_count": warn_count,
        "info_count": info_count,
    }


def _record_eval_stats(counters: dict[str, int], eval_info: Mapping[str, Any], *, is_article: bool) -> None:
    if eval_info["included"]:
        counters["article_urls" if is_article else "project_urls"] += 1
    else:
        counters["excluded_count"] += 1
        if eval_info["locked_excluded"]:
            counters["locked_count"] += 1
    if eval_info.get("is_wip"):
        counters["wip_count"] += 1


def _serialize_eval_node(entry: Mapping[str, Any], entry_id: str, eval_info: Mapping[str, Any]) -> dict[str, Any]:
    return {
        "id": entry_id,
        "title": str(entry.get("title") or entry_id),
        "date": str(entry.get("date") or ""),
        "key": eval_info["key"],
        "loc": eval_info["loc"],
        "included": eval_info["included"],
        "locked_excluded": eval_info["locked_excluded"],
        "reasons": eval_info["reasons"],
        "is_wip": bool(eval_info.get("is_wip")),
        "override": eval_info["override"],
        "lastmod": eval_info["lastmod"] or "",
        "default_lastmod": eval_info["default_lastmod"] or "",
    }


class SeoStudioEngine:
    def __init__(self, root: Path = ROOT_DIR, config_path: Path | None = None):
        self.root = Path(root).resolve()
        self.config_path = Path(config_path).resolve() if config_path else (self.root / "tools" / "config" / "site_config.json")
        self.lock_path = self.root / BUILD_LOCK_REL
        self.token = secrets.token_hex(24)

    def _backups(self) -> BackupStore:
        return BackupStore(
            self.root / "tools" / "seo_studio" / "backups",
            max_backups=MAX_BACKUPS,
        )

    def _read_config_raw(self) -> tuple[str, dict[str, Any]]:
        raw = self.config_path.read_text(encoding="utf-8-sig")
        cfg = strict_json(raw, expected_type=dict, source=str(self.config_path))
        return raw, cfg

    def _load_site_docs(self) -> tuple[dict[str, Any], dict[str, Any]]:
        projects_doc = _read_optional_json(self.root / "all_projects.json")
        logs_doc = _read_optional_json(self.root / "changelogs.json")
        return projects_doc, logs_doc

    def _validate_full_config(self, cfg: dict[str, Any]) -> None:
        svgs_path = self.config_path.parent / "svgs.json"
        svgs = site_config.load_svgs(svgs_path) if svgs_path.is_file() else None
        site_config.validate_config(cfg, svgs=svgs)

    def _maybe_generate_seo(self, cfg: Mapping[str, Any], generate_files: bool) -> dict[str, Any] | None:
        if not generate_files:
            return None
        site_url = str((cfg.get("site") or {}).get("url") or site_config.SITE_URL).rstrip("/")
        projects_doc, logs_doc = self._load_site_docs()
        return seo_feeds.generate_seo_files(
            self.root,
            projects_doc,
            logs_doc,
            site_url,
            seo_config=cfg.get("seo"),
        )

    def _build_evaluation(
        self,
        seo_cfg: Mapping[str, Any],
        *,
        site_url: str,
        projects_doc: Mapping[str, Any],
        logs_doc: Mapping[str, Any],
    ) -> dict[str, Any]:
        norm_seo = seo_feeds.normalize_seo_config(seo_cfg)
        sitemap_xml, url_count = seo_feeds.render_sitemap_xml(
            projects_doc, site_url, logs_doc=logs_doc, seo_config=norm_seo
        )
        robots_txt = seo_feeds.render_robots_txt(site_url, seo_config=norm_seo)
        allow_rules = seo_feeds.compute_robots_allow_rules(norm_seo)
        disallow_rules = seo_feeds.compute_robots_disallow_rules(norm_seo)

        media_entries, media_folders = scan_site_media(self.root)
        media_statuses: list[dict[str, Any]] = []
        media_counts: dict[str, dict[str, int]] = {
            mtype: {"total": 0, "blocked": 0, "allowed": 0}
            for mtype in seo_feeds.MEDIA_TYPE_EXTENSIONS
        }
        media_blocked_total = 0
        for item in media_entries:
            ev = seo_feeds.evaluate_robots_path(item["rel"], disallow_rules, allow_rules)
            blocked = not ev["allowed"]
            if blocked:
                media_blocked_total += 1
            bucket = media_counts.setdefault(item["type"], {"total": 0, "blocked": 0, "allowed": 0})
            bucket["total"] += 1
            bucket["blocked" if blocked else "allowed"] += 1
            media_statuses.append({
                "path": item["path"],
                "type": item["type"],
                "ext": item["ext"],
                "folder": item["folder"],
                "blocked": blocked,
                "matched_rule": ev["matched_rule"] or "",
                "matched_type": ev["matched_type"],
            })

        pdf_statuses = [m for m in media_statuses if m["type"] == "pdf"]
        pdf_folders = _collect_parent_folders([it["rel"] for it in media_entries if it["type"] == "pdf"])
        pdf_blocked = sum(1 for m in pdf_statuses if m["blocked"])

        categories_raw = projects_doc.get("categories") if isinstance(projects_doc.get("categories"), Mapping) else {}
        category_index: dict[str, dict[str, Any]] = {}
        tree: list[dict[str, Any]] = []
        counters = {
            "project_urls": 0,
            "article_urls": 0,
            "excluded_count": 0,
            "locked_count": 0,
            "wip_count": 0,
        }

        for project in projects_doc.get("projects") or ():
            if not isinstance(project, Mapping):
                continue
            proj_id = str(project.get("id") or "")
            if not proj_id:
                continue
            p_eval = seo_feeds.evaluate_sitemap_entry(project, None, site_url=site_url, seo_config=norm_seo)
            _record_eval_stats(counters, p_eval, is_article=False)

            articles_out: list[dict[str, Any]] = []
            for article in project.get("articles") or ():
                if not isinstance(article, Mapping):
                    continue
                art_id = str(article.get("id") or "")
                if not art_id:
                    continue
                a_eval = seo_feeds.evaluate_sitemap_entry(project, article, site_url=site_url, seo_config=norm_seo)
                _record_eval_stats(counters, a_eval, is_article=True)
                articles_out.append(_serialize_eval_node(article, art_id, a_eval))

            cat_key = str(project.get("category") or "uncategorized")
            cat_meta = categories_raw.get(cat_key) if isinstance(categories_raw, Mapping) else None
            cat_label = str(cat_meta.get("title") or cat_key) if isinstance(cat_meta, Mapping) else cat_key
            c_entry = category_index.setdefault(cat_key, {"id": cat_key, "label": cat_label, "projects": 0, "articles": 0})
            c_entry["projects"] += 1
            c_entry["articles"] += len(articles_out)

            node = _serialize_eval_node(project, proj_id, p_eval)
            node["category"] = cat_key
            node["category_label"] = cat_label
            node["articles"] = articles_out
            tree.append(node)

        seo_audit = _audit_seo_health(projects_doc, tree, media_statuses)
        disk_sitemap = _read_optional_text(self.root / "sitemap.xml")
        disk_robots = _read_optional_text(self.root / "robots.txt")

        return {
            "seo": norm_seo,
            "tree": tree,
            "categories": list(category_index.values()),
            "media_types": [
                {
                    "id": mtype,
                    "label": seo_feeds.MEDIA_TYPE_LABELS[mtype],
                    "extensions": list(exts),
                    **media_counts.get(mtype, {"total": 0, "blocked": 0, "allowed": 0}),
                }
                for mtype, exts in seo_feeds.MEDIA_TYPE_EXTENSIONS.items()
            ],
            "media_files": media_statuses,
            "media_folders": media_folders,
            "pdf_files": pdf_statuses,
            "pdf_folders": pdf_folders,
            "seo_audit": seo_audit,
            "preview": {
                "sitemap_xml": sitemap_xml,
                "robots_txt": robots_txt,
                "sitemap_diff": build_unified_diff(disk_sitemap, sitemap_xml, label="sitemap.xml"),
                "robots_diff": build_unified_diff(disk_robots, robots_txt, label="robots.txt"),
                "stats": {
                    "total_urls": url_count,
                    **counters,
                    "media_total": len(media_statuses),
                    "media_blocked": media_blocked_total,
                    "media_allowed": len(media_statuses) - media_blocked_total,
                    "pdf_total": len(pdf_statuses),
                    "pdf_blocked": pdf_blocked,
                    "pdf_allowed": len(pdf_statuses) - pdf_blocked,
                    "audit_total": seo_audit["total"],
                    "audit_warns": seo_audit["warn_count"],
                },
            },
        }

    def get_state(self) -> dict[str, Any]:
        raw, cfg = self._read_config_raw()
        site_url = str((cfg.get("site") or {}).get("url") or site_config.SITE_URL).rstrip("/")
        projects_doc, logs_doc = self._load_site_docs()
        evaluated = self._build_evaluation(
            cfg.get("seo"),
            site_url=site_url,
            projects_doc=projects_doc,
            logs_doc=logs_doc,
        )
        return {
            "token": self.token,
            "digest": _digest(raw),
            "site_url": site_url,
            "config_path": self.config_path.relative_to(self.root).as_posix()
            if self.config_path.is_relative_to(self.root)
            else str(self.config_path),
            "backups": self._backups().list_backups(),
            **evaluated,
        }

    def preview_seo(self, seo_payload: Any) -> dict[str, Any]:
        if not isinstance(seo_payload, Mapping):
            raise ValueError("seo payload must be a JSON object")
        seo_feeds.validate_seo_config(seo_payload)
        _, cfg = self._read_config_raw()
        site_url = str((cfg.get("site") or {}).get("url") or site_config.SITE_URL).rstrip("/")
        projects_doc, logs_doc = self._load_site_docs()
        return self._build_evaluation(
            seo_payload,
            site_url=site_url,
            projects_doc=projects_doc,
            logs_doc=logs_doc,
        )

    def save(
        self,
        seo_payload: Any,
        *,
        expected_digest: str = "",
        generate_files: bool = True,
    ) -> dict[str, Any]:
        if not isinstance(seo_payload, Mapping):
            raise ValueError("seo payload must be a JSON object")
        seo_feeds.validate_seo_config(seo_payload)
        norm_seo = seo_feeds.normalize_seo_config(seo_payload)

        with file_lock(str(self.lock_path)):
            raw, cfg = self._read_config_raw()
            current_digest = _digest(raw)
            if expected_digest and expected_digest != current_digest:
                raise RuntimeError("site_config.json 已被外部修改，請重新載入後再儲存。")

            updated = copy.deepcopy(cfg)
            updated["seo"] = norm_seo
            self._validate_full_config(updated)

            backup_name = self._backups().capture_workspace(
                self.root, source="seo_studio", config_path=self.config_path
            )
            serialized = format_json_pretty(updated)
            atomic_write_bytes(self.config_path, serialized.encode("utf-8"))
            generated = self._maybe_generate_seo(updated, generate_files)

        return {
            "ok": True,
            "backup": backup_name,
            "generated": generated,
            "state": self.get_state(),
        }

    def restore(self, backup_name: str, *, generate_files: bool = True) -> dict[str, Any]:
        _target, snap = self._backups().load_snapshot(backup_name)
        backup_text = snap["site_config"]
        restored_cfg = strict_json(backup_text, expected_type=dict, source=backup_name)
        self._validate_full_config(restored_cfg)

        with file_lock(str(self.lock_path)):
            safety_backup = self._backups().capture_workspace(
                self.root, source="seo_studio_restore", config_path=self.config_path
            )
            atomic_write_bytes(self.config_path, backup_text.replace("\r\n", "\n").encode("utf-8"))
            generated = self._maybe_generate_seo(restored_cfg, generate_files)

        return {
            "ok": True,
            "restored": backup_name,
            "safety_backup": safety_backup,
            "generated": generated,
            "state": self.get_state(),
        }


def create_handler(engine: SeoStudioEngine, html_path: Path):
    assets_dir = html_path.parent / "assets"

    class SeoStudioHandler(LocalToolHandler):
        def _read_json_body(self):
            return super()._read_json_body(
                max_bytes=MAX_BODY_BYTES,
                token_header="X-Seo-Token",
                expected_token=engine.token,
            )

        def do_GET(self):
            path = urlsplit(self.path).path
            try:
                if path in ("/", "/index.html"):
                    self._send_html(html_path.read_bytes())
                elif path.startswith("/assets/"):
                    self._serve_static_dir(assets_dir, path[len("/assets/"):])
                elif path == "/api/state":
                    self._send_json(200, engine.get_state())
                else:
                    self._send_json(404, {"error": "Not Found"})
            except Exception as exc:
                self._send_json(500, {"error": str(exc)})

        def do_POST(self):
            path = urlsplit(self.path).path
            try:
                body = self._read_json_body()
                if path == "/api/preview":
                    self._send_json(200, engine.preview_seo(body.get("seo")))
                elif path == "/api/test-path":
                    seo_payload = body.get("seo")
                    if seo_payload is not None:
                        seo_feeds.validate_seo_config(seo_payload)
                    allow_r = seo_feeds.compute_robots_allow_rules(seo_payload)
                    disallow_r = seo_feeds.compute_robots_disallow_rules(seo_payload)
                    self._send_json(200, seo_feeds.evaluate_robots_path(str(body.get("path") or ""), disallow_r, allow_r))
                elif path == "/api/save":
                    result = engine.save(
                        body.get("seo"),
                        expected_digest=str(body.get("digest") or ""),
                        generate_files=bool(body.get("generate", True)),
                    )
                    self._send_json(200, result)
                elif path == "/api/restore":
                    result = engine.restore(
                        str(body.get("name") or ""),
                        generate_files=bool(body.get("generate", True)),
                    )
                    self._send_json(200, result)
                else:
                    self._send_json(404, {"error": "Not Found"})
            except PermissionError as exc:
                self._send_json(403, {"error": str(exc)})
            except RuntimeError as exc:
                self._send_json(409, {"error": str(exc)})
            except (ValueError, FileNotFoundError) as exc:
                self._send_json(400, {"error": str(exc)})
            except Exception as exc:
                self._send_json(500, {"error": str(exc)})

    return SeoStudioHandler


def serve(root: Path = ROOT_DIR, *, port: int = 0, open_browser: bool = True):
    engine = SeoStudioEngine(root=root)
    html_path = HERE / "seo_studio.html"
    if not html_path.is_file():
        raise FileNotFoundError(f"找不到前端介面檔案：{html_path}")
    serve_local_http(
        lambda p: ThreadingHTTPServer(("127.0.0.1", p), create_handler(engine, html_path)),
        port=port,
        fallback_random_port=False,
        open_browser=open_browser,
        tool_id="seo_studio",
        root_dir=root,
        banner_fn=lambda srv, url: (
            cout.stage("SEO & Sitemap Studio", f"本機服務已啟動：{url}", icon_key="config"),
            cout.info(f"設定檔：{engine.config_path}", icon_key="folder"),
            cout.info("按 Ctrl+C 停止服務。"),
        ),
        stop_message="\n[SEO & Sitemap Studio] 已停止服務。",
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description="Azustock SEO & Sitemap 本機視覺化管理工具")
    parser.add_argument("--port", type=int, default=0, help="監聽埠號（預設 0 自動選擇空埠）")
    parser.add_argument("--no-open", action="store_true", help="啟動後不自動開啟瀏覽器")
    args = parser.parse_args(argv)
    serve(port=args.port, open_browser=not args.no_open)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
