# Azustock UI Live Studio 使用說明書

UI Live Studio 是專為 Azustock 靜態網站設計的本機視覺化調校工具，支援多主題配色管理、Figma Motion 風格動效曲線、靜態插槽 UI 積木、SVG 替換、即時預覽、復原／重做與安全快照寫回。

## 1. 啟動方式

在專案根目錄執行：

```bat
tools\ui_studio\start_ui_studio.bat
```

或使用指令啟動：

```bash
python -m tools.ui_studio.ui_studio
```

啟動後會自動開啟瀏覽器，左側為控制面板、右側為 `index_local.html` 即時預覽視窗。

## 2. 快捷鍵速查表

| 快捷鍵 | 功能 | 說明 |
| --- | --- | --- |
| `Ctrl + Z`（macOS：`Cmd + Z`） | 復原（Undo） | 還原上一步調色、滑桿、Motion、覆寫規則或插槽積木變更（最多保留 80 步） |
| `Ctrl + Shift + Z` 或 `Ctrl + Y` | 重做（Redo） | 重新套用剛復原的操作 |
| `Esc` | 關閉彈窗／結束選取 | 優先關閉說明書彈窗；若在選取元件模式則退出選取 |

> 游標停留在文字輸入框或 `<textarea>` 內時，`Ctrl + Z` 會保留瀏覽器原生的文字復原行為；點擊畫布或空白處即可操作全域復原／重做。

## 3. 頂部工具列

* **視窗切換（桌機／平板／手機）**：即時切換預覽寬度（`100%` / `768px` / `390px`）。
* **主題切換列**：動態顯示 `site_config.json` 內的所有主題，點擊立即切換預覽。
* **↩ 復原 / ↪ 重做**：按鈕與快捷鍵同步，滑鼠移上可查看目前歷史步數。
* **🎯 選取元件 / SVG**：開啟後點擊預覽畫面中的任意元素，自動掃描命中的 CSS 規則與 SVG 來源。
* **↻ 重載預覽 / 熱重載**：手動重載 iframe，或自動偵測 `style.css` 外部修改並刷新。
* **同步壓縮 `.min`**：存檔或還原時同步更新 `style.min.css` 與 `main.min.js`。
* **還原預覽**：將未存檔修改退回目前磁碟狀態（此動作本身也支援 `Ctrl + Z` 復原）。
* **💾 採用並寫入**：驗證設定、建立快照備份並原子寫回所有受影響檔案。
* **📖 說明書**：以彈窗開啟本說明書（`tools/ui_studio/USER_GUIDE.md`）。

## 4. 四大分頁功能指南

### 4.1 主題色

* **新增／複製主題（＋ 新增主題）**：以目前選中的主題為基底複製，輸入小寫英數主題 ID 與系統亮暗基底（`dark` / `light`）。
* **刪除主題**：僅能刪除自訂主題，系統核心主題 `dark` 與 `light` 受保護不可刪除。
* **匯出／匯入 JSON**：將單一主題匯出為 `theme_<id>.json`，或匯入既有主題檔快速套用。
* **WCAG 對比度提示**：編輯文字、強調色與錯誤色時，自動計算相對 `--bg` 的對比度並顯示 `AAA`、`AA` 或 `低` 徽章。
* **單一變數重置（`↺`）**：僅還原單一被修改過的 CSS 變數，不必整頁重設。

### 4.2 元件 / Motion

* **🎞️ Motion 曲線與動效實驗室**：
  * 提供 5 組常用預設曲線（`Smooth`、`Snappy`、`Ease Out`、`Spring`、`Linear`），也可直接拖曳 SVG 畫布上的兩個控制點自訂 `cubic-bezier(x1, y1, x2, y2)`。
  * 調整 `duration`、`delay` 與 `property` 後，按 **▶ 重播動效** 可同步在軌道圓點與 iframe 選中元件上預覽。
  * 可一鍵 **套用到目標選擇器**（寫入 `UI STUDIO OVERRIDES`）或 **寫入 `--ease-smooth`**（更新 `:root` 全域緩動變數）。
* **目標選擇器微調與視覺滑桿**：拖動 `radius`、`opacity`、`scale`、`lift (Y)` 滑桿會即時寫入覆寫規則並反映在預覽區。
* **SVG 重繪與替換**：選取到 `<svg>` 時自動反查來源（`index_local.html` 或 `main.js` 的 `GLOBAL_SVGS`），支援開啟 `azusvg` 重繪、拖放 `.svg` 檔或貼上原始碼即時替換。

### 4.3 🎨 圖示庫（`tools/config/svgs.json`）

* 集中管理全站 `GLOBAL_SVGS` 圖示（含 `socialNiconico` 等社群圖示），支援即時搜尋、格狀預覽、新增、編輯、刪除與一鍵開啟 `azusvg` 重繪。
* 存檔時會同步寫回 `tools/config/svgs.json`、驗證 `site_config.json` 中 `social_links[].icon` 鍵名是否拼字正確，並自動重新注入 `main.js` 的 `// BEGIN GENERATED GLOBAL SVGS`。

### 4.4 🧩 添加 UI（靜態插槽積木）

為避免破壞響應式排版與 PWA `safe-area`，新增 UI 僅限在 `index_local.html` 預埋的三個安全靜態插槽中操作：

* `header-extra`：首頁標頭／社群圖示下方
* `profile-extra`：Profile 引言區下方
* `footer-extra`：頁尾致謝按鈕下方

內建 5 種站內風格積木：**按鈕（`.footer-btn`）**、**膠囊徽章（`.tag`）**、**公告／引言卡片（`.sys-quote-box`）**、**文字區塊**與**自訂 HTML / SVG**。支援即時預覽、上下調整順序（`↑` / `↓`）與刪除；基於安全考量，自訂 HTML 禁止 `<script>`、`on*=` 屬性與 `javascript:` 連結。

### 4.5 Diff 與備份

* 存檔前可先點 **重新計算** 檢視 `site_config.json`、`style.css`、`index_local.html` 與 `main.js` 的完整 Unified Diff。
* 每次寫入皆自動於 `tools/ui_studio/backups/` 建立 `snapshot_*.json` 快照（最多保留 30 份），可隨時一鍵還原。

## 5. 與正式建置流程的銜接

在 UI Live Studio 按下 **💾 採用並寫入** 後，會同步更新 `site_config.json`、`style.css`、`index_local.html` 與 `main.js`。準備正式發佈前，請依序執行：

```bash
python -m tools.config.site_config --check
python -m unittest
python generate_projects.py
```
