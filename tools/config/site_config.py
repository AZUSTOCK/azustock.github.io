"""Canonical site configuration and deterministic build-time injection (stdlib only)."""
import argparse
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

from tools.common.paths import ROOT_DIR, CONFIG_DIR
from tools.common.build_cache import atomic_write, file_lock

CONFIG_PATH = CONFIG_DIR / 'site_config.json'
SVGS_PATH = CONFIG_DIR / 'svgs.json'
SVG_KEY = re.compile(r'[A-Za-z_][A-Za-z0-9_]*\Z')
SVG_SCRIPT = re.compile(r'<\s*script\b', re.IGNORECASE)
HEX = re.compile(r'#[0-9a-fA-F]{6}\Z')
VAR = re.compile(r'var\((--[\w-]+)\)\Z')
NAME = re.compile(r'[A-Z][A-Z0-9_-]*\Z')
CORE_THEMES = ('dark', 'light')
THEME_ID = re.compile(r'[a-z0-9][a-z0-9_-]*\Z')
RGBA = re.compile(r'rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*(?:\d+(?:\.\d+)?|\.\d+))?\s*\)\Z')
VERSION = re.compile(r'\bconst\s+CONFIG\s*=\s*\{\s*VERSION\s*:\s*("[^"\n]+")')


# Compatibility identifiers are fixed historical filenames, not current resource paths.
LEGACY_RESOURCE_PATHS = {
    'kotoba': 'kotoba.md', 'quotes': 'quotes.md', 'credits': 'credits.md',
    'copyright': 'COPYRIGHT.md', 'mermaid_styles': 'mermaid_styles.txt',
}
LEGACY_HASH_KEYS = {**LEGACY_RESOURCE_PATHS, 'changelogs': 'changelogs.json'}

# Historical disk paths are independent of the stable/legacy cache IDs.
PREVIOUS_RESOURCE_PATHS = {'copyright': ('content/COPYRIGHT.md',), 'mermaid_styles': ('assets/styles/mermaid_styles.txt',)}

def legacy_resource_locations(key):
    return (LEGACY_RESOURCE_PATHS[key], *PREVIOUS_RESOURCE_PATHS.get(key, ()))


def unique_object(pairs):
    result = {}
    for k, v in pairs:
        if k in result:
            raise ValueError(f'Duplicate config key: {k}')
        result[k] = v
    return result


def valid_css_color(value):
    if HEX.fullmatch(value) or value == 'transparent':
        return True
    if not RGBA.fullmatch(value):
        return False
    values = [float(part.strip()) for part in value[value.index('(')+1:-1].split(',')]
    return len(values) == (4 if value.startswith('rgba') else 3) and all(0 <= v <= 255 for v in values[:3]) and (len(values) == 3 or 0 <= values[3] <= 1)


def resolve_value(value, theme, seen=()):
    if not isinstance(value, str):
        raise ValueError('Color must be a string')
    m = VAR.fullmatch(value)
    if not m:
        return value
    key = m[1]
    if key in seen or key not in theme:
        raise ValueError(f'Undefined or circular theme variable: {key}')
    return resolve_value(theme[key], theme, (*seen, key))


def tag_definition(config, tag):
    status = config['status']
    seen = set()
    while tag in status['color_aliases']:
        if tag in seen:
            raise ValueError(f'Circular status alias: {tag}')
        seen.add(tag)
        tag = status['color_aliases'][tag]
    if tag not in status['tags']:
        raise ValueError(f'Undefined status color: {tag}')
    return status['tags'][tag]


def resolve_status_color(tag, theme='dark', config=None):
    config = CONFIG if config is None else config
    tag = tag.upper()
    tag = config['status']['discord_aliases'].get(tag, tag)
    return resolve_value(tag_definition(config, tag)['color'], config['themes'][theme])


def status_colors(config=None, theme='dark'):
    config = CONFIG if config is None else config
    status = config['status']
    names = [*status['tags'], *status['color_aliases'], *status['discord_aliases']]
    return {tag: int(resolve_status_color(tag, theme, config)[1:], 16) for tag in names}


def _valid_svg_markup(value, label):
    if not isinstance(value, str):
        raise ValueError(f'SVG {label} must be a string')
    s = value.strip()
    if not re.match(r'^<svg\b', s, re.IGNORECASE) or not re.search(r'</svg>$', s, re.IGNORECASE):
        raise ValueError(f'SVG {label} must start with <svg> and end with </svg>')
    if SVG_SCRIPT.search(s):
        raise ValueError(f'SVG {label} must not contain <script>')
    return s


def validate_svgs(svgs):
    if not isinstance(svgs, dict) or not svgs:
        raise ValueError('svgs.json must be a non-empty object')
    for key, val in svgs.items():
        if not isinstance(key, str) or not SVG_KEY.fullmatch(key):
            raise ValueError(f'Invalid SVG key: {key!r}')
        if isinstance(val, list):
            if not val:
                raise ValueError(f'SVG array {key} must not be empty')
            for idx, item in enumerate(val):
                _valid_svg_markup(item, f'{key}[{idx}]')
        else:
            _valid_svg_markup(val, key)
    return svgs


def load_svgs(path=SVGS_PATH):
    p = Path(path)
    if not p.is_file():
        return None
    return validate_svgs(json.loads(p.read_text(encoding='utf-8-sig'), object_pairs_hook=unique_object))


def _validate_site(site):
    url = urlsplit(site['url'])
    if url.scheme != 'https' or not url.hostname or url.path or url.query or url.fragment or url.username or url.password:
        raise ValueError('site.url must be an HTTPS origin without trailing slash')
    banner = site['banner']
    if not isinstance(banner, str) or not banner.startswith('assets/') or any(p in ('', '.', '..') for p in banner.split('/')) or any(c in banner for c in '\\?#'):
        raise ValueError('site.banner must be a relative assets path')


def _validate_resources(resources):
    if not isinstance(resources, dict) or not set(LEGACY_RESOURCE_PATHS).issubset(resources):
        raise ValueError('Missing required resource identifiers')
    for key, value in resources.items():
        if not isinstance(key, str) or not re.fullmatch(r'[a-z][a-z0-9_]*', key):
            raise ValueError(f'Invalid resource identifier: {key!r}')
        if not isinstance(value, str):
            raise ValueError(f'Invalid public resource path: {key}')
        if key == 'mermaid_styles':
            valid_location = value.startswith('config/') and value.endswith('.txt')
        elif key == 'copyright':
            valid_location = value.endswith('.md') and (value.startswith('content/') or '/' not in value)
        elif key in LEGACY_RESOURCE_PATHS:
            valid_location = value.startswith('content/') and value.endswith('.md')
        else:
            valid_location = (value.startswith('content/') and value.endswith('.md')) or (value.startswith('config/') and value.endswith('.txt'))
        if not valid_location or any(
            not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]*', part) or part.lower() in {'private', 'node_modules', '__pycache__'}
            for part in value.split('/')
        ):
            raise ValueError(f'Invalid public resource path: {key}')
    if len({v.lower() for v in resources.values()}) != len(resources):
        raise ValueError('Duplicate public resource path')


def _validate_frontend(frontend):
    for name in ('MARQUEE_SPEED', 'DEBUG_FETCH_DELAY'):
        n = frontend[name]
        if type(n) is not int or n < (1 if name == 'MARQUEE_SPEED' else 0):
            raise ValueError(f'Invalid {name}')
    for name in ('FAVICON_LIGHT', 'FAVICON_DARK', 'DATA_SOURCE'):
        if not isinstance(frontend[name], str) or not frontend[name].startswith('./'):
            raise ValueError(f'Invalid {name}')
    if frontend['DATA_SOURCE'] != './all_projects.json':
        raise ValueError('DATA_SOURCE must match the current generated all_projects.json contract')
    if set(frontend) != {'MARQUEE_SPEED', 'DEBUG_FETCH_DELAY', 'FAVICON_LIGHT', 'FAVICON_DARK', 'DATA_SOURCE'}:
        raise ValueError('Unknown or missing frontend configuration')


def _validate_status(status):
    if type(status['expire_days']) is not int or status['expire_days'] <= 0:
        raise ValueError('Invalid expire_days')
    groups = status['groups']
    if not isinstance(groups, list) or not groups or any(not isinstance(g, list) or not g for g in groups):
        raise ValueError('Invalid status groups')
    names = [tag for group in groups for tag in group]
    if any(not isinstance(n, str) or not NAME.fullmatch(n) for n in names) or len(names) != len(set(names)):
        raise ValueError('Invalid or duplicate status group member')
    tags, aliases, discord = status['tags'], status['color_aliases'], status['discord_aliases']
    overlap = sorted(set(tags) & set(aliases))
    if overlap:
        raise ValueError(f"Status groups and color definitions differ (defined in both tags and color_aliases: {', '.join(overlap)})")
    defined = set(tags) | set(aliases)
    if set(names) != defined:
        parts = []
        missing_defs = sorted(set(names) - defined)
        extra_defs = sorted(defined - set(names))
        if missing_defs:
            parts.append('missing color/alias: ' + ', '.join(missing_defs))
        if extra_defs:
            parts.append('not in status.groups: ' + ', '.join(extra_defs))
        raise ValueError(f"Status groups and color definitions differ ({'; '.join(parts)})")
    if set(discord) & set(names) or any(not NAME.fullmatch(k) or v not in names for k, v in discord.items()):
        raise ValueError('Invalid Discord-only alias')
    expiry = status['expirable_tags']
    if not isinstance(expiry, list) or len(expiry) != len(set(expiry)) or not set(expiry) <= set(names):
        raise ValueError('Invalid expirable tags')
    flags = status['metadata_flag_tags']
    if not isinstance(flags, list) or len(flags) != len(set(flags)) or not set(flags) <= set(names):
        raise ValueError('Invalid metadata flag tags')
    if not HEX.fullmatch(status['discord_default_color']):
        raise ValueError('Invalid Discord default color')
    return names


def _validate_theme_headers(themes, default_theme):
    if not isinstance(themes, dict) or not set(CORE_THEMES).issubset(themes):
        got = ', '.join(sorted(themes)) if isinstance(themes, dict) else type(themes).__name__
        raise ValueError(f"themes must include at least 'dark' and 'light' (got: {got})")
    for mode in themes:
        if not isinstance(mode, str) or not THEME_ID.fullmatch(mode):
            raise ValueError(f'Invalid theme id: {mode!r}')
    if default_theme not in themes:
        raise ValueError(f"Invalid default theme: {default_theme!r}")


def _validate_single_theme(config, mode, theme, base_keys, status_names):
    if not isinstance(theme, dict):
        raise ValueError(f'Theme {mode!r} must be an object')
    missing_keys = sorted(base_keys - set(theme))
    extra_keys = sorted(set(theme) - base_keys)
    if missing_keys or extra_keys:
        parts = []
        if missing_keys:
            parts.append(f'{mode} 缺少: ' + ', '.join(missing_keys))
        if extra_keys:
            parts.append(f'{mode} 多出: ' + ', '.join(extra_keys))
        raise ValueError(f"Theme variables must match ({'; '.join(parts)})")
    if theme.get('color-scheme') not in CORE_THEMES:
        raise ValueError(f"Theme color-scheme must be 'dark' or 'light' (theme={mode}, got={theme.get('color-scheme')!r})")
    for key, value in theme.items():
        if not isinstance(value, str) or not (key == 'color-scheme' or re.fullmatch(r'--[\w-]+', key)) or any(c in value for c in '\r\n{}') or '/*' in value:
            raise ValueError(f'Invalid theme declaration [{mode}] {key}')
        if key not in ('color-scheme', '--cursor-link'):
            resolved = resolve_value(value, theme)
            if not valid_css_color(resolved):
                raise ValueError(f'Invalid theme color [{mode}] {key}: {value} (resolved: {resolved})')
    if not HEX.fullmatch(resolve_value(theme['--error-color'], theme)):
        raise ValueError(f"Cursor error color must resolve to RGB hex ([{mode}] --error-color={theme['--error-color']!r})")
    for tag in status_names:
        spec = tag_definition(config, tag)
        if set(spec) != {'color', 'shadow'}:
            raise ValueError(f'Invalid tag definition: {tag}')
        if not HEX.fullmatch(resolve_status_color(tag, mode, config)):
            raise ValueError(f"Invalid tag color: {tag} (theme={mode}, value={spec['color']!r})")
        shadow = resolve_value(spec['shadow'], theme)
        if not valid_css_color(shadow):
            raise ValueError(f"Invalid tag shadow: {tag} (theme={mode}, value={spec['shadow']!r})")


def _validate_sensitive_templates(templates, themes):
    if not isinstance(templates, dict) or 'DEFAULT' not in templates:
        raise ValueError("Required sensitive template missing: DEFAULT")
    required = {'title', 'desc', 'btn_text', 'color'}
    optional_bool = {'project_scope', 'show_jump_card'}
    for name, template in templates.items():
        if not NAME.fullmatch(name) or not isinstance(template, dict):
            raise ValueError(f'Invalid sensitive template {name}')
        keys = set(template)
        if not required.issubset(keys) or not keys.issubset(required | optional_bool):
            raise ValueError(f'Invalid sensitive template {name}')
        if any(not isinstance(template[k], str) for k in required):
            raise ValueError(f'Invalid sensitive template {name}')
        if any(not isinstance(template[k], bool) for k in keys & optional_bool):
            raise ValueError(f'Invalid sensitive template flag in {name}')
        for mode, theme in themes.items():
            if not HEX.fullmatch(resolve_value(template['color'], theme)):
                raise ValueError(f"Invalid sensitive template color {name} (theme={mode}, value={template['color']!r})")


def _validate_social_links(social_links, svgs):
    known_svgs = svgs if svgs is not None else (load_svgs() if SVGS_PATH.is_file() else None)
    for idx, link in enumerate(social_links, 1):
        label = link.get('name') or f'#{idx}'
        if not isinstance(link.get('name'), str) or not isinstance(link.get('icon'), str) or sum(k in link for k in ('url', 'copyUrl', 'copy_site_url')) != 1:
            raise ValueError(f'Invalid social link ({label})')
        icon_val = link['icon'].strip()
        if not icon_val:
            raise ValueError(f'Empty social icon ({label})')
        if re.match(r'^<svg[\s>]', icon_val, re.IGNORECASE):
            _valid_svg_markup(icon_val, f'social_links[{label}].icon')
        elif known_svgs is not None and icon_val not in known_svgs:
            raise ValueError(f'Unknown social icon key ({label}): {icon_val!r} not found in svgs.json')
        for key in ('url', 'copyUrl'):
            if key in link and (not isinstance(link[key], str) or (link[key] and urlsplit(link[key]).scheme not in ('https', 'http'))):
                raise ValueError(f'Invalid social URL ({label}.{key}: {link[key]!r})')
        if 'copy_site_url' in link and link['copy_site_url'] is not True:
            raise ValueError(f'copy_site_url must be true ({label})')


def _validate_seo(seo):
    from tools.build.seo_feeds import validate_seo_config
    validate_seo_config(seo)


def get_seo_config(config=None):
    from tools.build.seo_feeds import normalize_seo_config
    src = config if isinstance(config, dict) else load_config()
    return normalize_seo_config(src.get('seo'))


def validate_config(config, svgs=None):
    site, frontend, status = config['site'], config['frontend'], config['status']
    _validate_site(site)
    _validate_resources(config.get('resources'))
    themes = config.get('themes')
    _validate_theme_headers(themes, site['default_theme'])
    _validate_frontend(frontend)
    status_names = _validate_status(status)
    base_keys = set(themes['dark'])
    for mode, theme in themes.items():
        _validate_single_theme(config, mode, theme, base_keys, status_names)
    _validate_sensitive_templates(config['sensitive_templates'], themes)
    _validate_social_links(config['social_links'], svgs)
    _validate_seo(config.get('seo'))
    return config


def load_config(path=CONFIG_PATH):
    return validate_config(json.loads(Path(path).read_text(encoding='utf-8-sig'),object_pairs_hook=unique_object))


SVGS = load_svgs()
CONFIG = load_config()
SITE_URL = CONFIG['site']['url']
BANNER_PATH = CONFIG['site']['banner']
RESOURCE_PATHS = CONFIG['resources']
BANNER_URL = SITE_URL + '/' + BANNER_PATH
STATUS_GROUPS = CONFIG['status']['groups']
SYS_TAGS = frozenset(tag for group in STATUS_GROUPS for tag in group)
EXPIRABLE_TAGS = frozenset(CONFIG['status']['expirable_tags'])
TAG_EXPIRE_DAYS = CONFIG['status']['expire_days']
METADATA_FLAG_TAGS = tuple(tag.lower() for tag in CONFIG['status']['metadata_flag_tags'])


def config_for_projects(projects_dir):
    """Custom Tracker roots may contain their own shared configuration."""
    path = Path(projects_dir).resolve().parent / 'tools/config/site_config.json'
    return load_config(path) if path.is_file() else CONFIG


def js_json(value):
    return json.dumps(value,ensure_ascii=False,indent=4,allow_nan=False)


def render_js_config(config, version, ci=False):
    site = config['site']; status = config['status']
    links = []
    for item in config['social_links']:
        item = dict(item)
        if item.pop('copy_site_url',False):
            item['copyUrl'] = site['url'] + '/'
        links.append(item)
    fields = {'VERSION':version,'DEFAULT_THEME':site['default_theme'],
              'THEMES':list(config['themes'].keys()),'THEME_META':build_theme_meta(config),
              **config['frontend'],
              'TAG_EXPIRE_DAYS':status['expire_days'],'EXPIRABLE_TAGS':status['expirable_tags'],
              'STATUS_FLAG_KEYS':['is_'+tag.lower() for tag in status['metadata_flag_tags']], 'SOCIAL_LINKS':links,
              'RESOURCES':config['resources'], 'LEGACY_HASH_KEYS':LEGACY_HASH_KEYS}
    if ci:
        fields['DEBUG_FETCH_DELAY'] = 0
    # Keep unquoted VERSION first for release validation and version tools.
    return 'const CONFIG = {\n' + ',\n'.join(f'    {key}: '+js_json(value).replace('\n','\n    ') for key,value in fields.items()) + '\n};'


def render_theme(config, mode):
    theme = config['themes'][mode]
    stroke = resolve_value(theme['--error-color'],theme)[1:]
    return f'[data-theme="{mode}"] {{\n' + '\n'.join(f'    {key}: {value.replace("@error-color-hex@",stroke)};' for key,value in theme.items()) + '\n}'


def render_themes(config):
    return '\n\n'.join(render_theme(config, mode) for mode in config['themes'])


def build_theme_meta(config):
    icons = config.get('theme_icons') if isinstance(config.get('theme_icons'), dict) else {}
    out = {}
    for mode, theme in config['themes'].items():
        meta = {
            'bg': resolve_value(theme['--bg'], theme),
            'scheme': theme['color-scheme'],
        }
        icon_val = str(icons.get(mode) or '').strip()
        if icon_val:
            meta['icon'] = icon_val
        out[mode] = meta
    return out


def render_prepaint_map(config):
    return f'      var THEME_MAP = {json.dumps(build_theme_meta(config), ensure_ascii=False)};'


def extract_js_version(js):
    m = VERSION.search(js)
    if not m:
        m = re.search(r'\bVERSION\s*:\s*("[^"\n]+")', js)
    if not m:
        raise ValueError('Missing CONFIG.VERSION')
    return json.loads(m[1])


def render_global_svgs(svgs):
    return 'const GLOBAL_SVGS = ' + js_json(svgs) + ';'


def render_palette(config):
    status = config['status']
    return '\n'.join(f'[data-status="{tag}"] {{ --s-color: {tag_definition(config,tag)["color"]}; --s-shadow: {tag_definition(config,tag)["shadow"]}; }}' for tag in [*status['tags'],*status['color_aliases']])


def replace_region(text, name, replacement, css=False):
    begin,end = ((f'/* BEGIN GENERATED {name} */',f'/* END GENERATED {name} */') if css else (f'// BEGIN GENERATED {name}',f'// END GENERATED {name}'))
    if text.count(begin) != 1 or text.count(end) != 1 or text.index(begin) >= text.index(end):
        raise ValueError(f'Missing or duplicate generated markers: {name}')
    start = text.index(begin)+len(begin)
    return text[:start]+'\n'+replacement+'\n'+text[text.index(end):]


def minify_js_css(root=ROOT_DIR, *, js_text=None, css_text=None, hash_memo=None, strict=False):
    """統一壓縮 main.js / style.css 至 main.min.js / style.min.css，回傳 (written, notes, stats)。"""
    root = Path(root)
    memos = (hash_memo,) if hash_memo is not None else ()
    written = []
    notes = []
    stats = {}
    if js_text is not None:
        try:
            import rjsmin  # type: ignore
            min_js = rjsmin.jsmin(js_text)
            atomic_write(root / 'main.min.js', min_js, *memos)
            written.append('main.min.js')
            stats['main.min.js'] = (len(js_text), len(min_js))
        except Exception as exc:
            if strict:
                raise
            notes.append(f'未更新 main.min.js（{exc}）')
    if css_text is not None:
        try:
            import rcssmin  # type: ignore
            min_css = rcssmin.cssmin(css_text)
            atomic_write(root / 'style.min.css', min_css, *memos)
            written.append('style.min.css')
            stats['style.min.css'] = (len(css_text), len(min_css))
        except Exception as exc:
            if strict:
                raise
            notes.append(f'未更新 style.min.css（{exc}）')
    return written, notes, stats


def minify_assets(root=ROOT_DIR, *, js_text=None, css_text=None):
    """同步壓縮 main.js / style.css 至 main.min.js / style.min.css（未安裝壓縮套件時回傳提示而不中斷）。"""
    written, notes, _ = minify_js_css(root, js_text=js_text, css_text=css_text, strict=False)
    return written, notes


def inject(root=ROOT_DIR, *, version=None, ci=False, check=False, config=None, svgs=None, minify=True):
    root = Path(root)
    if svgs is None:
        root_svgs_path = root / 'tools' / 'config' / 'svgs.json'
        svgs = load_svgs(root_svgs_path) if root_svgs_path.is_file() else SVGS
    else:
        svgs = validate_svgs(svgs)
    config = CONFIG if config is None else validate_config(config, svgs=svgs)
    from tools.build.bundle_frontend import JS_CONFIG_MODULE, JS_SRC_REL, assemble_js, has_js_modules
    jp, cp = root / 'main.js', root / 'style.css'
    modular_js = has_js_modules(root)
    cfg_jp = (root / JS_SRC_REL / JS_CONFIG_MODULE) if modular_js else jp
    cfg_js = cfg_jp.read_text(encoding='utf-8')
    main_js_old = jp.read_text(encoding='utf-8') if jp.is_file() else ''
    css = cp.read_text(encoding='utf-8')
    if version is None:
        version = extract_js_version(cfg_js)
    if not isinstance(version, str) or not version or any(c.isspace() or c in '<>"\'&\\' for c in version):
        raise ValueError('Invalid system version')
    generated_cfg_js = replace_region(cfg_js, 'SITE CONFIG', render_js_config(config, version, ci))
    generated_cfg_js = replace_region(
        generated_cfg_js,
        'SENSITIVE TEMPLATES',
        'window.SENSITIVE_TEMPLATES = ' + js_json(config['sensitive_templates']) + ';',
    )
    generated_cfg_js = replace_region(
        generated_cfg_js,
        'STATUS GROUPS',
        'window.STATUS_LIST = ' + js_json(config['status']['groups']) + ';',
    )
    if svgs is not None and '// BEGIN GENERATED GLOBAL SVGS' in generated_cfg_js:
        generated_cfg_js = replace_region(generated_cfg_js, 'GLOBAL SVGS', render_global_svgs(svgs))
    generated_js = assemble_js(root, overrides={JS_CONFIG_MODULE: generated_cfg_js}) if modular_js else generated_cfg_js
    generated_css = replace_region(css, 'THEMES', render_themes(config), True)
    generated_css = replace_region(generated_css, 'STATUS PALETTE', render_palette(config), True)
    targets = (
        [(cfg_jp, cfg_js, generated_cfg_js), (jp, main_js_old, generated_js), (cp, css, generated_css)]
        if modular_js
        else [(jp, cfg_js, generated_js), (cp, css, generated_css)]
    )
    for html_name in ('index_local.html', '404.html'):
        hp = root / html_name
        if hp.is_file():
            html = hp.read_text(encoding='utf-8')
            if '// BEGIN GENERATED THEME PREPAINT' in html:
                generated_html = replace_region(html, 'THEME PREPAINT', render_prepaint_map(config))
                generated_html = re.sub(
                    r'(<html\b[^>]*\bdata-theme=")[^"]*(")',
                    lambda m: m.group(1) + config['site']['default_theme'] + m.group(2),
                    generated_html,
                    count=1,
                )
                targets.append((hp, html, generated_html))
    changes = [(p, new) for p, old, new in targets if new != old]
    if check:
        if changes:
            raise ValueError('Stale generated configuration: ' + ', '.join(p.name for p, _ in changes))
        return []
    for p, new in changes:
        atomic_write(p, new)
    changed_names = [p.name for p, _ in changes]
    if minify and changes:
        written_min, notes = minify_assets(
            root,
            js_text=generated_js if 'main.js' in changed_names else None,
            css_text=generated_css if 'style.css' in changed_names else None,
        )
        changed_names.extend(written_min)
        if notes:
            from tools.common.cout import cout
            for note in notes:
                cout.warn(note)
    return changed_names


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Check generated configuration without modifying files')
    parser.add_argument('--no-minify', action='store_true', help='Skip automatic minification of main.min.js / style.min.css')
    args = parser.parse_args(argv)
    from tools.common.cout import cout
    try:
        with file_lock(ROOT_DIR/'tools/.cache/site_build.lock'):
            changed = inject(check=args.check, minify=not args.no_minify)
    except Exception as exc:
        cout.error(f'設定檢查或注入失敗：{exc}')
        return 1
    if changed:
        cout.success('已同步更新設定區塊：' + ', '.join(changed))
    else:
        cout.skip('main.js、style.css、index_local.html 與 404.html 設定區塊已是最新，無須更新。', indent=0)
    return 0


if __name__=='__main__':
    raise SystemExit(main())