"""Build-time generators and shared visibility rules for SEO & Atom feed files.

Python 3.9+, stdlib only. Used by generate_projects.py and release_validation.py.
"""
from __future__ import annotations

from datetime import date as _date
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
DEFAULT_SITE_TITLE = "風川梓 | Azustock"
DEFAULT_SITE_SUBTITLE = "程式、金融、像素、音符、字詞。"
DEFAULT_AUTHOR_NAME = "風川梓"
FALLBACK_ATOM_UPDATED = "1970-01-01T00:00:00Z"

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


def is_truthy_flag(value: Any) -> bool:
    """Treat booleans and non-empty strings (e.g. sensitive template expressions) as active flags."""
    if value is None or value is False or value == 0:
        return False
    if isinstance(value, str):
        return bool(value.strip())
    return bool(value)


def _is_entry_excluded(entry: Mapping[str, Any], *, include_wip: bool) -> bool:
    if is_truthy_flag(entry.get("is_hidden")):
        return True
    if str(entry.get("lock_mode") or "").strip().lower() == "hidden":
        return True
    if is_truthy_flag(entry.get("required_key")):
        return True
    if is_truthy_flag(entry.get("is_sensitive")):
        return True
    if not include_wip and is_truthy_flag(entry.get("is_wip")):
        return True
    return False


def is_public_indexable(
    project: Mapping[str, Any],
    article: Mapping[str, Any] | None = None,
    *,
    include_wip: bool = True,
) -> bool:
    """Return True only when a project (and optional article) is safe for public SEO/feed output."""
    if not isinstance(project, Mapping):
        return False
    if _is_entry_excluded(project, include_wip=include_wip):
        return False
    if article is not None:
        if not isinstance(article, Mapping):
            return False
        if _is_entry_excluded(article, include_wip=include_wip):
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


def changelog_url(site_url: str, version: str) -> str:
    origin = _normalize_origin(site_url)
    return f"{origin}/?sys=changelog&v={quote(str(version), safe='')}"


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


def render_robots_txt(site_url: str, *, block_ai_crawlers: bool = True) -> str:
    """Render robots.txt allowing standard search engines while blocking major AI crawlers."""
    origin = _normalize_origin(site_url)
    lines: list[str] = []
    if block_ai_crawlers:
        lines.append("# Block major AI training and scraping crawlers")
        for agent in AI_CRAWLER_USER_AGENTS:
            lines.append(f"User-agent: {agent}")
        lines.append("Disallow: /")
        lines.append("")
    lines.extend([
        "# Allow standard search engines",
        "User-agent: *",
        "Allow: /",
        "",
        f"Sitemap: {origin}/sitemap.xml",
    ])
    return "\n".join(lines) + "\n"


def render_sitemap_xml(
    projects_doc: Mapping[str, Any] | None,
    site_url: str,
    *,
    logs_doc: Mapping[str, Any] | None = None,
) -> tuple[str, int]:
    """Render deterministic UTF-8 LF sitemap.xml; returns (xml_text, url_count)."""
    origin = _normalize_origin(site_url)
    url_entries: list[tuple[str, str | None]] = []
    seen_locs: set[str] = set()
    latest_dates: list[str] = []

    if isinstance(projects_doc, Mapping):
        for project in projects_doc.get("projects") or ():
            if not isinstance(project, Mapping):
                continue
            proj_id = str(project.get("id") or "")
            if not proj_id or not is_public_indexable(project, include_wip=True):
                continue
            proj_loc = project_share_url(origin, proj_id)
            proj_date = parse_iso_date(project.get("date"))
            if proj_date:
                latest_dates.append(proj_date)
            if proj_loc not in seen_locs:
                seen_locs.add(proj_loc)
                url_entries.append((proj_loc, proj_date))

            for article in project.get("articles") or ():
                if not isinstance(article, Mapping):
                    continue
                art_id = str(article.get("id") or "")
                if not art_id or not is_public_indexable(project, article, include_wip=True):
                    continue
                art_loc = article_share_url(origin, proj_id, art_id)
                art_date = parse_iso_date(article.get("date"))
                if art_date:
                    latest_dates.append(art_date)
                if art_loc not in seen_locs:
                    seen_locs.add(art_loc)
                    url_entries.append((art_loc, art_date))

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

    if isinstance(projects_doc, Mapping):
        for project in projects_doc.get("projects") or ():
            if not isinstance(project, Mapping):
                continue
            proj_id = str(project.get("id") or "")
            if not proj_id or not is_public_indexable(project, include_wip=False):
                continue
            proj_title = str(project.get("title") or proj_id).strip()
            for article in project.get("articles") or ():
                if not isinstance(article, Mapping):
                    continue
                art_id = str(article.get("id") or "")
                if not art_id or not is_public_indexable(project, article, include_wip=False):
                    continue
                art_date = parse_iso_date(article.get("date"))
                if not art_date:
                    continue
                art_title = str(article.get("title") or art_id).strip()
                display_title = (
                    f"{art_title} — {proj_title}"
                    if proj_title and proj_title != art_title
                    else art_title
                )
                href = article_share_url(origin, proj_id, art_id)
                tags = article.get("tags") if isinstance(article.get("tags"), list) else []
                raw_articles.append({
                    "kind": "article",
                    "date": art_date,
                    "sort_id": f"{proj_id}/{art_id}",
                    "title": display_title,
                    "id": href,
                    "link": href,
                    "updated": f"{art_date}T00:00:00{tz_offset}",
                    "summary": str(article.get("description") or "").strip(),
                    "categories": _dedupe_categories(tags),
                })

    if isinstance(logs_doc, Mapping):
        for rec in logs_doc.get("logs") or ():
            if not _is_public_log_record(rec):
                continue
            version = str(rec.get("version") or rec.get("id") or "").strip()
            log_date = parse_iso_date(rec.get("date"))
            if not version or not log_date:
                continue
            status = str(rec.get("status") or "").strip()
            display_title = f"[{status}] {version}" if status else version
            href = changelog_url(origin, version)
            cats = ["changelog"]
            if status:
                cats.append(status.lower())
            raw_logs.append({
                "kind": "changelog",
                "date": log_date,
                "sort_id": version,
                "title": display_title,
                "id": href,
                "link": href,
                "updated": f"{log_date}T00:00:00{tz_offset}",
                "summary": str(rec.get("description") or "").strip(),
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


def generate_seo_files(
    root: Path | str,
    projects_doc: Mapping[str, Any] | None,
    logs_doc: Mapping[str, Any] | None,
    site_url: str,
    *,
    write_fn: Callable[[str, str], bool] | None = None,
    max_feed_entries: int = DEFAULT_MAX_FEED_ENTRIES,
) -> dict[str, Any]:
    """Write robots.txt, sitemap.xml, and feed.xml (UTF-8, LF) under root."""
    root_path = Path(root)

    def _write(filename: str, text: str) -> bool:
        target = root_path / filename
        normalized = text.replace("\r\n", "\n").replace("\r", "\n")
        if write_fn is not None:
            return bool(write_fn(str(target), normalized))
        return atomic_write_bytes(target, normalized.encode("utf-8"))

    robots_text = render_robots_txt(site_url)
    sitemap_xml, url_count = render_sitemap_xml(projects_doc, site_url, logs_doc=logs_doc)
    feed_xml, entry_count = render_atom_feed_xml(
        projects_doc,
        logs_doc,
        site_url,
        max_entries=max_feed_entries,
    )

    robots_changed = _write("robots.txt", robots_text)
    sitemap_changed = _write("sitemap.xml", sitemap_xml)
    feed_changed = _write("feed.xml", feed_xml)

    return {
        "robots": {"changed": robots_changed},
        "sitemap": {"changed": sitemap_changed, "count": url_count},
        "feed": {"changed": feed_changed, "count": entry_count},
    }
