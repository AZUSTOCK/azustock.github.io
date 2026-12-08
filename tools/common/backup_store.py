"""統一設定與前端介面備份快照儲存庫（供 site_config_editor 與 ui_studio 共用）。"""
from datetime import datetime, timezone
import difflib
import json
from pathlib import Path

from tools.common.build_cache import atomic_write

MAX_BACKUPS = 30


def build_unified_diff(old_text: str, new_text: str, label: str = 'tools/config/site_config.json') -> str:
    """產生標準 Unified Diff 字串。"""
    lines = list(difflib.unified_diff(
        old_text.splitlines(keepends=True),
        new_text.splitlines(keepends=True),
        fromfile=f'a/{label}',
        tofile=f'b/{label}',
        n=3,
    ))
    return ''.join(lines)


class BackupStore:
    """管理共用的 snapshot_*.json 備份快照，並向下相容讀取舊版 site_config_*.json。"""

    def __init__(self, backup_dir: Path, *, max_backups: int = MAX_BACKUPS):
        self.backup_dir = Path(backup_dir)
        self.max_backups = max_backups

    def _iter_backup_files(self) -> list[Path]:
        if not self.backup_dir.is_dir():
            return []
        files = [
            *self.backup_dir.glob('snapshot_*.json'),
            *self.backup_dir.glob('site_config_*.json'),
        ]
        # 依檔名時間戳／修改時間由新到舊排序
        files.sort(key=lambda p: (p.stat().st_mtime, p.name), reverse=True)
        return files

    def list_backups(self) -> list[dict]:
        items = []
        for path in self._iter_backup_files()[:self.max_backups]:
            stat = path.stat()
            source = 'legacy_site_config' if path.name.startswith('site_config_') else 'snapshot'
            if source == 'snapshot':
                try:
                    meta = json.loads(path.read_text(encoding='utf-8'))
                    if isinstance(meta, dict) and meta.get('source'):
                        source = str(meta['source'])
                except (OSError, ValueError):
                    pass
            items.append({
                'name': path.name,
                'size': stat.st_size,
                'modified_at': datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
                'source': source,
            })
        return items

    def write_snapshot(
        self,
        *,
        site_config: str,
        source: str = 'ui_studio',
        svgs_json: str = '',
        style_css: str = '',
        index_local_html: str = '',
        main_js: str = '',
        src_js_config: str = '',
        src_js_modules: dict[str, str] | None = None,
    ) -> str:
        self.backup_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime('%Y%m%d_%H%M%S_%f')[:-3]
        path = self.backup_dir / f'snapshot_{stamp}.json'
        payload = json.dumps({
            'schema_version': 2,
            'source': source,
            'created_at': datetime.now(tz=timezone.utc).isoformat(),
            'site_config': site_config,
            'svgs_json': svgs_json,
            'style_css': style_css,
            'index_local_html': index_local_html,
            'main_js': main_js,
            'src_js_config': src_js_config,
            'src_js_modules': dict(src_js_modules) if src_js_modules else {},
        }, ensure_ascii=False)
        atomic_write(path, payload)
        for old in self._iter_backup_files()[self.max_backups:]:
            try:
                old.unlink()
            except OSError:
                pass
        return path.name

    def capture_workspace(self, root: Path, *, source: str, config_path: Path | None = None) -> str:
        """從目前工作區擷取完整設定與前端快照並寫入共用備份資料夾。"""
        root = Path(root)
        cfg_p = Path(config_path) if config_path else (root / 'tools' / 'config' / 'site_config.json')
        svgs_p = root / 'tools' / 'config' / 'svgs.json'
        css_p = root / 'style.css'
        html_p = root / 'index_local.html'
        js_p = root / 'main.js'
        src_cfg_p = root / 'src' / 'js' / '01_config.js'
        return self.write_snapshot(
            site_config=cfg_p.read_text(encoding='utf-8-sig') if cfg_p.is_file() else '',
            source=source,
            svgs_json=svgs_p.read_text(encoding='utf-8-sig') if svgs_p.is_file() else '',
            style_css=css_p.read_text(encoding='utf-8') if css_p.is_file() else '',
            index_local_html=html_p.read_text(encoding='utf-8') if html_p.is_file() else '',
            main_js=js_p.read_text(encoding='utf-8') if js_p.is_file() else '',
            src_js_config=src_cfg_p.read_text(encoding='utf-8') if src_cfg_p.is_file() else '',
        )

    def load_snapshot(self, name: str) -> tuple[Path, dict]:
        """安全載入指定備份；同時相容新版 snapshot_*.json 與舊版 site_config_*.json。"""
        clean = Path(str(name or '')).name
        if not clean:
            raise ValueError('找不到指定的備份檔案。')
        target = (self.backup_dir / clean).resolve()
        if target.parent != self.backup_dir.resolve() or not target.is_file():
            raise ValueError('找不到指定的備份檔案。')
        raw = target.read_text(encoding='utf-8-sig')
        if target.name.startswith('site_config_'):
            return target, {
                'schema_version': 1,
                'source': 'legacy_site_config',
                'site_config': raw,
                'svgs_json': '',
                'style_css': '',
                'index_local_html': '',
                'main_js': '',
                'src_js_config': '',
            }
        data = json.loads(raw)
        if not isinstance(data, dict) or 'site_config' not in data:
            raise ValueError('備份快照格式不正確。')
        return target, data
