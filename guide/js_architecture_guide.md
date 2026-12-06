# 前端 JS 模組化與維護指南

本文件說明 Azustock 網站前端 JavaScript 的「**開發多檔、發布單檔**」架構、各模組職責邊界、設定注入流程與日常維護注意事項。

## 1. 核心架構：開發多檔、發布單檔

為了兼顧**開發可讀性**與**訪客端單檔高速載入**，前端核心程式碼採用以下兩階段流程：

```text
src/js/01_config.js ──┐
src/js/02_core_utils.js│
  ...                  ├──▶ tools/build/bundle_frontend.py ──▶ main.js ──▶ main.min.js (正式發布)
src/js/09_bootstrap.js ┘       ▲
                               │
tools/config/site_config.json ─┤──▶ tools/config/site_config.py (注入設定與 SVG 至 01_config.js)
tools/config/svgs.json ────────┘
```

* **開發時編輯**：一律修改 `src/js/*.js`（共 10 支模組檔）。
* **本地測試**：執行建置或合併後，輸出至根目錄 `main.js` 與 `main.min.js`，可直接使用 `index_local.html` 或 `index.html` 測試。
* **公開發布**：`tools/deployment/prepare_public_site.py` 已將 `src/` 列入排除清單，GitHub Pages 只會發布壓縮後的 `main.min.js`，不暴露未合併原始碼。
* **`style.css` 維持單檔**：為完整保留 **UI Live Studio** 的即時變數編輯、規則行號反查與快照還原相容性，`style.css` 目前不拆分。

## 2. 模組職責對照

`src/js/` 依載入順序編號，合併結果與原單檔 `main.js` 逐位元組一致：

| 模組檔案 | 主要職責 |
| --- | --- |
| `01_config.js` | 全站設定（`CONFIG`）、敏感模板（`SENSITIVE_TEMPLATES`）、全域圖示（`GLOBAL_SVGS`）、狀態群組（`STATUS_LIST`）、頁尾觸底標記渲染 |
| `02_core_utils.js` | 觸覺回饋、記憶備份還原（`SysMemory`）、SemVer 比對、版本化資源快取、Blob 安全下載、全域 Fetch 防護與除錯延遲 |
| `03_keys_sensitive.js` | 金鑰邏輯解析（`parseKeyLogic`）、碎片解鎖紀錄（`SysStorage`）、敏感內容雙軌同意與攔截視窗 |
| `04_ui_controls.js` | 字體縮放、捲動鎖定、PWA 頂部遮罩與下拉重整、智慧跳轉提示、捲軸陰影提示、TOC 選單、系統 Toast、載入指示器、閱讀進度條、Action Sheet |
| `05_media_engines.js` | 圖片／影音破圖重試、Lightbox 2.0 大圖預覽、Mermaid 動態載入與 PNG 匯出、PDF 嵌入框架與操作選單、影片網頁全螢幕 |
| `06_markdown_tabs.js` | `marked` 渲染器、防雷／機密／高光過期／Ruby 注音／多語系／摺疊擴充、中文直書縮排、分頁切換與錨點平滑捲動 |
| `07_homepage.js` | Header 社群圖示平衡換行、跑馬燈與言の箱（Kotoba）、System Override UI、首頁專案網格與標籤篩選 |
| `08_routing_modals.js` | SPA 路由、專案目錄頁、文章閱讀器、歷史返回與 404 彈窗 |
| `08b_system_modals.js` | 系統 Markdown 彈窗（Credits／License）、系統日誌、重啟畫面、背景靜默更新檢查與 System Memory |
| `09_bootstrap.js` | 全域快捷鍵（`M`／`T`／`Esc` 等）、`popstate`/`hashchange`、網路離線／復線保護、統一 Resize 節流、`DOMContentLoaded` 啟動入口 |

## 3. 編輯與設定同步規範

### 不要手動修改自動生成區塊
`src/js/01_config.js` 內包含四組由 `tools/config/site_config.py` 自動維護的區間標記：
* `// BEGIN GENERATED SITE CONFIG` ～ `// END GENERATED SITE CONFIG`
* `// BEGIN GENERATED SENSITIVE TEMPLATES` ～ `// END GENERATED SENSITIVE TEMPLATES`
* `// BEGIN GENERATED GLOBAL SVGS` ～ `// END GENERATED GLOBAL SVGS`
* `// BEGIN GENERATED STATUS GROUPS` ～ `// END GENERATED STATUS GROUPS`

請一律改在 `tools/config/site_config.json` 或 `tools/config/svgs.json`（或透過 Tools Hub 的 **Site Config Editor** / **UI Live Studio** 編輯），再同步注入。

### 不要直接編輯 `main.js`
* 若只修改 `main.js` 而未修改 `src/js/*.js`，下次執行 `generate_projects.py` 或 `site_config.py` 時會被 `src/js/*.js` 覆蓋。
* 唯一例外是本機除錯開關（`tools/build/debug_overrides.py`）：除錯覆寫會刻意只作用於 `main.js`，不會汙染 `src/js/01_config.js` 或 `site_config.json`。

### 新增或擴充模組
* 若未來要切出新模組，直接依載入順序命名放在 `src/js/`（例如 `08b_changelog.js`），`bundle_frontend.py` 會依檔名排序自動納入合併。
* 模組間透過 `window.*` 掛載共用函式，維持無打包器（Zero-Node-Build）的純 Python 合併相容性。

## 4. 常用開發與驗證指令

| 目的 | 指令 |
| --- | --- |
| 僅合併 `src/js/*.js` → `main.js` | `python -m tools.build.bundle_frontend` |
| 檢查 `main.js` 與 `src/js/*.js` 是否同步 | `python -m tools.build.bundle_frontend --check` |
| 驗證並同步設定注入 + 合併 + 壓縮 | `python -m tools.config.site_config` |
| 執行離線全站建置（自動合併、注入、壓縮） | `python generate_projects.py --skip-github` |
| 執行全部 Python 與前端單元測試 | `python -m unittest discover -s tools/tests -v` |
| 本機公開站點驗證（不建立 `.gh-pages-temp`） | `python -m tools.deployment.prepare_public_site --no-stage` |

## 5. 共用規則與跨端對齊

* **高光與過期規則**：前端解析在 `src/js/06_markdown_tabs.js`（`parseHighlightMeta`），Python 端統一收斂於 `tools/build/expiration_check.py`（`track_tags.py` 直接複用）。調整高光語法時，記得同步更新這兩處與單元測試。
* **敏感內容模板**：`site_config.json` 的 `sensitive_templates` 支援自訂模板與選用布林旗標（`project_scope`、`show_jump_card`），`src/js/03_keys_sensitive.js` 會透過 `isProjectScopedSensitive()` 讀取。
* **CI 快取**：`.github/workflows/deploy.yml` 的建置快取鍵已納入 `src/js/**`，推送至 GitHub 時會自動於雲端執行單元測試、建置與 Pages 打包。
