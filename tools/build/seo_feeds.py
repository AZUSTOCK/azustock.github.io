"""Build-time generators and shared visibility rules for SEO & Atom feed files.

Python 3.9+, stdlib only. Used by generate_projects.py and release_validation.py (UI managed by AzuWorkflows /seo-studio).
"""
from __future__ import annotations

from datetime import date as _date
import json
from pathlib import Path
import re
from typing import Any, Callable, Mapping, Sequence
from urllib.parse import quote
from xml.sax.saxutils import escape as _xml_escape

from tools.common.atomic_io import atomic_write_bytes

SITEMAP_NS = "http://www.sitemaps.org/schemas/sitemap/0.9"
ATOM_NS = "http://www.w3.org/2005/Atom"

DEFAULT_MAX_FEED_ENTRIES = 30
DEFAULT_RESERVED_ARTICLES = 15
DEFAULT_FEED_TIMEZONE = "+08:00"
DEFAULT_NOTIF_MAX_ITEMS = 8
DEFAULT_NOTIF_EXPIRE_DAYS = 14
DEFAULT_SITE_TITLE = "風川梓 | Azustock"
DEFAULT_SITE_SUBTITLE = "程式、金融、像素、音符、字詞。"
DEFAULT_AUTHOR_NAME = "風川梓"
FALLBACK_ATOM_UPDATED = "1970-01-01T00:00:00Z"

VALID_URL_MODES = frozenset({"spa", "api"})
VALID_PDF_POLICIES = frozenset({"allow", "block_all", "block_paths"})
VALID_MEDIA_POLICIES = VALID_PDF_POLICIES
VALID_LOCK_RULE_TYPES = frozenset({"meta_noindex", "path_glob", "meta_match", "field_truthy", "field_equals"})
DEFAULT_LOCK_RULES: tuple[dict[str, Any], ...] = (
    {"type": "field_truthy", "field": "is_hidden", "label": "hidden", "enabled": True},
    {"type": "field_equals", "field": "lock_mode", "value": "hidden", "label": "lock_hidden", "enabled": True},
    {"type": "field_truthy", "field": "required_key", "label": "required_key", "enabled": True},
    {"type": "field_truthy", "field": "is_sensitive", "label": "sensitive", "enabled": True},
)

MEDIA_TYPE_EXTENSIONS: dict[str, tuple[str, ...]] = {
    "pdf": (".pdf",),
    "video": (".mp4", ".webm", ".mov", ".m4v", ".mkv"),
    "audio": (".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aac"),
    "archive": (".zip", ".rar", ".7z", ".tar", ".gz"),
    "image": (".webp", ".jpg", ".jpeg", ".png", ".gif", ".avif", ".svg"),
}
MEDIA_TYPE_LABELS: dict[str, str] = {
    "pdf": "PDF 文件",
    "video": "影片",
    "audio": "音訊",
    "archive": "壓縮檔",
    "image": "圖片",
}
_EXT_TO_MEDIA_TYPE: dict[str, str] = {
    ext: mtype for mtype, exts in MEDIA_TYPE_EXTENSIONS.items() for ext in exts
}
_EXT_RE = re.compile(r"^\.?[a-zA-Z0-9]{1,12}$")

DEFAULT_SEO_CONFIG: dict[str, Any] = {
    "sitemap": {
        "url_mode": "spa",
        "include_wip": False,
        "include_projects": True,
        "include_articles": True,
        "exclude_categories": [],
        "overrides": {},
    },
    "robots": {
        "block_ai_crawlers": True,
        "block_api_share_pages": False,
        "block_source_files": False,
        "pdf_policy": "allow",
        "blocked_pdf_paths": [],
        "media_policies": {
            "pdf": "allow",
            "video": "allow",
            "audio": "allow",
            "archive": "allow",
            "image": "allow",
        },
        "blocked_media_paths": [],
        "blocked_extensions": [],
        "custom_allow": [],
        "custom_disallow": [],
    },
}


def classify_media_type(rel_path: str) -> str | None:
    """Return canonical media type ('pdf', 'video', 'audio', 'archive', 'image') for a path, else None."""
    ext = Path(str(rel_path or "")).suffix.lower()
    return _EXT_TO_MEDIA_TYPE.get(ext)


def normalize_extension(raw: Any) -> str:
    """Normalize an extension string like 'mp4' or '.MP4' -> '.mp4'; return '' if invalid."""
    text = str(raw or "").strip().lower()
    if not text or not _EXT_RE.match(text):
        return ""
    return text if text.startswith(".") else "." + text

_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_XML_ILLEGAL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def _clean_xml_text(value: Any) -> str:
    return _XML_ILLEGAL_RE.sub("", str(value or ""))


def _xml_text(value: Any) -> str:
    return _xml_escape(_clean_xml_text(value))


def _xml_attr(value: Any) -> str:
    return _xml_escape(_clean_xml_text(value), {'"': "&quot;", "'": "&apos;"})


def _normalize_origin(site_url: str) -> str:
    origin = str(site_url or "").strip().rstrip("/")
    if not origin:
        raise ValueError("site_url must be a non-empty origin URL")
    return origin


def normalize_robots_path(raw: Any, *, ensure_trailing_slash: bool = False) -> str:
    """Normalize a robots.txt Disallow path (must start with '/', no control chars)."""
    text = str(raw or "").strip().replace("\\", "/")
    if not text or any(c in text for c in ("\r", "\n", "\x00")):
        return ""
    if not text.startswith("/"):
        text = "/" + text
    text = re.sub(r"/{2,}", "/", text)
    if ensure_trailing_slash and not text.endswith("/"):
        text += "/"
    return text


def _dedupe_robots_paths(values: Any, *, ensure_trailing_slash: bool) -> list[str]:
    result: list[str] = []
    seen: set[str] = set()
    for p in values or ():
        norm = normalize_robots_path(p, ensure_trailing_slash=ensure_trailing_slash)
        if norm and norm not in seen:
            seen.add(norm)
            result.append(norm)
    return result


def validate_seo_config(seo: Any) -> None:
    """Validate optional site_config['seo'] structure against Single Source of Truth rules."""
    if seo is None:
        return
    if not isinstance(seo, Mapping):
        raise ValueError("seo must be an object")
    sitemap = seo.get("sitemap")
    if sitemap is not None:
        if not isinstance(sitemap, Mapping):
            raise ValueError("seo.sitemap must be an object")
        if "url_mode" in sitemap and str(sitemap["url_mode"]).strip().lower() not in VALID_URL_MODES:
            raise ValueError(f"Invalid seo.sitemap.url_mode: {sitemap['url_mode']!r}")
        for bkey in ("include_wip", "include_projects", "include_articles"):
            if bkey in sitemap and not isinstance(sitemap[bkey], bool):
                raise ValueError(f"seo.sitemap.{bkey} must be a boolean")
        if "lock_rules" in sitemap and sitemap["lock_rules"] is not None:
            lr = sitemap["lock_rules"]
            if not isinstance(lr, list):
                raise ValueError("seo.sitemap.lock_rules must be a list or null")
            for idx, rule in enumerate(lr):
                if not isinstance(rule, Mapping):
                    raise ValueError(f"seo.sitemap.lock_rules[{idx}] must be an object")
                rtype = str(rule.get("type") or "").strip().lower()
                if rtype not in VALID_LOCK_RULE_TYPES:
                    raise ValueError(f"Invalid seo.sitemap.lock_rules[{idx}].type: {rtype!r}")
        if "exclude_categories" in sitemap:
            cats = sitemap["exclude_categories"]
            if not isinstance(cats, list) or any(not isinstance(c, str) or not c.strip() for c in cats):
                raise ValueError("seo.sitemap.exclude_categories must be a list of non-empty strings")
        if "overrides" in sitemap:
            if not isinstance(sitemap["overrides"], Mapping):
                raise ValueError("seo.sitemap.overrides must be an object")
            for k, v in sitemap["overrides"].items():
                if not isinstance(k, str) or not k.strip() or not isinstance(v, Mapping):
                    raise ValueError(f"Invalid seo.sitemap.overrides entry: {k!r}")
                if "include" in v and not isinstance(v["include"], bool):
                    raise ValueError(f"seo.sitemap.overrides[{k!r}].include must be a boolean")
                if "lastmod" in v and v["lastmod"] not in (None, ""):
                    if not parse_iso_date(v["lastmod"]):
                        raise ValueError(f"Invalid seo.sitemap.overrides[{k!r}].lastmod: {v['lastmod']!r}")
    robots = seo.get("robots")
    if robots is not None:
        if not isinstance(robots, Mapping):
            raise ValueError("seo.robots must be an object")
        for bkey in ("block_ai_crawlers", "block_api_share_pages", "block_source_files"):
            if bkey in robots and not isinstance(robots[bkey], bool):
                raise ValueError(f"seo.robots.{bkey} must be a boolean")
        if "pdf_policy" in robots and str(robots["pdf_policy"]).strip().lower() not in VALID_PDF_POLICIES:
            raise ValueError(f"Invalid seo.robots.pdf_policy: {robots['pdf_policy']!r}")
        if "media_policies" in robots:
            mp = robots["media_policies"]
            if not isinstance(mp, Mapping):
                raise ValueError("seo.robots.media_policies must be an object")
            for mtype, mpol in mp.items():
                if mtype not in MEDIA_TYPE_EXTENSIONS:
                    raise ValueError(f"Invalid seo.robots.media_policies type: {mtype!r}")
                if str(mpol).strip().lower() not in VALID_MEDIA_POLICIES:
                    raise ValueError(f"Invalid seo.robots.media_policies[{mtype!r}]: {mpol!r}")
        if "blocked_extensions" in robots:
            exts = robots["blocked_extensions"]
            if not isinstance(exts, list) or any(not normalize_extension(x) for x in exts):
                raise ValueError("seo.robots.blocked_extensions must be a list of valid extensions (e.g. .psd)")
        for lkey in ("blocked_pdf_paths", "blocked_media_paths", "custom_allow", "custom_disallow"):
            if lkey in robots:
                vals = robots[lkey]
                if not isinstance(vals, list) or any(
                    not isinstance(x, str) or any(c in x for c in ("\r", "\n", "\x00"))
                    for x in vals
                ):
                    raise ValueError(f"seo.robots.{lkey} must be a list of single-line strings")


def normalize_seo_config(seo_config: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """Return a clean deep-copied SEO config merged with defaults."""
    raw = seo_config if isinstance(seo_config, Mapping) else {}
    raw_sm = raw.get("sitemap") if isinstance(raw.get("sitemap"), Mapping) else {}
    raw_rb = raw.get("robots") if isinstance(raw.get("robots"), Mapping) else {}

    url_mode = str(raw_sm.get("url_mode") or DEFAULT_SEO_CONFIG["sitemap"]["url_mode"]).strip().lower()
    if url_mode not in VALID_URL_MODES:
        url_mode = DEFAULT_SEO_CONFIG["sitemap"]["url_mode"]

    include_wip = (
        bool(raw_sm["include_wip"])
        if "include_wip" in raw_sm
        else DEFAULT_SEO_CONFIG["sitemap"]["include_wip"]
    )
    include_projects = (
        bool(raw_sm["include_projects"])
        if "include_projects" in raw_sm
        else DEFAULT_SEO_CONFIG["sitemap"]["include_projects"]
    )
    include_articles = (
        bool(raw_sm["include_articles"])
        if "include_articles" in raw_sm
        else DEFAULT_SEO_CONFIG["sitemap"]["include_articles"]
    )

    exclude_categories: list[str] = []
    seen_cats: set[str] = set()
    for c in raw_sm.get("exclude_categories") or ():
        cs = str(c or "").strip()
        if cs and cs.lower() not in seen_cats:
            seen_cats.add(cs.lower())
            exclude_categories.append(cs)

    clean_overrides: dict[str, dict[str, Any]] = {}
    raw_overrides = raw_sm.get("overrides")
    if isinstance(raw_overrides, Mapping):
        for k, v in raw_overrides.items():
            key = str(k or "").strip()
            if not key or not isinstance(v, Mapping):
                continue
            item: dict[str, Any] = {}
            if isinstance(v.get("include"), bool):
                item["include"] = v["include"]
            lm = parse_iso_date(v.get("lastmod"))
            if lm:
                item["lastmod"] = lm
            if item:
                clean_overrides[key] = item

    block_ai = (
        bool(raw_rb["block_ai_crawlers"])
        if "block_ai_crawlers" in raw_rb
        else DEFAULT_SEO_CONFIG["robots"]["block_ai_crawlers"]
    )
    block_api = (
        bool(raw_rb["block_api_share_pages"])
        if "block_api_share_pages" in raw_rb
        else DEFAULT_SEO_CONFIG["robots"]["block_api_share_pages"]
    )
    block_source = (
        bool(raw_rb["block_source_files"])
        if "block_source_files" in raw_rb
        else DEFAULT_SEO_CONFIG["robots"]["block_source_files"]
    )

    raw_mp = raw_rb.get("media_policies") if isinstance(raw_rb.get("media_policies"), Mapping) else {}
    pdf_policy = str(
        raw_mp.get("pdf")
        or raw_rb.get("pdf_policy")
        or DEFAULT_SEO_CONFIG["robots"]["pdf_policy"]
    ).strip().lower()
    if pdf_policy not in VALID_PDF_POLICIES:
        pdf_policy = DEFAULT_SEO_CONFIG["robots"]["pdf_policy"]

    media_policies: dict[str, str] = {}
    for mtype, default_pol in DEFAULT_SEO_CONFIG["robots"]["media_policies"].items():
        if mtype == "pdf":
            media_policies[mtype] = pdf_policy
        else:
            pol = str(raw_mp.get(mtype) or default_pol).strip().lower()
            media_policies[mtype] = pol if pol in VALID_MEDIA_POLICIES else default_pol

    blocked_pdf_paths = _dedupe_robots_paths(raw_rb.get("blocked_pdf_paths"), ensure_trailing_slash=True)
    blocked_media_paths = _dedupe_robots_paths(raw_rb.get("blocked_media_paths"), ensure_trailing_slash=True)

    blocked_extensions: list[str] = []
    seen_exts: set[str] = set()
    for ext_raw in raw_rb.get("blocked_extensions") or ():
        ext = normalize_extension(ext_raw)
        if ext and ext not in seen_exts:
            seen_exts.add(ext)
            blocked_extensions.append(ext)

    custom_allow = _dedupe_robots_paths(raw_rb.get("custom_allow"), ensure_trailing_slash=False)
    custom_disallow = _dedupe_robots_paths(raw_rb.get("custom_disallow"), ensure_trailing_slash=False)

    return {
        "sitemap": {
            "url_mode": url_mode,
            "include_wip": include_wip,
            "include_projects": include_projects,
            "include_articles": include_articles,
            "lock_rules": normalize_lock_rules(raw_sm["lock_rules"]) if "lock_rules" in raw_sm and raw_sm["lock_rules"] is not None else None,
            "exclude_categories": exclude_categories,
            "overrides": clean_overrides,
        },
        "robots": {
            "block_ai_crawlers": block_ai,
            "block_api_share_pages": block_api,
            "block_source_files": block_source,
            "pdf_policy": pdf_policy,
            "blocked_pdf_paths": blocked_pdf_paths,
            "media_policies": media_policies,
            "blocked_media_paths": blocked_media_paths,
            "blocked_extensions": blocked_extensions,
            "custom_allow": custom_allow,
            "custom_disallow": custom_disallow,
        },
    }


def is_truthy_flag(value: Any) -> bool:
    """Treat booleans and non-empty strings (e.g. sensitive template expressions) as active flags."""
    if value is None or value is False or value == 0:
        return False
    if isinstance(value, str):
        return bool(value.strip())
    return bool(value)


def normalize_lock_rules(raw_rules: Any) -> list[dict[str, Any]]:
    """Normalize a list of configurable lock rules."""
    if not isinstance(raw_rules, Sequence) or isinstance(raw_rules, (str, bytes)):
        return []
    out: list[dict[str, Any]] = []
    for item in raw_rules:
        if not isinstance(item, Mapping):
            continue
        rtype = str(item.get("type") or "").strip().lower()
        if rtype not in VALID_LOCK_RULE_TYPES:
            continue
        enabled = bool(item.get("enabled", True))
        label = str(item.get("label") or "").strip()
        if rtype == "meta_noindex":
            out.append({"type": rtype, "label": label or "noindex", "enabled": enabled})
        elif rtype == "path_glob":
            pat = str(item.get("pattern") or "").strip().replace("\\", "/")
            if pat:
                out.append({"type": rtype, "pattern": pat, "label": label or f"路徑 {pat}", "enabled": enabled})
        elif rtype == "meta_match":
            mname = str(item.get("name") or "").strip().lower()
            mval = str(item.get("value") or "").strip()
            if mname:
                out.append({"type": rtype, "name": mname, "value": mval, "label": label or f"meta:{mname}", "enabled": enabled})
        elif rtype == "field_truthy":
            fld = str(item.get("field") or "").strip()
            if fld:
                out.append({"type": rtype, "field": fld, "label": label or fld, "enabled": enabled})
        elif rtype == "field_equals":
            fld = str(item.get("field") or "").strip()
            val = str(item.get("value") or "").strip()
            if fld:
                out.append({"type": rtype, "field": fld, "value": val, "label": label or f"{fld}={val}", "enabled": enabled})
    return out


def resolve_lock_rules(seo_config: Mapping[str, Any] | None = None) -> list[dict[str, Any]]:
    """Return effective lock rules from seo.sitemap.lock_rules, falling back to site defaults when omitted."""
    cfg = normalize_seo_config(seo_config)["sitemap"]
    custom = cfg.get("lock_rules")
    if custom is not None:
        return [dict(r) for r in custom]
    return [dict(r) for r in DEFAULT_LOCK_RULES]


def evaluate_entry_lock_reasons(
    entry: Mapping[str, Any],
    lock_rules: Sequence[Mapping[str, Any]] | None = None,
) -> list[str]:
    """Evaluate configurable lock rules against a project or article entry."""
    import fnmatch
    rules = DEFAULT_LOCK_RULES if lock_rules is None else lock_rules
    reasons: list[str] = []
    entry_id = str(entry.get("id") or "")
    for rule in rules:
        if not rule.get("enabled", True):
            continue
        rtype = str(rule.get("type") or "")
        label = str(rule.get("label") or rtype)
        matched = False
        if rtype == "field_truthy":
            fld = str(rule.get("field") or "")
            matched = bool(fld and is_truthy_flag(entry.get(fld)))
        elif rtype == "field_equals":
            fld = str(rule.get("field") or "")
            val = str(rule.get("value") or "").strip().lower()
            matched = bool(fld and str(entry.get(fld) or "").strip().lower() == val)
        elif rtype == "path_glob" and entry_id:
            pat = str(rule.get("pattern") or "").strip()
            matched = bool(pat and (fnmatch.fnmatch(entry_id, pat) or fnmatch.fnmatch("/" + entry_id, pat)))
        if matched and label not in reasons:
            reasons.append(label)
    return reasons


def _is_entry_excluded(
    entry: Mapping[str, Any],
    *,
    include_wip: bool,
    lock_rules: Sequence[Mapping[str, Any]] | None = None,
) -> bool:
    if evaluate_entry_lock_reasons(entry, lock_rules):
        return True
    if not include_wip and is_truthy_flag(entry.get("is_wip")):
        return True
    return False


def is_public_indexable(
    project: Mapping[str, Any],
    article: Mapping[str, Any] | None = None,
    *,
    include_wip: bool = True,
    seo_config: Mapping[str, Any] | None = None,
) -> bool:
    """Return True only when a project (and optional article) is safe for public SEO/feed output."""
    if not isinstance(project, Mapping):
        return False
    rules = resolve_lock_rules(seo_config) if seo_config is not None else None
    if _is_entry_excluded(project, include_wip=include_wip, lock_rules=rules):
        return False
    if article is not None:
        if not isinstance(article, Mapping):
            return False
        if _is_entry_excluded(article, include_wip=include_wip, lock_rules=rules):
            return False
    return True


def _is_public_log_record(rec: Any) -> bool:
    """Return True when a changelogs.json record is public (non-hidden, < 4 version segments)."""
    if not isinstance(rec, Mapping):
        return False
    if is_truthy_flag(rec.get("hidden")) or is_truthy_flag(rec.get("is_hidden")):
        return False
    version = str(rec.get("version") or rec.get("id") or "").strip()
    return version.count(".") < 3


def parse_iso_date(raw: Any) -> str | None:
    """Return canonical YYYY-MM-DD when raw is a strict valid calendar date, else None."""
    if not isinstance(raw, str):
        return None
    text = raw.strip()
    if not _ISO_DATE_RE.fullmatch(text):
        return None
    try:
        _date.fromisoformat(text)
    except ValueError:
        return None
    return text


def project_share_relpath(project_id: str) -> str:
    return f"api/{project_id}/index.html"


def article_share_relpath(project_id: str, article_id: str) -> str:
    return f"api/{project_id}/{article_id}/index.html"


def project_share_url(site_url: str, project_id: str) -> str:
    origin = _normalize_origin(site_url)
    return f"{origin}/api/{quote(str(project_id), safe='')}/index.html"


def article_share_url(site_url: str, project_id: str, article_id: str) -> str:
    origin = _normalize_origin(site_url)
    return f"{origin}/api/{quote(str(project_id), safe='')}/{quote(str(article_id), safe='')}/index.html"


def project_spa_url(site_url: str, project_id: str) -> str:
    origin = _normalize_origin(site_url)
    return f"{origin}/?p={quote(str(project_id), safe='')}"


def article_spa_url(site_url: str, project_id: str, article_id: str) -> str:
    origin = _normalize_origin(site_url)
    return f"{origin}/?p={quote(str(project_id), safe='')}&a={quote(str(article_id), safe='')}"


def sitemap_entry_url(site_url: str, project_id: str, article_id: str | None = None, *, url_mode: str = "spa") -> str:
    mode = str(url_mode or "spa").strip().lower()
    if mode == "api":
        return article_share_url(site_url, project_id, article_id) if article_id else project_share_url(site_url, project_id)
    return article_spa_url(site_url, project_id, article_id) if article_id else project_spa_url(site_url, project_id)


def changelog_url(site_url: str, version: str) -> str:
    origin = _normalize_origin(site_url)
    return f"{origin}/?sys=changelog&v={quote(str(version), safe='')}"


def evaluate_sitemap_entry(
    project: Mapping[str, Any],
    article: Mapping[str, Any] | None = None,
    *,
    site_url: str = "",
    seo_config: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Evaluate sitemap inclusion, lock status, reasons, and resolved lastmod for a project or article."""
    cfg = normalize_seo_config(seo_config)["sitemap"]
    proj_id = str(project.get("id") or "") if isinstance(project, Mapping) else ""
    art_id = str(article.get("id") or "") if isinstance(article, Mapping) else ""
    key = f"{proj_id}/{art_id}" if article is not None else proj_id

    lock_rules = resolve_lock_rules(seo_config)
    hard_reasons: list[str] = []
    if isinstance(project, Mapping):
        for r in evaluate_entry_lock_reasons(project, lock_rules):
            if r not in hard_reasons:
                hard_reasons.append(r)
    if article is not None and isinstance(article, Mapping):
        for r in evaluate_entry_lock_reasons(article, lock_rules):
            if r not in hard_reasons:
                hard_reasons.append(r)

    override = cfg["overrides"].get(key)
    entry_obj = article if article is not None else project
    base_date = parse_iso_date(entry_obj.get("date")) if isinstance(entry_obj, Mapping) else None
    lastmod = (override.get("lastmod") if override and override.get("lastmod") else base_date)
    loc = sitemap_entry_url(site_url, proj_id, art_id if article is not None else None, url_mode=cfg["url_mode"]) if (site_url and proj_id and (article is None or art_id)) else ""

    if hard_reasons or not proj_id or (article is not None and not art_id):
        return {
            "key": key,
            "loc": loc,
            "included": False,
            "locked_excluded": True,
            "reasons": hard_reasons or ["invalid_id"],
            "override": override,
            "lastmod": lastmod,
            "default_lastmod": base_date,
        }

    is_wip = bool(
        is_truthy_flag(project.get("is_wip"))
        or (article is not None and is_truthy_flag(article.get("is_wip")))
    )
    reasons: list[str] = []
    default_included = True
    excluded_cats = {c.lower() for c in cfg.get("exclude_categories") or ()}
    proj_cat = str(project.get("category") or "").strip().lower() if isinstance(project, Mapping) else ""
    if proj_cat and proj_cat in excluded_cats:
        default_included = False
        reasons.append("category_excluded")
    if article is None and not cfg["include_projects"]:
        default_included = False
        reasons.append("projects_disabled")
    if article is not None and not cfg["include_articles"]:
        default_included = False
        reasons.append("articles_disabled")
    if is_wip and not cfg["include_wip"]:
        default_included = False
        reasons.append("wip")

    included = default_included
    if override and "include" in override:
        included = bool(override["include"])
        if included and not default_included:
            reasons.append("manual_include")
        elif not included:
            reasons.append("manual_exclude")

    return {
        "key": key,
        "loc": loc,
        "included": included,
        "locked_excluded": False,
        "reasons": reasons,
        "override": override,
        "lastmod": lastmod,
        "default_lastmod": base_date,
        "default_included": default_included,
        "is_wip": is_wip,
    }


def collect_excluded_paths(
    projects_doc: Mapping[str, Any] | None,
    *,
    include_wip: bool = True,
) -> set[str]:
    """Collect unquoted relative share-page paths that must NEVER appear in sitemap/feed."""
    excluded: set[str] = set()
    if not isinstance(projects_doc, Mapping):
        return excluded
    for project in projects_doc.get("projects") or ():
        if not isinstance(project, Mapping):
            continue
        proj_id = str(project.get("id") or "")
        if not proj_id:
            continue
        proj_ok = is_public_indexable(project, include_wip=include_wip)
        if not proj_ok:
            excluded.add(project_share_relpath(proj_id))
        for article in project.get("articles") or ():
            if not isinstance(article, Mapping):
                continue
            art_id = str(article.get("id") or "")
            if not art_id:
                continue
            if not proj_ok or not is_public_indexable(project, article, include_wip=include_wip):
                excluded.add(article_share_relpath(proj_id, art_id))
    return excluded


def collect_excluded_spa_targets(
    projects_doc: Mapping[str, Any] | None,
    *,
    include_wip: bool = True,
) -> set[tuple[str, str | None]]:
    """Collect (project_id, article_id|None) tuples that must NEVER appear in public SEO output."""
    excluded: set[tuple[str, str | None]] = set()
    if not isinstance(projects_doc, Mapping):
        return excluded
    for project in projects_doc.get("projects") or ():
        if not isinstance(project, Mapping):
            continue
        proj_id = str(project.get("id") or "")
        if not proj_id:
            continue
        proj_ok = is_public_indexable(project, include_wip=include_wip)
        if not proj_ok:
            excluded.add((proj_id, None))
        for article in project.get("articles") or ():
            if not isinstance(article, Mapping):
                continue
            art_id = str(article.get("id") or "")
            if not art_id:
                continue
            if not proj_ok or not is_public_indexable(project, article, include_wip=include_wip):
                excluded.add((proj_id, art_id))
    return excluded


AI_CRAWLER_USER_AGENTS: tuple[str, ...] = (
    "GPTBot",
    "OAI-SearchBot",
    "ChatGPT-User",
    "ClaudeBot",
    "Claude-Web",
    "anthropic-ai",
    "Google-Extended",
    "GoogleOther",
    "CCBot",
    "Bytespider",
    "Meta-ExternalAgent",
    "Meta-ExternalFetcher",
    "FacebookBot",
    "Applebot-Extended",
    "Amazonbot",
    "PerplexityBot",
    "Diffbot",
    "Omgilibot",
    "cohere-ai",
    "ImagesiftBot",
)


def compute_robots_allow_rules(seo_config: Mapping[str, Any] | None = None) -> list[str]:
    """Return ordered, deduplicated custom Allow rules under User-agent: * from seo_config."""
    rb = normalize_seo_config(seo_config)["robots"]
    return list(rb["custom_allow"])


def compute_robots_disallow_rules(seo_config: Mapping[str, Any] | None = None) -> list[str]:
    """Return ordered, deduplicated Disallow rules under User-agent: * from seo_config."""
    rb = normalize_seo_config(seo_config)["robots"]
    rules: list[str] = []
    seen: set[str] = set()

    def _add(rule: str) -> None:
        if rule and rule not in seen:
            seen.add(rule)
            rules.append(rule)

    def _add_ext_rule(prefix: str, ext: str) -> None:
        _add(f"{prefix}*{ext}$")
        _add(f"{prefix}*{ext}?")

    if rb["block_api_share_pages"]:
        _add("/api/")
    if rb["block_source_files"]:
        _add_ext_rule("/", ".md")
        for rule in ("/tools/", "/src/", "/locales/", "/logs/"):
            _add(rule)

    media_policies = rb["media_policies"]
    media_folders = rb["blocked_media_paths"]
    pdf_folders = list(dict.fromkeys([*rb["blocked_pdf_paths"], *media_folders]))

    for mtype, exts in MEDIA_TYPE_EXTENSIONS.items():
        pol = media_policies.get(mtype, "allow")
        if pol == "block_all":
            for ext in exts:
                _add_ext_rule("/", ext)
        elif pol == "block_paths":
            folders = pdf_folders if mtype == "pdf" else media_folders
            for folder in folders:
                norm = normalize_robots_path(folder, ensure_trailing_slash=True)
                if norm:
                    for ext in exts:
                        _add_ext_rule(norm, ext)

    for ext in rb["blocked_extensions"]:
        _add_ext_rule("/", ext)

    for custom in rb["custom_disallow"]:
        _add(custom)

    return rules


def _robots_rule_matches(norm_path: str, rule: str) -> bool:
    if not rule:
        return False
    end_anchor = rule.endswith("$")
    pattern_body = rule[:-1] if end_anchor else rule
    regex_str = "^" + re.escape(pattern_body).replace(r"\*", ".*") + ("$" if end_anchor else "")
    case_insensitive = bool(re.search(r"\.[a-z0-9]{1,12}\??$", pattern_body, re.IGNORECASE))
    return bool(re.match(regex_str, norm_path, flags=re.IGNORECASE if case_insensitive else 0))


def matches_robots_disallow(rel_path: str, disallow_rules: Sequence[str]) -> str | None:
    """Return the first matching Disallow rule for a repo-relative path (e.g. 'projects/a/b.pdf'), else None."""
    norm = "/" + str(rel_path or "").strip().lstrip("/").replace("\\", "/")
    for rule in disallow_rules:
        if _robots_rule_matches(norm, rule):
            return rule
    return None


def evaluate_robots_path(
    rel_path: str,
    disallow_rules: Sequence[str],
    allow_rules: Sequence[str] = (),
) -> dict[str, Any]:
    """Evaluate a path against robots.txt Allow/Disallow rules using Google's longest-match precedence."""
    norm = "/" + str(rel_path or "").strip().lstrip("/").replace("\\", "/")
    best_allow = ""
    for rule in ("/", *allow_rules):
        if _robots_rule_matches(norm, rule) and len(rule) > len(best_allow):
            best_allow = rule
    best_disallow = ""
    for rule in disallow_rules:
        if _robots_rule_matches(norm, rule) and len(rule) > len(best_disallow):
            best_disallow = rule

    if best_disallow and len(best_disallow) > len(best_allow):
        return {
            "path": norm,
            "allowed": False,
            "matched_rule": best_disallow,
            "matched_type": "disallow",
        }
    if best_allow and best_allow != "/":
        return {
            "path": norm,
            "allowed": True,
            "matched_rule": best_allow,
            "matched_type": "allow",
        }
    return {
        "path": norm,
        "allowed": True,
        "matched_rule": None,
        "matched_type": "default",
    }


def render_robots_txt(
    site_url: str,
    *,
    block_ai_crawlers: bool | None = None,
    seo_config: Mapping[str, Any] | None = None,
) -> str:
    """Render robots.txt allowing standard search engines while applying configured AI/media/custom rules."""
    origin = _normalize_origin(site_url)
    cfg = normalize_seo_config(seo_config)
    use_block_ai = cfg["robots"]["block_ai_crawlers"] if block_ai_crawlers is None else bool(block_ai_crawlers)
    allow_rules = compute_robots_allow_rules(cfg)
    disallow_rules = compute_robots_disallow_rules(cfg)

    lines: list[str] = []
    if use_block_ai:
        lines.append("# Block major AI training and scraping crawlers")
        for agent in AI_CRAWLER_USER_AGENTS:
            lines.append(f"User-agent: {agent}")
        lines.append("Disallow: /")
        lines.append("")
    lines.extend([
        "# Allow standard search engines",
        "User-agent: *",
        "Allow: /",
    ])
    for rule in allow_rules:
        if rule != "/":
            lines.append(f"Allow: {rule}")
    for rule in disallow_rules:
        lines.append(f"Disallow: {rule}")
    lines.extend([
        "",
        f"Sitemap: {origin}/sitemap.xml",
    ])
    return "\n".join(lines) + "\n"


def render_sitemap_xml(
    projects_doc: Mapping[str, Any] | None,
    site_url: str,
    *,
    logs_doc: Mapping[str, Any] | None = None,
    seo_config: Mapping[str, Any] | None = None,
) -> tuple[str, int]:
    """Render deterministic UTF-8 LF sitemap.xml; returns (xml_text, url_count)."""
    origin = _normalize_origin(site_url)
    cfg = normalize_seo_config(seo_config)
    url_entries: list[tuple[str, str | None]] = []
    seen_locs: set[str] = set()
    latest_dates: list[str] = []

    if isinstance(projects_doc, Mapping):
        for project in projects_doc.get("projects") or ():
            if not isinstance(project, Mapping):
                continue
            proj_id = str(project.get("id") or "")
            if not proj_id:
                continue
            proj_eval = evaluate_sitemap_entry(project, None, site_url=origin, seo_config=cfg)
            if proj_eval["included"] and proj_eval["loc"]:
                if proj_eval["lastmod"]:
                    latest_dates.append(proj_eval["lastmod"])
                if proj_eval["loc"] not in seen_locs:
                    seen_locs.add(proj_eval["loc"])
                    url_entries.append((proj_eval["loc"], proj_eval["lastmod"]))

            # Even if include_projects is False (or project page manually excluded),
            # non-locked public articles can still be indexed individually.
            if proj_eval["locked_excluded"]:
                continue

            for article in project.get("articles") or ():
                if not isinstance(article, Mapping):
                    continue
                art_id = str(article.get("id") or "")
                if not art_id:
                    continue
                art_eval = evaluate_sitemap_entry(project, article, site_url=origin, seo_config=cfg)
                if not art_eval["included"] or not art_eval["loc"]:
                    continue
                if art_eval["lastmod"]:
                    latest_dates.append(art_eval["lastmod"])
                if art_eval["loc"] not in seen_locs:
                    seen_locs.add(art_eval["loc"])
                    url_entries.append((art_eval["loc"], art_eval["lastmod"]))

    if isinstance(logs_doc, Mapping):
        for rec in logs_doc.get("logs") or ():
            if not _is_public_log_record(rec):
                continue
            log_date = parse_iso_date(rec.get("date"))
            if log_date:
                latest_dates.append(log_date)

    home_lastmod = max(latest_dates) if latest_dates else None
    all_entries = [(f"{origin}/", home_lastmod), *url_entries]

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<urlset xmlns="{SITEMAP_NS}">',
    ]
    for loc, lastmod in all_entries:
        lines.append("  <url>")
        lines.append(f"    <loc>{_xml_text(loc)}</loc>")
        if lastmod:
            lines.append(f"    <lastmod>{lastmod}</lastmod>")
        lines.append("  </url>")
    lines.append("</urlset>")
    return "\n".join(lines) + "\n", len(all_entries)


def _dedupe_categories(values: Sequence[Any]) -> list[str]:
    result: list[str] = []
    seen: set[str] = set()
    for raw in values:
        text = str(raw or "").strip()
        if not text:
            continue
        key = text.lower()
        if key in seen:
            continue
        seen.add(key)
        result.append(text)
    return result


def _iter_public_content_items(
    projects_doc: Mapping[str, Any] | None,
    *,
    include_standalone_projects: bool = False,
):
    """Yield normalized public dated articles (and optionally standalone projects without articles)."""
    if not isinstance(projects_doc, Mapping):
        return
    cat_labels: dict[str, str] = {}
    if include_standalone_projects:
        for cat in projects_doc.get("categories") or ():
            if isinstance(cat, Mapping) and cat.get("id"):
                cat_labels[str(cat["id"])] = str(cat.get("title") or cat["id"]).strip()

    for project in projects_doc.get("projects") or ():
        if not isinstance(project, Mapping):
            continue
        proj_id = str(project.get("id") or "").strip()
        if not proj_id or not is_public_indexable(project, include_wip=False):
            continue
        proj_title = str(project.get("title") or proj_id).strip()
        articles = project.get("articles") or ()
        if articles:
            for article in articles:
                if not isinstance(article, Mapping):
                    continue
                art_id = str(article.get("id") or "").strip()
                if not art_id or not is_public_indexable(project, article, include_wip=False):
                    continue
                art_date = parse_iso_date(article.get("date"))
                if not art_date:
                    continue
                yield {
                    "kind": "article",
                    "proj_id": proj_id,
                    "art_id": art_id,
                    "proj_title": proj_title,
                    "title": str(article.get("title") or art_id).strip(),
                    "subtitle": proj_title,
                    "desc": str(article.get("description") or "").strip(),
                    "date": art_date,
                    "tags": article.get("tags") if isinstance(article.get("tags"), list) else [],
                }
        elif include_standalone_projects:
            proj_date = parse_iso_date(project.get("date"))
            if not proj_date:
                continue
            cat_id = str(project.get("category") or "").strip()
            yield {
                "kind": "project",
                "proj_id": proj_id,
                "art_id": None,
                "proj_title": proj_title,
                "title": proj_title,
                "subtitle": cat_labels.get(cat_id) or "專案更新",
                "desc": str(project.get("description") or "").strip(),
                "date": proj_date,
                "tags": project.get("tags") if isinstance(project.get("tags"), list) else [],
            }


def _iter_public_log_items(logs_doc: Mapping[str, Any] | None):
    """Yield normalized public dated changelog records."""
    if not isinstance(logs_doc, Mapping):
        return
    for rec in logs_doc.get("logs") or ():
        if not _is_public_log_record(rec):
            continue
        version = str(rec.get("version") or rec.get("id") or "").strip()
        log_date = parse_iso_date(rec.get("date"))
        if not version or not log_date:
            continue
        yield {
            "version": version,
            "date": log_date,
            "status": str(rec.get("status") or "").strip(),
            "desc": str(rec.get("description") or "").strip(),
        }


def render_atom_feed_xml(
    projects_doc: Mapping[str, Any] | None,
    logs_doc: Mapping[str, Any] | None,
    site_url: str,
    *,
    max_entries: int = DEFAULT_MAX_FEED_ENTRIES,
    reserved_articles: int = DEFAULT_RESERVED_ARTICLES,
    site_title: str = DEFAULT_SITE_TITLE,
    site_subtitle: str = DEFAULT_SITE_SUBTITLE,
    author_name: str = DEFAULT_AUTHOR_NAME,
    tz_offset: str = DEFAULT_FEED_TIMEZONE,
) -> tuple[str, int]:
    """Render deterministic Atom 1.0 feed.xml with reserved article slots; returns (xml_text, entry_count)."""
    origin = _normalize_origin(site_url)
    limit = max(0, int(max_entries))
    raw_articles: list[dict[str, Any]] = []
    raw_logs: list[dict[str, Any]] = []

    for item in _iter_public_content_items(projects_doc, include_standalone_projects=False):
        proj_id = item["proj_id"]
        art_id = item["art_id"]
        art_title = item["title"]
        proj_title = item["proj_title"]
        display_title = (
            f"{art_title} — {proj_title}"
            if proj_title and proj_title != art_title
            else art_title
        )
        href = article_share_url(origin, proj_id, art_id)
        raw_articles.append({
            "kind": "article",
            "date": item["date"],
            "sort_id": f"{proj_id}/{art_id}",
            "title": display_title,
            "id": href,
            "link": href,
            "updated": f"{item['date']}T00:00:00{tz_offset}",
            "summary": item["desc"],
            "categories": _dedupe_categories(item["tags"]),
        })

    for rec in _iter_public_log_items(logs_doc):
        version = rec["version"]
        status = rec["status"]
        display_title = f"[{status}] {version}" if status else version
        href = changelog_url(origin, version)
        cats = ["changelog"]
        if status:
            cats.append(status.lower())
        raw_logs.append({
            "kind": "changelog",
            "date": rec["date"],
            "sort_id": version,
            "title": display_title,
            "id": href,
            "link": href,
            "updated": f"{rec['date']}T00:00:00{tz_offset}",
            "summary": rec["desc"],
            "categories": _dedupe_categories(cats),
        })

    sort_key = lambda item: (item["date"], 1 if item["kind"] == "changelog" else 0, item["sort_id"])
    raw_articles.sort(key=sort_key, reverse=True)
    raw_logs.sort(key=sort_key, reverse=True)
    quota = max(0, min(int(reserved_articles), limit, len(raw_articles)))
    guaranteed = raw_articles[:quota]
    remainder = sorted(raw_articles[quota:] + raw_logs, key=sort_key, reverse=True)
    entries = sorted(guaranteed + remainder[: max(0, limit - len(guaranteed))], key=sort_key, reverse=True)
    feed_updated = entries[0]["updated"] if entries else FALLBACK_ATOM_UPDATED

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<feed xmlns="{ATOM_NS}" xml:lang="zh-TW">',
        f"  <title>{_xml_text(site_title)}</title>",
        f"  <subtitle>{_xml_text(site_subtitle)}</subtitle>",
        f'  <link href="{_xml_attr(origin + "/feed.xml")}" rel="self" type="application/atom+xml"/>',
        f'  <link href="{_xml_attr(origin + "/")}" rel="alternate" type="text/html"/>',
        f"  <id>{_xml_text(origin + '/feed.xml')}</id>",
        f"  <updated>{feed_updated}</updated>",
        "  <author>",
        f"    <name>{_xml_text(author_name)}</name>",
        "  </author>",
    ]
    for item in entries:
        lines.append("  <entry>")
        lines.append(f"    <title>{_xml_text(item['title'])}</title>")
        lines.append(f'    <link href="{_xml_attr(item["link"])}" rel="alternate" type="text/html"/>')
        lines.append(f"    <id>{_xml_text(item['id'])}</id>")
        lines.append(f"    <updated>{item['updated']}</updated>")
        if item["summary"]:
            lines.append(f'    <summary type="text">{_xml_text(item["summary"])}</summary>')
        for cat in item["categories"]:
            lines.append(f'    <category term="{_xml_attr(cat)}"/>')
        lines.append("  </entry>")
    lines.append("</feed>")
    return "\n".join(lines) + "\n", len(entries)


def render_notifications_json(
    projects_doc: Mapping[str, Any] | None,
    logs_doc: Mapping[str, Any] | None = None,
    *,
    expire_days: int = DEFAULT_NOTIF_EXPIRE_DAYS,
    max_items: int = DEFAULT_NOTIF_MAX_ITEMS,
    generated_at: str | None = None,
) -> tuple[str, int]:
    """Render deterministic notifications.json for public content updates (articles & standalone projects); returns (json_text, item_count)."""
    del logs_doc  # System version updates are handled by version.json boot/background checks.
    limit = max(0, int(max_items))
    safe_expire = max(1, int(expire_days or DEFAULT_NOTIF_EXPIRE_DAYS))
    raw_content: list[dict[str, Any]] = []

    for item in _iter_public_content_items(projects_doc, include_standalone_projects=True):
        proj_id = item["proj_id"]
        art_id = item["art_id"]
        is_art = item["kind"] == "article"
        raw_content.append({
            "id": f"art:{proj_id}/{art_id}" if is_art else f"proj:{proj_id}",
            "kind": item["kind"],
            "title": item["title"],
            "subtitle": item["subtitle"],
            "desc": item["desc"],
            "date": item["date"],
            "url": (
                f"?p={quote(proj_id, safe='')}&a={quote(art_id, safe='')}"
                if is_art
                else f"?p={quote(proj_id, safe='')}"
            ),
        })

    raw_content.sort(key=lambda item: (item["date"], item["id"]), reverse=True)
    items = raw_content[:limit]

    resolved_generated_at = (
        parse_iso_date(generated_at)
        or (items[0]["date"] if items else "")
    )
    payload = {
        "generated_at": resolved_generated_at,
        "expire_days": safe_expire,
        "items": items,
    }
    return json.dumps(payload, ensure_ascii=False, indent=2) + "\n", len(items)


def generate_seo_files(
    root: Path | str,
    projects_doc: Mapping[str, Any] | None,
    logs_doc: Mapping[str, Any] | None,
    site_url: str,
    *,
    seo_config: Mapping[str, Any] | None = None,
    write_fn: Callable[[str, str], bool] | None = None,
    max_feed_entries: int = DEFAULT_MAX_FEED_ENTRIES,
    expire_days: int = DEFAULT_NOTIF_EXPIRE_DAYS,
) -> dict[str, Any]:
    """Write robots.txt, sitemap.xml, feed.xml, and notifications.json (UTF-8, LF) under root."""
    root_path = Path(root)

    def _write(filename: str, text: str) -> bool:
        target = root_path / filename
        normalized = text.replace("\r\n", "\n").replace("\r", "\n")
        if write_fn is not None:
            return bool(write_fn(str(target), normalized))
        return atomic_write_bytes(target, normalized.encode("utf-8"))

    robots_text = render_robots_txt(site_url, seo_config=seo_config)
    sitemap_xml, url_count = render_sitemap_xml(
        projects_doc,
        site_url,
        logs_doc=logs_doc,
        seo_config=seo_config,
    )
    feed_xml, entry_count = render_atom_feed_xml(
        projects_doc,
        logs_doc,
        site_url,
        max_entries=max_feed_entries,
    )
    notif_json, notif_count = render_notifications_json(
        projects_doc,
        logs_doc,
        expire_days=expire_days,
    )

    robots_changed = _write("robots.txt", robots_text)
    sitemap_changed = _write("sitemap.xml", sitemap_xml)
    feed_changed = _write("feed.xml", feed_xml)
    notif_changed = _write("notifications.json", notif_json)

    return {
        "robots": {"changed": robots_changed},
        "sitemap": {"changed": sitemap_changed, "count": url_count},
        "feed": {"changed": feed_changed, "count": entry_count},
        "notifications": {"changed": notif_changed, "count": notif_count},
    }