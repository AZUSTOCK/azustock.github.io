"""Shared release metadata and staged-site validation (Python 3.10+, stdlib)."""
import hashlib
import json
import os
import re
from html import unescape
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import parse_qs, quote, unquote, urljoin, urlsplit
import xml.etree.ElementTree as ET

import sys
from pathlib import Path as _BootstrapPath
_REPO_ROOT = str(_BootstrapPath(__file__).resolve().parents[2])
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from tools.config.site_config import SITE_URL as SITE_ORIGIN, RESOURCE_PATHS, legacy_resource_locations
from tools.common.json_utils import read_strict_json
from tools.common.markdown_code import strip_markdown_code
from tools.build.seo_feeds import (
    ATOM_NS,
    SITEMAP_NS,
    collect_excluded_paths,
    collect_excluded_spa_targets,
    is_public_indexable,
    parse_iso_date,
)

SITE_URL = SITE_ORIGIN + "/"
HASH_HEX_LENGTH = 16
CORE_FILES = (
    "index.html", "404.html", "robots.txt", "sitemap.xml", "feed.xml", "notifications.json",
    "main.min.js", "style.min.css", "all_projects.json",
    "version.json", "data_version.json", "changelogs.json", "assets/site.webmanifest",
)
OPTIONAL_FILES = tuple(RESOURCE_PATHS.values())
DATA_VERSION_FILES = {
    "projects": "all_projects.json",
    **RESOURCE_PATHS,
    "changelogs": "changelogs.json",
    "notifications": "notifications.json",
    "main.min.js": "main.min.js",
    "style.min.css": "style.min.css",
}
# VERSION is the first CONFIG property in the source and compressed JS.
CONFIG_VERSION_RE = re.compile(
    r'\bconst\s+CONFIG\s*=\s*\{(?:\s|//[^\n]*(?:\n|$)|/\*[\s\S]*?\*/)*'
    r'VERSION\s*:\s*(?P<value>"(?:\\.|[^"\\\r\n])*")'
)


def read_json(path, expected_type):
    return read_strict_json(path, expected_type)


def validate_version(value, context):
    # The system version is compared as a string in the browser; numeric JSON
    # values would cause a reboot even when the printed version looks identical.
    if not isinstance(value, str) or not value.strip() or value != value.strip() or any(c.isspace() or ord(c) < 32 or c in '<>"\'&\\' for c in value):
        raise ValueError(f"Invalid system version in {context}: {value!r}")
    return value


def parse_version(v_str):
    """Preserve the site's existing numeric sorting (including internal versions)."""
    return [int(x) for x in re.findall(r'\d+', str(v_str))]


def collect_log_entries(base_dir='logs'):
    entries = []
    def onerror(error):
        raise error
    for folder, dirs, files in os.walk(base_dir, onerror=onerror):
        dirs.sort()  # stable ordering for equal numeric versions
        if 'detail.json' in files:
            path = Path(folder) / 'detail.json'
            detail = read_json(path, dict)
            version = validate_version(detail.get('version', os.path.basename(folder)), path)
            entries.append((folder, version, detail))
    entries.sort(key=lambda entry: parse_version(entry[1]), reverse=True)
    latest = next((version for _, version, detail in entries if not detail.get('no_track')), None)
    return entries, latest


def is_public_log(folder, version, detail):
    return str(version).count('.') < 3 and os.path.basename(folder).count('.') < 3 and not detail.get('hidden', False)


LOG_GROUP_PREFIX_RE = re.compile(r'^([A-Za-z]*\d+\.\d+)')


def derive_log_group(version, detail):
    """優先使用 detail.json 指定的 group，否則自動依版號前綴 (如 U1.7.1 -> U1.7) 歸類。"""
    explicit = detail.get('group') if isinstance(detail, dict) else None
    if isinstance(explicit, str) and explicit.strip():
        return explicit.strip()
    match = LOG_GROUP_PREFIX_RE.match(str(version or '').strip())
    return match.group(1) if match else 'other'


def load_log_groups(logs_dir='logs'):
    """讀取可選的 logs/groups.json；不存在時回傳空字典。"""
    groups_path = Path(logs_dir) / 'groups.json'
    if not groups_path.is_file():
        return {}
    data = json.loads(groups_path.read_text(encoding='utf-8'))
    if not isinstance(data, dict):
        raise ValueError(f'{groups_path} must be a JSON object')
    return data


def public_log_record(folder, version, detail):
    """Same publication rule for the generator and the validator; no_track only affects tracking."""
    if not is_public_log(folder, version, detail):
        return None
    content = ""
    for name in sorted(os.listdir(folder)):
        if name.endswith('.md'):
            content = (Path(folder) / name).read_text(encoding='utf-8')
            break
    if not content:
        return None
    return {
        "id": os.path.basename(folder), "version": version,
        "date": detail.get('date', '2026-01-01'), "status": detail.get('status', 'UPDATE'),
        "description": detail.get('description', '系統更新與優化記錄。'),
        "group": derive_log_group(version, detail), "content": content,
    }


def config_version(text):
    match = CONFIG_VERSION_RE.search(text)
    if not match:
        raise ValueError("Missing CONFIG.VERSION in JavaScript")
    return validate_version(json.loads(match['value']), 'CONFIG.VERSION')


def replace_config_version(text, version):
    validate_version(version, 'latest tracked version')
    match = CONFIG_VERSION_RE.search(text)
    if not match:
        raise ValueError("Missing CONFIG.VERSION in JavaScript")
    start, end = match.span('value')
    return text[:start] + json.dumps(version, ensure_ascii=False) + text[end:]


class Validator:
    def __init__(self, stage, source_root, *, file_hashes=None):
        self.stage = Path(stage)
        self.source_root = Path(source_root)
        self.warnings = []
        self.hashes = file_hashes if file_hashes is not None else {}
        self.checked_articles = set()
        self._changelogs = None
        self._public_log_versions = None
        self._projects_doc = None

    def warn(self, message):
        if message not in self.warnings:
            self.warnings.append(message)

    def hash16(self, relative):
        if relative not in self.hashes:
            digest = hashlib.sha256()
            with (self.stage / relative).open('rb') as stream:
                for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                    digest.update(chunk)
            self.hashes[relative] = digest.hexdigest()
        return self.hashes[relative][:HASH_HEX_LENGTH]

    def resolve_url(self, value, context, *, base=SITE_URL, local_only=False):
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"Invalid resource URL in {context}: {value!r}")
        value = unescape(value.strip())
        if '\\' in value or '\x00' in value:
            raise ValueError(f"Invalid resource path in {context}: {value}")
        url = urlsplit(urljoin(base, value))
        origin = urlsplit(SITE_URL)
        if url.scheme != 'https' or url.netloc.lower() != origin.netloc.lower():
            # HTTP to our own site is a broken/mixed-content reference.
            if local_only or (url.scheme in ('http', 'https') and url.hostname == origin.hostname):
                raise ValueError(f"Invalid icon/manifest or same-origin URL in {context}: {value}")
            return None
        path = unquote(url.path)
        if '\\' in path or '\x00' in path or '..' in PurePosixPath(path).parts or re.match(r'^/+[A-Za-z]:', path):
            raise ValueError(f"Invalid resource path in {context}: {value}")
        return url, path.lstrip('/')

    def _check_resolved(self, url, relative, value, context, *, allow_index=False, check_hash=False):
        if allow_index and (not relative or (self.stage / relative).is_dir()):
            relative = str(PurePosixPath(relative) / 'index.html')
        target = self.stage / relative
        if not target.is_file() or not target.stat().st_size:
            raise ValueError(f"Missing or empty resource {relative!r} referenced by {context}: {value}")
        if check_hash:
            stamp = parse_qs(url.query).get('v', [''])[0]
            if re.fullmatch(r'[0-9a-f]{16}', stamp) and stamp != self.hash16(relative):
                raise ValueError(f"Resource hash mismatch in {context}: {relative}")
        return relative

    def resource(self, value, context, *, base=SITE_URL, local_only=False, allow_index=False, check_hash=False):
        resolved = self.resolve_url(value, context, base=base, local_only=local_only)
        if resolved is None:
            return None  # external / data / blob URLs are not fetched by the validator
        url, relative = resolved
        return self._check_resolved(url, relative, value, context, allow_index=allow_index, check_hash=check_hash)

    def verify_data_versions(self):
        data = read_json(self.stage / 'data_version.json', dict)
        for key, relative in DATA_VERSION_FILES.items():
            expected = data.get(key)
            optional = relative in OPTIONAL_FILES
            if not isinstance(expected, str) or (expected and not re.fullmatch(r'[0-9a-f]{16}', expected)):
                raise ValueError(f"Invalid or missing data_version.json hash for {key}")
            path = self.stage / relative
            if not path.is_file():
                if optional:
                    for legacy in legacy_resource_locations(key):
                        if legacy != relative and (self.stage / legacy).exists():
                            raise ValueError(f"Resource migration required: {legacy} -> {relative}")
                    if expected:
                        raise ValueError(f"data_version.json hash mismatch: {relative}")
                    self.warn(f"Optional feature file missing or empty: {relative}")
                    continue
                raise ValueError(f"Missing or empty {relative}")
            if not path.stat().st_size:
                if not optional:
                    raise ValueError(f"Missing or empty {relative}")
                self.warn(f"Optional feature file missing or empty: {relative}")
            if expected != self.hash16(relative):
                raise ValueError(f"data_version.json hash mismatch: {relative}")

    def verify_versions(self, html_version):
        info = read_json(self.stage / 'version.json', dict)
        version = validate_version(info.get('version'), 'version.json')
        js_version = config_version((self.stage / 'main.min.js').read_text(encoding='utf-8'))
        if version != js_version or version != html_version:
            raise ValueError(f"System version mismatch: version.json={version!r}, CONFIG.VERSION={js_version!r}, sys-version={html_version!r}")
        entries, latest = collect_log_entries(self.source_root / 'logs')
        if version != latest:
            raise ValueError(f"System version mismatch: version.json={version!r}, latest tracked log={latest!r}")
        actual_doc = read_json(self.stage / 'changelogs.json', dict)
        actual_groups = actual_doc.get('groups')
        actual_logs = actual_doc.get('logs')
        if not isinstance(actual_groups, dict) or not isinstance(actual_logs, list):
            raise ValueError("changelogs.json must contain 'groups' (object) and 'logs' (list)")
        expected_groups = load_log_groups(self.source_root / 'logs')
        if actual_groups != expected_groups:
            raise ValueError("changelogs.json groups differ from logs/groups.json")
        expected = [record for folder, v, detail in entries if (record := public_log_record(folder, v, detail)) is not None]
        if len(actual_logs) != len(expected):
            raise ValueError("changelogs.json differs from source logs (including tracking and visibility rules)")
        verified_contents = []
        for actual_row, expected_row in zip(actual_logs, expected):
            if not isinstance(actual_row, dict):
                raise ValueError("changelogs.json entry must be an object")
            for field in ('id', 'version', 'date', 'status', 'description', 'group'):
                if actual_row.get(field) != expected_row.get(field):
                    raise ValueError("changelogs.json differs from source logs (including tracking and visibility rules)")
            content_path = actual_row.get('content_path')
            if not content_path:
                raise ValueError(f"Missing content_path for changelog {actual_row.get('version')}")
            chunk_path = self.resource(content_path, f"changelog {actual_row['version']} content", local_only=True)
            chunk_data = read_json(self.stage / chunk_path, dict)
            if chunk_data.get('content') != expected_row['content']:
                raise ValueError(f"Changelog content chunk differs from source log: {actual_row['version']}")
            verified_contents.append((actual_row['version'], chunk_data['content']))
        self._changelogs = verified_contents
        self._public_log_versions = {ver for ver, _ in verified_contents}
        if not any(row['version'] == version for row in expected):
            self.warn(f"Tracked version {version} has no public changelog entry (internal/hidden or no Markdown content)")
        return version

    def verify_manifest(self, relative):
        manifest = read_json(self.stage / relative, dict)
        base = urljoin(SITE_URL, relative)
        icons = manifest.get('icons')
        if not isinstance(icons, list) or not icons:
            raise ValueError(f"Missing manifest icons: {relative}")
        for index, icon in enumerate(icons):
            if not isinstance(icon, dict):
                raise ValueError(f"Invalid manifest icon: {index}")
            self.resource(icon.get('src'), f'{relative} icons[{index}]', base=base, local_only=True)
        start = manifest.get('start_url')
        scope = manifest.get('scope')
        start_url, start_rel = self.resolve_url(start, f'{relative} start_url', base=base, local_only=True)
        scope_url, _ = self.resolve_url(scope, f'{relative} scope', base=base, local_only=True)
        if not unquote(start_url.path).startswith(unquote(scope_url.path)):
            raise ValueError(f"Manifest start_url outside scope: {start!r}, {scope!r}")
        self._check_resolved(start_url, start_rel, start, f'{relative} start_url', allow_index=True)
        if 'id' in manifest:
            self.resolve_url(manifest['id'], f'{relative} id', base=SITE_URL, local_only=True)

    def verify_homepage(self):
        parser = HomepageCheck(self)
        parser.feed((self.stage / 'index.html').read_text(encoding='utf-8'))
        parser.close()
        if not parser.manifests:
            raise ValueError('Missing manifest link')
        if len(parser.manifests) != 1 or parser.manifests[0] != 'assets/site.webmanifest':
            raise ValueError('Homepage must reference assets/site.webmanifest exactly once')
        if parser.versions != 1 or parser.version_depth:
            raise ValueError('Missing, duplicate or unclosed sys-version element')
        if parser.core_assets != {'main.min.js', 'style.min.css'}:
            raise ValueError('Homepage must reference main.min.js and style.min.css')
        self.verify_manifest(parser.manifests[0])
        return ''.join(parser.version_text).strip()

    def verify_projects(self):
        database = read_json(self.stage / 'all_projects.json', dict)
        self._projects_doc = database
        def records(values, context):
            if not isinstance(values, list):
                raise ValueError(f'Invalid {context}: expected array')
            seen = set()
            for entry in values:
                if not isinstance(entry, dict) or not isinstance(entry.get('id'), str) or not entry['id'] or entry['id'] in seen:
                    raise ValueError(f'Invalid or duplicate id in {context}: {entry!r}')
                if entry['id'] in ('.', '..') or '/' in entry['id'] or '\\' in entry['id']:
                    raise ValueError(f'Invalid path identifier in {context}: {entry["id"]!r}')
                seen.add(entry['id'])
                yield entry
        categories = list(records(database.get('categories'), 'categories'))
        category_ids = {cat['id'] for cat in categories}
        for cat in categories:
            self.verify_asset_fields(cat, f"category {cat['id']}")
        for project in records(database.get('projects'), 'projects'):
            context = f"project {project['id']}"
            if project.get('category') not in category_ids:
                raise ValueError(f'Unknown category in {context}: {project.get("category")!r}')
            self.verify_asset_fields(project, context)
            project_api = 'api/' + quote(project['id'], safe='')
            proj_public = is_public_indexable(project, include_wip=True)
            self.verify_share_page(project_api + '/index.html', context, require_noindex=not proj_public)
            groups = project.get('groups', {})
            if not isinstance(groups, dict):
                raise ValueError(f'Invalid groups in {context}')
            for group, info in groups.items():
                if not isinstance(info, dict):
                    raise ValueError(f'Invalid group in {context}: {group}')
                self.verify_asset_fields(info, f'{context}, group {group}')
            for article in records(project.get('articles', []), f'{context} articles'):
                where = f"{context}, article {article['id']}"
                self.verify_asset_fields(article, where)
                path = self.resource(article.get('content_path'), where, local_only=True, check_hash=True)
                article_api = project_api + '/' + quote(article['id'], safe='')
                if path != unquote(article_api + '/contents.json'):
                    raise ValueError(f'Invalid article content_path in {where}: {path}')
                art_public = proj_public and is_public_indexable(project, article, include_wip=True)
                self.verify_share_page(article_api + '/index.html', where, require_noindex=not art_public)
                if path not in self.checked_articles:
                    content = read_json(self.stage / path, dict).get('content')
                    if not isinstance(content, str):
                        raise ValueError(f'Invalid content field in {path} ({where})')
                    self.verify_markdown_media(content, f'{path} ({where})')
                    self.checked_articles.add(path)
        # The public changelog contains Markdown too, rendered on the homepage.
        if self._changelogs is not None:
            for cl_ver, cl_content in self._changelogs:
                self.verify_markdown_media(cl_content, f"changelog {cl_ver}")
        else:
            cl_doc = read_json(self.stage / 'changelogs.json', dict)
            for record in cl_doc.get('logs', []):
                chunk_path = self.resource(record.get('content_path', ''), f"changelog {record.get('version')} content", local_only=True)
                chunk_data = read_json(self.stage / chunk_path, dict)
                self.verify_markdown_media(chunk_data.get('content', ''), f"changelog {record.get('version')}")

    def verify_share_page(self, url, context, *, require_noindex=False):
        path = self.resource(url, f'{context} share page', local_only=True)
        parser = SharePageCheck(self, path)
        parser.feed((self.stage / path).read_text(encoding='utf-8'))
        parser.close()
        if not parser.og_image or not parser.og_url:
            raise ValueError(f'Missing Open Graph image or URL in {path} ({context})')
        if require_noindex and not parser.has_noindex:
            raise ValueError(f'Missing robots noindex meta in non-public share page {path} ({context})')

    def verify_asset_fields(self, obj, context):
        # `cover` in groups is source-relative metadata, not a frontend URL.
        for field in ('cover_image', 'watermark_url', 'og_image', 'thumbnail'):
            if obj.get(field) not in (None, ''):
                self.resource(obj[field], f'{context}.{field}', check_hash=True)

    def verify_markdown_media(self, markdown, context):
        # Best-effort for the generator's inline ![]() and raw HTML media.
        # Do not treat code examples, external URLs or normal hyperlinks as assets.
        markdown = strip_markdown_code(markdown)
        for match in re.finditer(r'(?<!\\)!\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|((?:[^\s()]|\([^()\n]*\))+))(?:\s+["\'][^\n]*?["\'])?\s*\)', markdown):
            self.media_url(match.group(1) or match.group(2), context)
        parser = MediaCheck(self, context)
        parser.feed(markdown)
        parser.close()

    def media_url(self, value, context):
        # The JS image renderer understands custom #full= / #poster= and
        # width/height/aspect-ratio suffixes. The primary and auxiliary files
        # are independent URLs, each may have its own cache query.
        value = re.sub(r'%23(?=(?:full|poster)=)', '#', unescape(value), flags=re.I)
        value = re.sub(r'&(?:w|h)=\d+|&ar=[0-9.]+', '', value)
        for url in re.split(r'#(?:full|poster)=', value):
            self.resource(url, context, check_hash=True)


    def _read_required_text(self, relative):
        path = self.stage / relative
        if not path.is_file() or not path.stat().st_size:
            raise ValueError(f"Missing or empty {relative}")
        return path.read_text(encoding='utf-8')

    def verify_seo_files(self):
        projects_doc = self._projects_doc
        if projects_doc is None:
            projects_doc = read_json(self.stage / 'all_projects.json', dict)
        if self._public_log_versions is not None:
            public_log_versions = self._public_log_versions
        else:
            cl_doc = read_json(self.stage / 'changelogs.json', dict)
            public_log_versions = {
                str(r.get('version') or r.get('id') or '').strip()
                for r in cl_doc.get('logs', [])
                if isinstance(r, dict)
            }

        # 1. robots.txt
        robots_text = self._read_required_text('robots.txt')
        expected_sitemap = f"{SITE_ORIGIN}/sitemap.xml"
        has_sitemap = any(
            line.split(':', 1)[0].strip().lower() == 'sitemap'
            and line.split(':', 1)[1].strip() == expected_sitemap
            for line in robots_text.splitlines()
            if ':' in line
        )
        if not has_sitemap:
            raise ValueError(f"robots.txt must declare Sitemap: {expected_sitemap}")

        # 2. 404.html
        nf_parser = RobotsMetaCheck()
        nf_parser.feed(self._read_required_text('404.html'))
        nf_parser.close()
        if not nf_parser.has_noindex:
            raise ValueError('404.html must include <meta name="robots" content="noindex">')

        # 3. sitemap.xml
        try:
            sm_root = ET.fromstring(self._read_required_text('sitemap.xml'))
        except ET.ParseError as exc:
            raise ValueError(f"Invalid XML in sitemap.xml: {exc}") from exc
        if sm_root.tag != f"{{{SITEMAP_NS}}}urlset":
            raise ValueError(f"Unexpected root element in sitemap.xml: {sm_root.tag}")
        excluded_sitemap = collect_excluded_paths(projects_doc, include_wip=True)
        excluded_spa = collect_excluded_spa_targets(projects_doc, include_wip=True)
        known_spa_targets = set()
        if isinstance(projects_doc, dict):
            for proj in projects_doc.get('projects') or ():
                if not isinstance(proj, dict):
                    continue
                pid = str(proj.get('id') or '')
                if not pid:
                    continue
                known_spa_targets.add((pid, None))
                for art in proj.get('articles') or ():
                    if isinstance(art, dict) and art.get('id'):
                        known_spa_targets.add((pid, str(art.get('id'))))
        seen_locs = set()
        has_home = False
        for url_el in sm_root.findall(f"{{{SITEMAP_NS}}}url"):
            loc = (url_el.findtext(f"{{{SITEMAP_NS}}}loc") or '').strip()
            if not loc:
                raise ValueError("Empty <loc> in sitemap.xml")
            if loc in seen_locs:
                raise ValueError(f"Duplicate <loc> in sitemap.xml: {loc}")
            seen_locs.add(loc)
            parsed_url, rel = self.resolve_url(loc, 'sitemap.xml <loc>', local_only=True)
            if rel in ('', 'index.html') and not parsed_url.query:
                has_home = True
            if rel in excluded_sitemap:
                raise ValueError(f"sitemap.xml contains non-public URL: {loc}")
            if rel in ('', 'index.html') and parsed_url.query:
                qs = parse_qs(parsed_url.query)
                p_val = (qs.get('p') or [''])[0]
                a_val = (qs.get('a') or [None])[0]
                if p_val:
                    if (p_val, a_val) in excluded_spa:
                        raise ValueError(f"sitemap.xml contains non-public URL: {loc}")
                    if known_spa_targets and (p_val, a_val) not in known_spa_targets:
                        raise ValueError(f"sitemap.xml references unknown SPA target: {loc}")
            self._check_resolved(parsed_url, rel, loc, 'sitemap.xml <loc>', allow_index=True)
            lastmod_el = url_el.find(f"{{{SITEMAP_NS}}}lastmod")
            if lastmod_el is not None:
                lastmod = (lastmod_el.text or '').strip()
                if not parse_iso_date(lastmod):
                    raise ValueError(f"Invalid <lastmod> date in sitemap.xml: {lastmod!r}")
        if not has_home:
            raise ValueError(f"sitemap.xml must include homepage URL: {SITE_URL}")

        # 4. feed.xml (Atom 1.0)
        try:
            feed_root = ET.fromstring(self._read_required_text('feed.xml'))
        except ET.ParseError as exc:
            raise ValueError(f"Invalid XML in feed.xml: {exc}") from exc
        if feed_root.tag != f"{{{ATOM_NS}}}feed":
            raise ValueError(f"Unexpected root element in feed.xml: {feed_root.tag}")
        for req in ('title', 'id', 'updated'):
            if not (feed_root.findtext(f"{{{ATOM_NS}}}{req}") or '').strip():
                raise ValueError(f"Missing required <{req}> in feed.xml")
        excluded_feed = collect_excluded_paths(projects_doc, include_wip=False)
        seen_ids = set()
        for entry_el in feed_root.findall(f"{{{ATOM_NS}}}entry"):
            for req in ('title', 'id', 'updated'):
                if not (entry_el.findtext(f"{{{ATOM_NS}}}{req}") or '').strip():
                    raise ValueError(f"Missing required entry <{req}> in feed.xml")
            entry_id = entry_el.findtext(f"{{{ATOM_NS}}}id").strip()
            if entry_id in seen_ids:
                raise ValueError(f"Duplicate entry <id> in feed.xml: {entry_id}")
            seen_ids.add(entry_id)
            links = [el for el in entry_el.findall(f"{{{ATOM_NS}}}link") if (el.attrib.get('href') or '').strip()]
            if not links:
                raise ValueError(f"Missing <link href> for feed.xml entry: {entry_id}")
            for link_el in links:
                href = link_el.attrib['href'].strip()
                rel_attr = (link_el.attrib.get('rel') or 'alternate').strip().lower()
                if rel_attr != 'alternate':
                    continue
                resolved = self.resolve_url(href, 'feed.xml <link>', local_only=True)
                parsed_url, rel = resolved
                if rel in excluded_feed:
                    raise ValueError(f"feed.xml contains non-public URL: {href}")
                if rel.startswith('api/'):
                    self._check_resolved(parsed_url, rel, href, 'feed.xml <link>', allow_index=True)
                qs = parse_qs(parsed_url.query)
                sys_val = (qs.get('sys') or [''])[0].strip().lower()
                if sys_val in ('changelog', 'log'):
                    ver = (qs.get('v') or [''])[0].strip()
                    if ver and ver not in public_log_versions:
                        raise ValueError(f"feed.xml references non-public changelog version: {ver}")

        # 5. notifications.json (unread update feed)
        notif_doc = read_json(self.stage / 'notifications.json', dict)
        notif_items = notif_doc.get('items')
        if not isinstance(notif_items, list):
            raise ValueError("notifications.json missing items list")
        expire_days = notif_doc.get('expire_days')
        if not isinstance(expire_days, int) or isinstance(expire_days, bool) or expire_days < 1:
            raise ValueError(f"Invalid expire_days in notifications.json: {expire_days!r}")
        excluded_notif_spa = collect_excluded_spa_targets(projects_doc, include_wip=False)
        seen_notif_ids = set()
        for item in notif_items:
            if not isinstance(item, dict):
                raise ValueError("notifications.json item must be an object")
            item_id = str(item.get('id') or '').strip()
            item_kind = str(item.get('kind') or '').strip()
            item_url = str(item.get('url') or '').strip()
            item_date = parse_iso_date(item.get('date'))
            if not item_id or item_id in seen_notif_ids:
                raise ValueError(f"Invalid or duplicate id in notifications.json: {item_id!r}")
            seen_notif_ids.add(item_id)
            if item_kind not in ('article', 'project'):
                raise ValueError(f"Invalid kind in notifications.json: {item_kind!r}")
            if not item_date:
                raise ValueError(f"Invalid date in notifications.json for {item_id}: {item.get('date')!r}")
            qs = parse_qs(urlsplit(item_url).query)
            p_id = (qs.get('p') or [''])[0].strip()
            a_id = (qs.get('a') or [None])[0]
            if not p_id or (p_id, a_id) in excluded_notif_spa or (p_id, None) in excluded_notif_spa:
                raise ValueError(f"notifications.json contains non-public target: {item_url}")


class RobotsMetaCheck(HTMLParser):
    def __init__(self):
        super().__init__()
        self.has_noindex = False

    def handle_starttag(self, tag, attrs):
        if tag != 'meta':
            return
        attr_map = {k.lower(): (v or '') for k, v in attrs if k}
        if attr_map.get('name', '').strip().lower() == 'robots':
            tokens = {t.strip().lower() for t in attr_map.get('content', '').split(',')}
            if 'noindex' in tokens:
                self.has_noindex = True


class HomepageCheck(HTMLParser):
    def __init__(self, validator):
        super().__init__()
        self.validator = validator
        self.manifests = []
        self.core_assets = set()
        self.versions = 0
        self.version_depth = 0
        self.version_text = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if self.version_depth:
            self.version_depth += 1
        if attrs.get('id') == 'sys-version':
            self.versions += 1
            self.version_depth = 1
        rel = (attrs.get('rel') or '').lower().split()
        if tag == 'link' and any(r == 'manifest' or 'icon' in r for r in rel):
            resource = self.validator.resource(attrs.get('href'), 'homepage icon/manifest', local_only=True)
            if 'manifest' in rel:
                self.manifests.append(resource)
        if tag == 'link' and 'alternate' in rel and (attrs.get('type') or '').strip().lower() == 'application/atom+xml':
            self.validator.resource(attrs.get('href'), 'homepage atom feed link', local_only=True)
        value = attrs.get('src') if tag == 'script' else attrs.get('href') if tag == 'link' and 'stylesheet' in rel else None
        if value:
            resolved = self.validator.resolve_url(value, 'homepage script/stylesheet')
            expected = 'main.min.js' if tag == 'script' else 'style.min.css'
            if resolved and resolved[1] == expected:
                self.core_assets.add(
                    self.validator._check_resolved(resolved[0], resolved[1], value, 'homepage script/stylesheet', check_hash=True)
                )

    def handle_endtag(self, tag):
        if self.version_depth:
            self.version_depth -= 1

    def handle_data(self, data):
        if self.version_depth:
            self.version_text.append(data)


class SharePageCheck(HTMLParser):
    def __init__(self, validator, path):
        super().__init__()
        self.validator = validator
        self.path = path
        self.og_image = False
        self.og_url = False
        self.has_noindex = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag != 'meta':
            return
        key = (attrs.get('property') or attrs.get('name') or '').strip().lower()
        if key == 'robots':
            tokens = {t.strip().lower() for t in (attrs.get('content') or '').split(',')}
            if 'noindex' in tokens:
                self.has_noindex = True
        elif key in ('og:image', 'twitter:image'):
            self.validator.resource(attrs.get('content'), f'{self.path} {key}', local_only=True, check_hash=True)
            if key == 'og:image':
                self.og_image = True
        elif key == 'og:url':
            path = self.validator.resource(attrs.get('content'), f'{self.path} og:url', local_only=True)
            if path != self.path:
                raise ValueError(f'Incorrect og:url in {self.path}: {path}')
            self.og_url = True


class MediaCheck(HTMLParser):
    def __init__(self, validator, context):
        super().__init__()
        self.validator = validator
        self.context = context

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        fields = {'img': ('src', 'data-full'), 'video': ('src', 'poster'), 'audio': ('src',), 'source': ('src',), 'track': ('src',), 'iframe': ('src',)}
        for field in fields.get(tag, ()):
            value = attrs.get(field)
            if value:
                if tag == 'iframe':
                    self.validator.resource(value, f'{self.context} <iframe>', allow_index=True)
                else:
                    self.validator.media_url(value, f'{self.context} <{tag} {field}>')


def validate_release(stage, source_root, *, file_hashes=None):
    validator = Validator(stage, source_root, file_hashes=file_hashes)
    html_version = validator.verify_homepage()
    version = validator.verify_versions(html_version)
    validator.verify_data_versions()
    validator.verify_projects()
    validator.verify_seo_files()
    return {"version": version, "articles_checked": len(validator.checked_articles), "warnings": validator.warnings}
