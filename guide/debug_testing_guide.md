# 本地測試參數與網頁控制台指南

你可以透過**網頁勾選控制台（最直覺）**、**`generate_projects.py` CLI／選單 `[5]`** 或**瀏覽器 Console** 進行本地測試；所有測試開關都不會修改 `tools/config/site_config.json`，且一般建置或 GitHub Actions (`GITHUB_ACTIONS=true`) 一律自動歸零。

## 方式一：本機網頁勾選控制台（推薦）

啟動 `tools/config/start_config_editor.bat`（或執行 `python -m tools.config.site_config_editor`），切換至左側 **「本地測試控制台」** 分頁：
- 直接勾選開關、輸入數值，或點選**一鍵測試情境預設**（測載入取消、測逾時、測強制失敗、測更新回退、測背景更新無冷卻、測 PWA＋觸控）。
- 按 **「套用至 main.js」** 立即生效（可勾選同步更新 `main.min.js`）。
- 測完按 **「↺ 全部歸零還原」** 一鍵恢復乾淨狀態。

## 方式二：`generate_projects.py` 命令列與選單 `[5]`

| 命令列參數 | 對應 `main.js` 變數 / 行為 | 說明 |
| --- | --- | --- |
| `--debug-delay <MS>` | `CONFIG.DEBUG_FETCH_DELAY` | 載入延遲毫秒（如 `3000` 測取消鈕） |
| `--debug-timeout <MS>` | `window.DEBUG_FETCH_TIMEOUT` | 覆寫 8000ms Fetch 逾時（如 `500` 秒測逾時） |
| `--debug-fail` | `window.DEBUG_FORCE_FETCH_FAIL` | 強制 `safeFetchWithGuard` 失敗，直接測重試按鈕 |
| `--debug-version <VER>` | `CONFIG.VERSION` | 暫時調低前端版號（如 `U1.0.0`），不動 `version.json` |
| `--debug-revert` | `window.DEBUG_FORCE_REVERT` | 模擬 `sys_reboot_count >= 2`，搭配舊版號立即測「已還原為落後版本」 |
| `--debug-cooldown <MS>` | `window.DEBUG_BG_COOLDOWN_MS` | 覆寫背景更新檢查 5 分鐘冷卻（`0` 代表無冷卻） |
| `--debug-pwa` | `window.DEBUG_FORCE_PWA` | 模擬 PWA 模式（下拉重整、PDF 選單、影片自製全螢幕） |
| `--debug-touch` | `window.DEBUG_FORCE_TOUCH` | 強制套用 `is-touch-device` 觸控樣式 |
| `--debug-override` | `window.DEBUG_FORCE_OVERRIDE` | 啟動即開啟 `system-override-active` 隱藏內容解封 |
| `--expire-days <DAYS>` | `CONFIG.TAG_EXPIRE_DAYS` | 暫時覆寫標籤與高光過期天數 |
| `--skip-github` | 建置端略過 GitHub API | 離線開發或密集調樣式時加速建置 |
| `--skip-minify` | 建置端略過壓縮 | 僅用 `index_local.html` 時跳過壓縮輸出 |

```bash
# 範例：500ms 快速驗收逾時重試畫面
python generate_projects.py --debug-delay 1500 --debug-timeout 500 --skip-github

# 範例：立刻驗收「已還原為落後版本 U1.0.0」提示
python generate_projects.py --debug-version U1.0.0 --debug-revert --skip-github

# 測完還原為乾淨狀態
python generate_projects.py
```
