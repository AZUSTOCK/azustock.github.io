## 新增

1. **Markdown 行內 SVG 圖示語法 (`06_markdown_tabs.js`, `main.js`, `style.css`, `reading_stats.py`)**：新增 `:svg[name]:`、`:svg[name|color]:`、`:svg[name|color|size]:` 行內語法；色彩解析採站內語意別名搭配瀏覽器原生 `CSS.supports('color', ...)`（完整支援 `var(--x, fallback)`、`color-mix(...)`、`light-dark(...)`、`transparent`、命名色等全部原生 CSS 色彩與防注入過濾），尺寸以相對單位跟隨 `--sys-base-font-size` 縮放，建置字數統計亦同步排除圖示標記。
2. **Content Studio 圖示選擇器與全欄位整合 (`studio_tools.js`, `parser.js`, `blocks.js`, `app.js`, `content_studio.html`, `studio.css`)**：於文章工具列、視覺積木行內工具列、標題（`title`）與描述（`description`）新增圖示選擇器入口，直接讀取 `AZU_SVGS` 提供即時混排預覽，並於原始碼高亮補上 `:svg[...]:` 著色。
3. **Content Studio 寫作效率與防呆模組 (`studio_ux.js`, `app.js`, `content_studio.html`, `preview_frame.html`, `studio_ops.py`)**：
   - 新增 `Ctrl+S` 快捷儲存、`Ctrl+H` 單篇搜尋取代、即時字數／LV1～LV5／閱讀時間統計，以及單篇標題大綱（TOC）雙向跳轉。
   - 新增編輯區 `Ctrl+V` 剪貼簿直接貼圖上傳並插入 Markdown 語法。
   - 新增連載「下一話」一鍵建檔（自動遞增序號、`#N` 標題、授予金鑰與敏感略過編號並清空內文）與左側「多選」批次屬性調整彈窗（標籤、群組、隱藏狀態、敏感規則）。
   - 新增儲存前防呆檢查（偵測缺漏 `:svg[]:`、缺少的本地圖片與未登記敏感略過金鑰）與 `localStorage` 本機草稿跨重開還原提示。
   - 補齊 `lock_prompt`（自訂解鎖提示文字）設定欄位。
   - 新增目錄收合狀態記憶（`localStorage`）、「定位」目前項目、「暫存」異動篩選、積木面板搜尋與全展／全收、`Ctrl+K` 快速跳轉面板、同專案「上一篇／下一篇」切換（`Alt+←`／`Alt+→`）、右側預覽收合與雙側欄「專注」寫作模式，以及本機常用語法片段（Snippets）管理彈窗。

## 調整

1. **直書模式編號與行內圖示對齊 (`style.css`)**：於 `.vertical-wrapper` 以縱中橫（`text-combine-upright: all`）讓有序清單編號（`1.`、`2.`、`3.`）直立正寫並對齊 2 字縮排（支援 `data-indent="false"` 齊頭），行內 `.md-inline-svg` 亦維持正向直立並對齊垂直文字中軸。
2. **文章字數 LV5 門檻調整 (`02_core_utils.js`, `main.js`, `studio_ux.js`, `test_reading_progress.cjs`)**：將閱讀量 **LV5** 門檻由 `2,000` 字調整為 `1,500` 字（`LV4` 對應 `1,000～1,499` 字），同步對齊 Content Studio 即時字數顯示。
3. **預覽捲動保留、金鑰排序與日期欄位 (`preview_frame.html`, `studio_ops.py`, `app.js`)**：同篇文章重繪預覽時自動保留原 `scrollY` 與 `.vertical-wrapper` 橫向捲動位置；金鑰建議改為自然數值由新至舊排序；新增與複製文章時不再自動填入當日日期。

## 修復

1. **多重敏感規則、備份選單與重複邏輯收斂 (`app.js`, `studio_tools.js`)**：修復舊格式 `"TYPE | BYPASS"` 拆分與新增規則自動 `flush()` 自訂金鑰；將 `backupSelect` 搜尋增強移回初始化流程；修復圖示選擇器雙擊未套用目標欄位的問題；抽出共用 `uploadMediaFiles()`、`assignSensitiveMap()` 與 `mutateSensitiveMap()` 消除重複實作。
