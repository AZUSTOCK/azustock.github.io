# 主站工具建置與 `azu-workflows` 版本嫁接指南

本文件說明主站（`azustock.github.io`）如何透過 `tools/common/version_bridge.py` 嫁接 `azu-workflows` 的通用版本控制與快照引擎，以及日後新增本機工具的標準設定步驟。

## 1. 版本控制嫁接架構（三段自動降級）

主站 `tools/common/web_server.py` 已接線至 `tools/common/version_bridge.py`：
1. **本機有 `azu-workflows`（環境變數 `AZU_WORKFLOWS_DIR` 或同層 `../azu-workflows`／`../azu-workflow`）**：直接呼叫 `version_engine.resolve_project_versions(ROOT, use_cache=True)` 與 `sync_version_snapshot_for_build(ROOT)`，版本規則、中文路徑處理、排除清單（`exclude_paths`）與封存目錄統一由 `azu-workflows` 管理。
2. **無 `azu-workflows` 但有 `.git`**：自動降級回主站內建 Git 版本計算（已補齊 `-c core.quotepath=false` 與 UTF-8）。
3. **無 `.git`（外部使用者 Download ZIP）**：自動讀取 `tools/tool_versions.json` 靜態快照還原各工具獨立版號。

## 2. Tools Hub 免重載切換

`tools/launcher.html` 已升級為 **Keep-Alive 多 iframe**（`#tool-frames`）：
- 首次點擊工具卡片時啟動子行程並顯示載入遮罩，載入完成後淡出。
- 在已開啟的工具之間切換時直接切換顯示層，**完全不重載頁面**，保留未存檔表單與捲動位置。
- 點擊「停止此工具」或快捷列 `×` 才會結束子行程並釋放該 iframe。

## 3. 新增一個主站本機工具的 4 步標準設定

1. **建立工具模組（`tools/<tool_id>/`）**：
   - Python 入口接受 `--port <int>` 與 `--no-open`（並尊重 `AZUSTOCK_NO_BROWSER=1`），使用 `tools.common.web_server.LocalToolHandler` 與 `serve_local_http`。
   - HTML 維持零 Emoji、零內嵌 `<svg>`，圖示從 `tools/config/svgs.json` 注入（`data-svg="..."`）。
2. **註冊至 `tools/launcher.py` 與 `tools/common/web_server.py`**：
   - 在 `WEB_TOOLS` 加入工具卡片定義（`id`、`num`、`name`、`desc`、`module`、`base_args`、`tag`）。
   - 在 `TOOL_VERSION_WATCH_PATHS` 登記備援監控路徑。
3. **同步註冊到 `azu-workflows` 版本工作台**：
   - 雙擊 `azu_log_manager.bat`（或 `azu-workflows/azu_version_log.bat`），在「版本追蹤」頁籤按「自動掃描推薦項目」加入 `tools/<tool_id>`，必要時加上 `exclude_paths`（如 `*.md`）。
4. **產生 `.bat` 與建置快照**：
   - 子資料夾啟動檔採 `azu-workflows` 標準模板（`cd /d "%~dp0..\.."`、`PYTHONUTF8=1`、`py -3` 優先降級 `python`）。
   - 發版前建置會自動透過 `sync_version_snapshot_for_build()` 更新 `tools/tool_versions.json`（僅在 `logs/` 新版號大於最新 Git Tag 時寫入）。
