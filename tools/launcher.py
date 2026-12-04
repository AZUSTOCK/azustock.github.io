"""Azustock Tools Hub：統一本機網頁控制台，整合所有網頁工具與建置／測試指令（stdlib only）。"""
import argparse
import atexit
from http.server import ThreadingHTTPServer
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
from urllib.parse import parse_qs, urlsplit
import webbrowser

HERE = Path(__file__).resolve().parent
if not __package__:
    sys.path.insert(0, str(HERE.parent))

from tools.common.cout import cout
from tools.common.paths import ROOT_DIR
from tools.common.web_server import CLI_TASK_WATCH_PATHS, LocalToolHandler, attach_auto_close, get_cached_tool_version, list_guide_docs, read_guide_doc, resolve_all_tool_versions, resolve_tool_version

URL_RE = re.compile(r'https?://(?:127\.0\.0\.1|localhost):\d+/?')

WEB_TOOLS = [
    {
        'id': 'ui_studio',
        'num': '1',
        'name': 'UI Live Studio',
        'desc': '多主題調色、Motion 貝茲曲線、視覺滑桿、圖示庫（svgs.json）、靜態 UI 積木與 Ctrl+Z 復原',
        'module': 'tools.ui_studio.ui_studio',
        'base_args': [],
        'supports_port_and_no_open': True,
        'tag': '視覺調校',
    },
    {
        'id': 'config_editor',
        'num': '2',
        'name': 'Site Config & Debug Console',
        'desc': '編輯 site_config.json、社群連結、狀態色票、敏感模板，以及 7 項本機除錯開關',
        'module': 'tools.config.site_config_editor',
        'base_args': [],
        'supports_port_and_no_open': True,
        'tag': '核心設定',
    },
    {
        'id': 'tracker',
        'num': '3',
        'name': 'Tracker 管理系統',
        'desc': '管理金鑰、版號、敏感標記、狀態標籤、隱藏與置頂狀態',
        'module': 'tools.tracker.tracker',
        'base_args': ['--web'],
        'supports_port_and_no_open': True,
        'fallback_port': 8766,
        'tag': '內容追蹤',
    },
    {
        'id': 'check_exif',
        'num': '4',
        'name': 'EXIF Inspector',
        'desc': '檢查與驗證專案圖片的 EXIF 與版權保護資訊',
        'module': 'tools.check_exif.check_exif',
        'base_args': ['--web'],
        'supports_port_and_no_open': True,
        'tag': '媒體檢查',
    },
    {
        'id': 'content_studio',
        'num': '5',
        'name': 'Content Studio',
        'desc': '文章與專案視覺化管理、封面縮圖挑選、Key/Tag 整合、真實 style.css 預覽與差異確認存檔',
        'module': 'tools.content_studio.content_studio',
        'base_args': [],
        'supports_port_and_no_open': True,
        'tag': '圖文管理',
    },
    {
        'id': 'text_inspector',
        'num': '6',
        'name': 'Text & Encoding Inspector',
        'desc': '掃描主站 Markdown／JSON／程式碼的 NUL 位元組、UTF-16 混碼、亂碼與 BOM，支援備份後安全修復',
        'module': 'tools.text_inspector',
        'base_args': [],
        'supports_port_and_no_open': True,
        'tag': '編碼檢查',
    },
]

CLI_TASKS = {
    'site_config': {
        'num': '7',
        'name': '同步設定與圖示注入',
        'desc': '驗證 site_config.json / svgs.json 並同步注入 main.js、style.css、index_local.html 與 .min',
        'cmd': [sys.executable, '-u', '-m', 'tools.config.site_config'],
    },
    'build': {
        'num': '8',
        'name': '執行全站建置（略過 GitHub API）',
        'desc': '執行 generate_projects.py --skip-github（離線快速建置與壓縮）',
        'cmd': [sys.executable, '-u', 'generate_projects.py', '--skip-github'],
    },
    'test': {
        'num': '9',
        'name': '執行 Python 單元測試',
        'desc': '執行 tools/tests 單元測試並以 cout / azucout 輸出分模組統計報表',
        'cmd': [sys.executable, '-u', '-m', 'tools.tests.run_tests'],
    },
    'prepare': {
        'num': '10',
        'name': '公開站點驗證（不產出暫存目錄）',
        'desc': '執行 tools.deployment.prepare_public_site --no-stage 驗證發布完整性與排除規則（不建立 .gh-pages-temp）',
        'cmd': [sys.executable, '-u', '-m', 'tools.deployment.prepare_public_site', '--no-stage'],
    },
}

CLI_SHORTCUTS = {
    'ui': 'ui_studio',
    'studio': 'ui_studio',
    'config': 'config_editor',
    'tracker': 'tracker',
    'exif': 'check_exif',
    'content': 'content_studio',
    'cms': 'content_studio',
    'text': 'text_inspector',
    'lint': 'text_inspector',
}

MAX_TASK_OUTPUT_CHARS = 200_000


def _child_env() -> dict:
    """Force UTF-8 and unbuffered stdio for all child Python processes (fixes Windows cp950 pipe errors)."""
    env = os.environ.copy()
    env['PYTHONUTF8'] = '1'
    env['AZUSTOCK_NO_BROWSER'] = '1'
    env['PYTHONIOENCODING'] = 'utf-8:replace'
    env['PYTHONUNBUFFERED'] = '1'
    return env


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(('127.0.0.1', 0))
        return int(s.getsockname()[1])


def _probe_help_flags(module: str, root: Path) -> set:
    try:
        out = subprocess.check_output(
            [sys.executable, '-m', module, '--help'],
            cwd=str(root),
            env=_child_env(),
            stderr=subprocess.STDOUT,
            text=True,
            encoding='utf-8',
            errors='replace',
            timeout=6,
        )
        flags = set()
        if '--no-open' in out:
            flags.add('--no-open')
        if '--port' in out:
            flags.add('--port')
        return flags
    except Exception:
        return set()


class LauncherManager:
    def __init__(self, root: Path = ROOT_DIR, *, warmup: bool = True):
        self.root = Path(root).resolve()
        self.token = secrets.token_hex(24)
        self.lock = threading.RLock()
        self.procs = {}  # tool_id -> {'proc': Popen, 'url': str, 'logs': list[str]}
        self.task_states = {
            tid: {
                'id': tid,
                'num': spec['num'],
                'name': spec['name'],
                'desc': spec['desc'],
                'status': 'idle',      # idle | running | ok | failed | stopped
                'returncode': None,
                'elapsed': 0.0,
                'started_at': '',
                'started_mono': 0.0,
                'output': '',
                'proc': None,
            }
            for tid, spec in CLI_TASKS.items()
        }
        self._tool_map = {t['id']: t for t in WEB_TOOLS}
        self._help_cache = {}
        if warmup:
            threading.Thread(target=self._warmup_versions, daemon=True).start()
        atexit.register(self.stop_all)

    def _warmup_versions(self):
        try:
            resolve_all_tool_versions(self.root)
            for tid, paths in self._TASK_WATCH_PATHS.items():
                resolve_tool_version(tid, self.root, watch_paths=paths)
            guide_dir = self.root / 'guide'
            if guide_dir.is_dir():
                for p in guide_dir.iterdir():
                    if p.is_file() and p.suffix.lower() == '.md':
                        resolve_tool_version(f'guide:{p.name}', self.root, watch_paths=(f'guide/{p.name}',))
        except Exception:
            pass

    def _module_exists(self, module: str) -> bool:
        rel = Path(*module.split('.'))
        return (self.root / rel.with_suffix('.py')).is_file() or (self.root / rel / '__init__.py').is_file()

    def _is_alive(self, tool_id: str) -> bool:
        entry = self.procs.get(tool_id)
        return bool(entry and entry['proc'].poll() is None)

    _TASK_WATCH_PATHS = CLI_TASK_WATCH_PATHS

    def _serialize_task(self, task_id: str, *, include_output: bool = False, include_versions: bool = True) -> dict:
        st = self.task_states[task_id]
        elapsed = (
            round(time.perf_counter() - st['started_mono'], 2)
            if st['status'] == 'running' and st['started_mono']
            else st['elapsed']
        )
        out = {
            'id': st['id'],
            'num': st['num'],
            'name': st['name'],
            'desc': st['desc'],
            'status': st['status'],
            'running': st['status'] == 'running',
            'ok': st['status'] == 'ok',
            'returncode': st['returncode'],
            'version_info': (resolve_tool_version(task_id, self.root, watch_paths=self._TASK_WATCH_PATHS.get(task_id)) if include_versions else get_cached_tool_version(task_id, self.root, watch_paths=self._TASK_WATCH_PATHS.get(task_id))),
            'elapsed': elapsed,
            'started_at': st['started_at'],
            'has_output': bool(st['output']),
        }
        if include_output:
            out['output'] = st['output']
        return out

    def get_status(self, *, include_versions: bool = False) -> dict:
        with self.lock:
            tools_out = []
            for t in WEB_TOOLS:
                tid = t['id']
                running = self._is_alive(tid)
                url = self.procs[tid]['url'] if running else ''
                vinfo = resolve_tool_version(tid, self.root) if include_versions else get_cached_tool_version(tid, self.root)
                tools_out.append({
                    'id': tid,
                    'num': t['num'],
                    'name': t['name'],
                    'desc': t['desc'],
                    'tag': t['tag'],
                    'available': self._module_exists(t['module']),
                    'running': running,
                    'url': url,
                    'version_info': vinfo,
                })
            tasks_out = [self._serialize_task(k, include_output=False, include_versions=include_versions) for k in CLI_TASKS]
            hub_ver = resolve_tool_version('hub', self.root) if include_versions else get_cached_tool_version('hub', self.root)
            return {
                'token': self.token,
                'root': str(self.root),
                'tools': tools_out,
                'tasks': tasks_out,
                'guides': list_guide_docs(self.root, include_versions=include_versions),
                'hub_version': hub_ver,
            }

    def get_all_versions(self) -> dict:
        tools_ver = {t['id']: resolve_tool_version(t['id'], self.root) for t in WEB_TOOLS}
        tasks_ver = {
            tid: resolve_tool_version(tid, self.root, watch_paths=self._TASK_WATCH_PATHS.get(tid))
            for tid in CLI_TASKS
        }
        guides_list = list_guide_docs(self.root, include_versions=True)
        guides_ver = {g['file']: g['version_info'] for g in guides_list}
        return {
            'hub_version': resolve_tool_version('hub', self.root),
            'tools': tools_ver,
            'tasks': tasks_ver,
            'guides': guides_ver,
        }

    def list_guides(self) -> list:
        return list_guide_docs(self.root)

    def get_guide(self, filename: str) -> dict:
        return read_guide_doc(self.root, filename)

    def get_task_status(self, task_id: str) -> dict:
        if task_id not in self.task_states:
            raise ValueError(f'未知的指令任務：{task_id}')
        with self.lock:
            return self._serialize_task(task_id, include_output=True)

    def clear_task_output(self, task_id: str) -> dict:
        if task_id not in self.task_states:
            raise ValueError(f'未知的指令任務：{task_id}')
        with self.lock:
            st = self.task_states[task_id]
            if st['status'] != 'running':
                st['status'] = 'idle'
                st['returncode'] = None
                st['elapsed'] = 0.0
                st['started_at'] = ''
            st['output'] = ''
            return self._serialize_task(task_id, include_output=True)

    def start_tool(self, tool_id: str) -> dict:
        if tool_id not in self._tool_map:
            raise ValueError(f'未知的工具：{tool_id}')
        tool = self._tool_map[tool_id]
        if not self._module_exists(tool['module']):
            raise FileNotFoundError(f"找不到工具模組：{tool['module']}")

        with self.lock:
            if self._is_alive(tool_id) and self.procs[tool_id].get('url'):
                return {'id': tool_id, 'running': True, 'url': self.procs[tool_id]['url']}

            chosen_port = None
            mod_args = list(tool['base_args'])
            if tool.get('supports_port_and_no_open'):
                chosen_port = _find_free_port()
                mod_args.extend(['--port', str(chosen_port), '--no-open'])
            else:
                flags = self._help_cache.get(tool_id)
                if flags is None:
                    flags = _probe_help_flags(tool['module'], self.root)
                    self._help_cache[tool_id] = flags
                if '--port' in flags:
                    chosen_port = _find_free_port()
                    mod_args.extend(['--port', str(chosen_port)])
                if '--no-open' in flags:
                    mod_args.append('--no-open')

            # Child tools share tools.common.web_server (native --port/--no-open and localhost iframe CSP).
            cmd = [sys.executable, '-u', '-m', tool['module'], *mod_args]

            proc = subprocess.Popen(
                cmd,
                cwd=str(self.root),
                env=_child_env(),
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding='utf-8',
                errors='replace',
                bufsize=1,
            )
            entry = {'proc': proc, 'url': f'http://127.0.0.1:{chosen_port}/' if chosen_port else '', 'logs': []}
            self.procs[tool_id] = entry

            url_event = threading.Event()

            def _reader():
                assert proc.stdout is not None
                for line in proc.stdout:
                    clean = line.rstrip('\r\n')
                    entry['logs'].append(clean)
                    if len(entry['logs']) > 200:
                        entry['logs'] = entry['logs'][-200:]
                    if not url_event.is_set():
                        m = URL_RE.search(clean)
                        if m:
                            found_url = m.group(0)
                            if not found_url.endswith('/'):
                                found_url += '/'
                            entry['url'] = found_url
                            url_event.set()
                url_event.set()

            threading.Thread(target=_reader, daemon=True).start()

        deadline = time.monotonic() + 8.0
        while time.monotonic() < deadline:
            if proc.poll() is not None:
                err_tail = '\n'.join(entry['logs'][-10:])
                raise RuntimeError(f"{tool['name']} 啟動失敗（結束碼 {proc.returncode}）：\n{err_tail}")
            if entry['url']:
                parsed = urlsplit(entry['url'])
                try:
                    with socket.create_connection((parsed.hostname or '127.0.0.1', parsed.port or 80), timeout=0.3):
                        return {'id': tool_id, 'running': True, 'url': entry['url']}
                except OSError:
                    pass
            elif tool.get('fallback_port'):
                try:
                    with socket.create_connection(('127.0.0.1', tool['fallback_port']), timeout=0.25):
                        entry['url'] = f"http://127.0.0.1:{tool['fallback_port']}/"
                        return {'id': tool_id, 'running': True, 'url': entry['url']}
                except OSError:
                    pass
            time.sleep(0.15)

        if entry['url']:
            return {'id': tool_id, 'running': True, 'url': entry['url']}
        raise RuntimeError(f"{tool['name']} 啟動逾時，未偵測到本機監聽網址。")

    def stop_tool(self, tool_id: str) -> dict:
        with self.lock:
            entry = self.procs.pop(tool_id, None)
            if entry and entry['proc'].poll() is None:
                entry['proc'].terminate()
                try:
                    entry['proc'].wait(timeout=3)
                except subprocess.TimeoutExpired:
                    entry['proc'].kill()
            return {'id': tool_id, 'running': False}

    def start_cli_task(self, task_id: str) -> dict:
        if task_id not in CLI_TASKS:
            raise ValueError(f'未知的指令任務：{task_id}')
        spec = CLI_TASKS[task_id]
        with self.lock:
            st = self.task_states[task_id]
            if st['status'] == 'running' and st['proc'] is not None and st['proc'].poll() is None:
                return self._serialize_task(task_id, include_output=True)

            proc = subprocess.Popen(
                spec['cmd'],
                cwd=str(self.root),
                env=_child_env(),
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding='utf-8',
                errors='replace',
                bufsize=1,
            )
            st['status'] = 'running'
            st['returncode'] = None
            st['elapsed'] = 0.0
            st['started_at'] = time.strftime('%H:%M:%S')
            st['started_mono'] = time.perf_counter()
            st['output'] = ''
            st['proc'] = proc

        def _stream():
            assert proc.stdout is not None
            try:
                for line in proc.stdout:
                    with self.lock:
                        if st['proc'] is not proc:
                            return
                        st['output'] += line
                        if len(st['output']) > MAX_TASK_OUTPUT_CHARS:
                            st['output'] = '...(略過較早輸出)...\n' + st['output'][-MAX_TASK_OUTPUT_CHARS:]
            finally:
                rc = proc.wait()
                with self.lock:
                    if st['proc'] is proc:
                        st['elapsed'] = round(time.perf_counter() - st['started_mono'], 2)
                        st['returncode'] = rc
                        if st['status'] != 'stopped':
                            st['status'] = 'ok' if rc == 0 else 'failed'
                        st['proc'] = None

        threading.Thread(target=_stream, daemon=True).start()
        with self.lock:
            return self._serialize_task(task_id, include_output=True)

    def stop_cli_task(self, task_id: str) -> dict:
        if task_id not in self.task_states:
            raise ValueError(f'未知的指令任務：{task_id}')
        with self.lock:
            st = self.task_states[task_id]
            proc = st.get('proc')
            if proc is not None and proc.poll() is None:
                st['status'] = 'stopped'
                proc.terminate()
                try:
                    proc.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    proc.kill()
                st['elapsed'] = round(time.perf_counter() - st['started_mono'], 2)
                st['returncode'] = proc.returncode
                st['output'] += '\n[已手動停止執行]\n'
                st['proc'] = None
            return self._serialize_task(task_id, include_output=True)

    def stop_all(self):
        with self.lock:
            for tid in list(self.procs.keys()):
                self.stop_tool(tid)
            for tid in list(self.task_states.keys()):
                proc = self.task_states[tid].get('proc')
                if proc is not None and proc.poll() is None:
                    try:
                        proc.terminate()
                        proc.wait(timeout=2)
                    except Exception:
                        try:
                            proc.kill()
                        except Exception:
                            pass
                    self.task_states[tid]['proc'] = None


def create_handler(manager: LauncherManager, html_path: Path):
    class LauncherHandler(LocalToolHandler):
        def _read_json(self) -> dict:
            return self._read_json_body(
                token_header='X-Hub-Token',
                expected_token=manager.token,
            )

        def do_GET(self):
            parsed = urlsplit(self.path)
            path = parsed.path
            try:
                if path in ('/', '/index.html'):
                    self._send_html(html_path.read_bytes())
                elif path == '/api/status':
                    qs = parse_qs(parsed.query)
                    inc_ver = (qs.get('versions') or ['0'])[0] == '1'
                    self._send_json(200, manager.get_status(include_versions=inc_ver))
                elif path == '/api/versions':
                    self._send_json(200, manager.get_all_versions())
                elif path == '/api/task-status':
                    qs = parse_qs(parsed.query)
                    tid = (qs.get('id') or [''])[0]
                    self._send_json(200, manager.get_task_status(tid))
                elif path == '/api/guide':
                    qs = parse_qs(parsed.query)
                    fname = (qs.get('file') or [''])[0]
                    self._send_json(200, manager.get_guide(fname))
                elif path == '/favicon.ico':
                    self.send_response(204)
                    self.end_headers()
                else:
                    self._send_json(404, {'error': 'Not Found'})
            except FileNotFoundError as exc:
                self._send_json(404, {'error': str(exc)})
            except ValueError as exc:
                self._send_json(400, {'error': str(exc)})
            except Exception as exc:
                self._send_json(500, {'error': str(exc)})

        def do_POST(self):
            path = urlsplit(self.path).path
            try:
                body = self._read_json()
                if path == '/api/start':
                    self._send_json(200, manager.start_tool(str(body.get('id') or '')))
                elif path == '/api/stop':
                    self._send_json(200, manager.stop_tool(str(body.get('id') or '')))
                elif path == '/api/run-task':
                    self._send_json(200, manager.start_cli_task(str(body.get('id') or '')))
                elif path == '/api/stop-task':
                    self._send_json(200, manager.stop_cli_task(str(body.get('id') or '')))
                elif path == '/api/clear-task':
                    self._send_json(200, manager.clear_task_output(str(body.get('id') or '')))
                else:
                    self._send_json(404, {'error': 'Not Found'})
            except PermissionError as exc:
                self._send_json(403, {'error': str(exc)})
            except FileNotFoundError as exc:
                self._send_json(404, {'error': str(exc)})
            except ValueError as exc:
                self._send_json(400, {'error': str(exc)})
            except Exception as exc:
                self._send_json(500, {'error': str(exc)})

    return LauncherHandler


def serve(root: Path = ROOT_DIR, *, port: int = 0, open_browser: bool = True, initial_tool: str = ''):
    manager = LauncherManager(root=root)
    html_path = HERE / 'launcher.html'
    if not html_path.is_file():
        raise FileNotFoundError(f'找不到啟動頁介面：{html_path}')
    server = ThreadingHTTPServer(('127.0.0.1', port), create_handler(manager, html_path))
    server._azu_tool_id = 'hub'
    server._azu_root_dir = manager.root
    actual_port = server.server_address[1]
    query = f'?tool={initial_tool}' if initial_tool else ''
    url = f'http://127.0.0.1:{actual_port}/{query}'
    cout.stage('Azustock Tools Hub', f'本機工具中心已啟動：{url}', icon_key='rocket')
    cout.info(f'專案目錄：{manager.root}', icon_key='folder')
    cout.info('關閉此視窗或按 Ctrl+C 將自動停止所有已啟動的子工具服務。')
    if open_browser and os.environ.get('AZUSTOCK_NO_BROWSER') != '1':
        attach_auto_close(server)
        _t = threading.Timer(0.3, lambda: webbrowser.open(url))
        _t.daemon = True
        _t.start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        cout.info('正在停止所有子工具並結束服務...', icon_key='clean')
    finally:
        manager.stop_all()
        server.server_close()


def main(argv=None):
    parser = argparse.ArgumentParser(description='Azustock 統一本機工具中心（網頁選單入口）')
    parser.add_argument('shortcut', nargs='?', default='', help='可選捷徑：ui / config / tracker / exif')
    parser.add_argument('--port', type=int, default=0, help='監聽埠號（預設 0 自動選擇空埠）')
    parser.add_argument('--no-open', action='store_true', help='啟動後不自動開啟瀏覽器')
    args = parser.parse_args(argv)
    initial = CLI_SHORTCUTS.get(args.shortcut.lower(), '') if args.shortcut else ''
    serve(port=args.port, open_browser=not args.no_open, initial_tool=initial)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
