# 主站工具建置與 AzuWorkflows 版本嫁接指南

本文件說明主站（`azustock.github.io`）如何透過 `tools/common/version_bridge.py` 嫁接 AzuWorkflows 的通用版本控制、發版日誌與快照引擎，以及日後新增本機工具與撰寫發版日誌的標準步驟。

## 1. 版本控制嫁接架構（三段自動降級）

主站 `tools/common/web_server.py` 已接線至 `tools/common/version_bridge.py`：
1. **本機或 CI 有 AzuWorkflows（依序偵測 `AZU_WORKFLOWS_DIR`、`~/.azu_workflows_path`、同層 `../azu-workflows`／`../azu-workflow`，並支援僅 `sparse-checkout: tools`）**：直接呼叫 `version_engine.resolve_project_versions(ROOT, use_cache=True)` 與 `sync_version_snapshot_for_build(ROOT)`，依據主站 `.azuworkflows/.azu_versions.json` 統一管理版本規則、中文路徑、`exclude_paths` 與封存目錄。
2. **無 AzuWorkflows 但有 `.git`**：自動降級回主站內建 Git 版本計算（已支援 `-c core.quotepath=false` 與 UTF-8）。
3. **無 `.git`（外部使用者 Download ZIP）**：自動讀取 `tools/tool_versions.json` 靜態快照還原各工具與指南獨立版號。

> **為何主站保留 `tools/common/` 而非替換成 `tools/_azu_base/`**：主站 6 支本機工具與 `tools/tests/` 已深度整合 `tools/common/web_server.py` 與 `backup_store.py`，透過 `version_bridge.py` 嫁接即可共享 `azu-workflows` 的版本與日誌核心，避免兩套重疊處理器。

## 2. 本機日誌工作台與 `.bat` 入口

* **主站工具啟動檔**：各工具子資料夾既有 `start_*.bat` 與根目錄 `azu_project_hub.bat` 維持不動（已符合 `chcp 65001`、`PYTHONUTF8=1`、`py -3` 降級 `python` 規範）。
* **跨專案版本與日誌管理**：透過主站根目錄 `azu_project_hub.bat`（或從 AzuWorkflows Hub）即可直接開啟 **Version & Release Log Studio**，不需額外在根目錄放置 `azu_log_manager.bat`（`.gitignore` 與 `.gitattributes` 亦已排除該檔與 `logs/_template/`）。
* **工作台單庫鎖定與一鍵建置**：從主站 `azu_project_hub.bat` 開啟 **Version & Release Log** 時會自動鎖定主站（不顯示其他儲存庫切換選單），並自動銜接 `.azuworkflows/hub_config.json` 的 `build` 任務（`generate_projects.py` 與 `AZU_BUILD_MODE` 四種模式），可在右上角直接點 **「執行建置 ▾」** 跑建置與同步快照。

## 3. 發版日誌與雙語 Discord 推播規範

* **`detail.json` 雙語摘要分離**：
  * `description`：主站更新日誌卡片顯示的摘要（繁體中文）。
  * `discord_description`（選填）：填寫後 GitHub Release 標題與 Discord 推播會優先採用此英文摘要，留空則沿用 `description`；主站前端會自動忽略此欄位，**禁止在 `update.md` 塞入前端隱藏文字**。
* **`update.md` 標準小節順序**（未用到的分類可略過）：
  1. `## refactor`
  2. `## add`
  3. `## change / update`
  4. `## adjust`
  5. `## fix`
  6. `## remove`
  7. `## notice`

## 4. 新增一個主站本機工具的 4 步標準設定

1. **建立工具模組（`tools/<tool_id>/`）**：
   - Python 入口接受 `--port <int>` 與 `--no-open`（並尊重 `AZUSTOCK_NO_BROWSER=1`），使用 `tools.common.web_server.LocalToolHandler` 與 `serve_local_http`。
   - HTML 維持零 Emoji、零內嵌 `<svg>`，圖示從 `tools/config/svgs.json` 注入（`data-svg="..."`）。
2. **註冊至 `.azuworkflows/hub_config.json` 與 `tools/common/web_server.py`**：
   - 在 `WEB_TOOLS` 加入工具卡片定義（`id`、`num`、`name`、`desc`、`module`、`base_args`、`tag`）。
   - 在 `TOOL_VERSION_WATCH_PATHS` 登記備援監控路徑。
3. **同步登記至 `.azuworkflows/.azu_versions.json`**：
   - 確保 `id` 與 `TOOL_VERSION_WATCH_PATHS` 一致（或於 Log Studio「版本追蹤」頁籤直接新增並按 `Ctrl+S` 存檔），讓 `version_bridge.py` 能直接命中。
4. **產生 `.bat` 與建置快照**：
   - 子資料夾啟動檔採標準模板（`cd /d "%~dp0..\.."`、`PYTHONUTF8=1`、`py -3` 優先降級 `python`）。
   - 發版前建置會自動透過 `sync_version_snapshot_for_build()` 更新 `tools/tool_versions.json`（僅在 `logs/` 新版號大於最新 Git Tag 時寫入）。

## 5. 共用函式庫同步（`Shared Library` / `tools/.azu_lib_manifest.json`）

* 主站採 **`hybrid`（混合模式）**：以 `tools/.azu_lib_manifest.json`（schema v2 + `path_map`）追蹤與 AzuWorkflows byte-identical 的共用檔案（`version_bridge.py`、`atomic_io.py`、`json_utils.py`、`diff_ui.js`、`assets/markdown.js`），不需把既有 `tools/common/` 改名為 `tools/_azu_base/`。
* `markdown_code.py`、`paths.py` 純函式與 `studio_ops.py` 資源回收筒刪除皆優先透過 `version_bridge.py`（具路徑快取）委派 AzuWorkflows，離線時自動降級。
* 更新共用檔時，於 `azu-workflows` Hub 開啟 **Shared Library**（或在主站 `azu_project_hub.bat` 開啟 `/shared-library`）預覽差異並套用；取消勾選舊模組時可勾選「移除取消勾選的舊追蹤檔（先自動備份）」。
