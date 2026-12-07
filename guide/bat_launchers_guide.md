# Windows `.bat` 本機啟動腳本與自動關閉機制指南

本文件記錄專案內所有 Windows 批次檔（`.bat`）的職責、支援參數、自動關閉生命週期與疑難排解方式。

## 1. 全站 `.bat` 啟動檔一覽

| 檔案路徑 | 對應模組指令 | 預設埠號 | 常用參數與用途 |
| :--- | :--- | :--- | :--- |
| `azu_project_hub.bat` | 橋接 `azu-workflows/tools/project_hub.py`（獨立模式：`python -m tools.launcher %*`） | 隨機空埠 | **統一本機專案工具中心（推薦入口）**；統一管理主站 5 支本機工具（搭配 `azu-workflows` 共用工具）、建置測試與指南 |
| `tools/content_studio/start_content_studio.bat` | `python -m tools.content_studio.content_studio %*` | 隨機空埠 | 獨立啟動 **Azustock Content Studio**（文章／專案積木編輯、媒體裁切與真實主站預覽）；支援 `--port`、`--no-open` |
| `tools/ui_studio/start_ui_studio.bat` | `python -m tools.ui_studio.ui_studio %*` | 隨機空埠 | 獨立啟動 **UI Live Studio**（主題配色、Motion、圖示與靜態插槽）；支援 `--port`、`--no-open` |
| `tools/config/start_config_editor.bat` | `python -m tools.config.site_config_editor %*` | 隨機空埠 | 獨立啟動 **Site Config Editor**（`site_config.json` 圖形設定器）；支援 `--port`、`--no-open` |
| `tools/tracker/start_tracker.bat` | `python -m tools.tracker.tracker --web %*` | `8766`（衝突時自動改隨機空埠） | 獨立啟動 **Tracker Web**（金鑰／標籤／版本／隱藏／置頂／敏感全站追蹤）；支援 `--port`、`--no-open`、`--root` |
| `tools/check_exif/start_check_exif.bat` | `python -m tools.check_exif.check_exif --web %*` | `8765`（衝突時自動改隨機空埠） | 獨立啟動 **EXIF 簽章檢測網頁介面**；支援 `--port`、`--no-open`、`--root` |

## 2. 統一腳本設計與行為規範

所有 `.bat` 皆遵循以下一致的行為標準：

1. **UTF-8 主控台編碼**：啟動時執行 `chcp 65001 >nul` 並設定 `PYTHONUTF8=1`，確保 Windows 終端機正確顯示中文與 `cout` 圖示，不產生 CP950 亂碼。
2. **自動切換至專案根目錄**：使用 `cd /d "%~dp0"`（根目錄）或 `cd /d "%~dp0..\.."`（子工具目錄），即使跨磁碟機或從捷徑點擊也能正確載入 `tools.*` 模組。
3. **Python 3 自動備援**：優先使用 `python`，若 `PATH` 未登錄則自動降級改用 Windows Python Launcher (`py -3`)；兩者皆缺失時顯示中文錯誤訊息並暫停視窗。
4. **參數透傳 (`%*`)**：在命令列呼叫時可自由附加參數，例如 `azu_project_hub.bat --port 8780` 或 `start_content_studio.bat --port 9000`。
5. **智慧結束與錯誤保留**：
   - 正常結束（`EXIT_CODE=0`，包含關閉網頁分頁觸發的自動關閉）：**自動關閉命令提示字元視窗**，不殘留黑視窗。
   - 異常中斷（`EXIT_CODE!=0`，例如缺少套件或語法錯誤）：**自動 `pause`** 保留畫面方便查看 traceback。

## 3. 瀏覽器關閉自動結束機制 (`web_server.py`)

所有網頁工具與 Tools Hub 共用 `tools/common/web_server.py` 的 `attach_auto_close()`：

- **心跳與離頁通知**：主頁面會自動注入心跳腳本，每 3.5 秒回報 `/__azu_heartbeat`；關閉分頁時透過 `pagehide`／`beforeunload` 同時以 `navigator.sendBeacon` 與 `fetch(..., keepalive: true)` 傳送 `/__azu_bye`。
- **3 秒重整緩衝 (`bye_grace = 3.0s`)**：按下 `F5`／`Ctrl+F5` 重新整理主頁時，新頁面請求 `/` 或 `/__azu_heartbeat` 會立即取消關閉倒數（背景輪詢 `/api/status` 不會誤取消關閉）；若為實際關閉分頁，3 秒後便會優雅停止本機伺服器並結束 `.bat`。
- **長閒置保護 (`idle_timeout = 600s`)**：切到其他瀏覽器分頁工作時不會被誤關；若使用 **Azustock Tools Hub**，無論在主頁或任何子工具頁籤內關閉分頁，都會同步呼叫 `manager.stop_all()` 停止所有已啟動的子工具服務。
- **斷線重連橫幅**：若手動關閉 `.bat` 視窗，網頁端會顯示斷線提示並保留尚未儲存的編輯進度，重新啟動同埠服務後會自動恢復連線。

## 4. 常見疑難排解

- **啟動時跳出「找不到 Python 3」**：請安裝 Python 3.9+ 並在安裝時勾選 `Add Python to PATH`。
- **不希望自動開啟瀏覽器（例如測試或自動化腳本）**：加上 `--no-open` 參數，或設定環境變數 `AZUSTOCK_NO_BROWSER=1`。
- **修改前端程式碼後畫面仍是舊版**：於工具網頁按 `Ctrl+F5` 強制清除快取重新載入。

## 5. 各工具獨立動態版本系統（方案 B × `azu-workflows`）

所有 6 支 `.bat` 工具皆不硬寫版本號，也不依賴 `generate_projects.py` 快取，而是啟動時由 `tools/common/web_server.py` 的 `resolve_tool_version()` 透過 Git Tag 與本地 `logs/` 即時推導：

- **已發布（如 `U1.7.5`）**：該工具目錄無未提交改動，且最後一次修改 commit 已被某個版本 Tag 包含 → 顯示最早包含該 commit 的正式版本 Tag。未改動的工具會維持在上次修改所屬的版本。
- **待發布（如 `U1.8.0-dev`）**：該工具已有新修改，且本地 `logs/` 已建立高於最新 Tag 的新版日誌（例如 `logs/U1.8/U1.8.0`）。待 GitHub 手動建 Release 打上 `U1.8.0` Tag（或透過 `AZUSTOCK/azu-workflows` 的 `reusable-log-release.yml` 自動建 Tag）並 `git fetch --tags` 後，工具會自動轉正為 `U1.8.0`。
- **開發中（如 `U1.7.5+dev`）**：該工具已有新修改，但本地尚未建立新版 `logs/`。
- **Release 核對指令**：於專案根目錄執行以下指令，可一次列出 6 支工具目前的獨立版本與狀態，方便發版寫 log 時直接核對：

```bash
python -m tools.common.web_server --versions
```

## Azustock Tools Hub 鍵盤快捷鍵

在 Tools Hub 主畫面（未處於輸入框或彈窗內）可直接用鍵盤快速選取與執行，不用滑鼠逐一點擊：

| 按鍵 | 對應動作 |
| :--- | :--- |
| `1` – `5` | 選取並高亮對應的**網頁互動工具**卡片（`1` UI Live Studio、`2` Site Config、`3` Tracker、`4` EXIF Inspector、`5` Content Studio） |
| `6` – `9` | 選取並高亮對應的**建置與驗證指令**卡片並展開主控台（`6` 同步設定、`7` 全站建置、`8` Python 單元測試、`9` 公開站點驗證） |
| `Enter` | 啟動已選取的網頁互動工具、正式執行已選取的指令，或閱讀已選取的指南 |
| `Shift + Enter` | 停止目前正在執行中的已選取指令 |
| `↑` / `↓` / `←` / `→` | 在卡片格線中上下左右移動選取；於最上排按 `↑` 可進入頂部分頁列，用 `←` / `→` 切換分頁，再按 `↓` 或 `Enter` 回到該分頁卡片 |
| `[` / `]` 或 `Shift + ←` / `→` | 在「網頁互動工具」、「建置與驗證指令」、「開發與維護指南」三個分頁之間切換 |
| `V` | 開啟「版本總覽」彈窗（可一鍵複製全套 Markdown 版本清單） |
| `Esc` | 依序關閉彈窗 → 從子工具返回 Hub 主畫面 → 取消目前選取的卡片 |
| `Shift + Esc` | 在子工具 `iframe` 畫面內操作時，直接一鍵返回 Hub 主畫面 |

## 發版前產生靜態版本快照（支援 Download ZIP / 無 `.git` 環境）

本機開發與完整 `git clone` 會即時從 `.git` 歷史計算各工具／指令／指南版本；但若使用者透過 GitHub **Download ZIP** 或 **Release Source Archive**（不含 `.git`）下載，執行 `generate_projects.py`（當 `logs/` 已有比最新 Tag 還新的版號資料夾時）會**自動同步** `tools/tool_versions.json`，無需額外操作；若只想單獨手動更新快照，也可執行：

```bash
python -m tools.common.web_server --write-snapshot --release-tag U1.7.6
```

- 會自動產出 `tools/tool_versions.json`（已位於公開站點排除清單內，不會影響網站部署）。
- 未修改的舊工具會保留各自原本的歷史 Tag，本次有異動的項目則會定版為 `--release-tag` 指定的版本；無 `.git` 環境啟動工具時將自動讀取此快照還原精準版號。
