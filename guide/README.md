# Azustock 開發與維護指南索引（`/guide`）

本目錄集中存放網站的開發、調色、測試與發布說明文件（僅供本機維護使用，不會發佈至公開站點）：

| 文件 | 說明 |
| --- | --- |
| [前端 JS 模組化與維護指南](./js_architecture_guide.md) | `src/js/*.js` 九大模組職責、「開發多檔、發布單檔」合併流程與維護規範 |
| [UI Live Studio 使用說明書](./ui_studio_guide.md) | 本機視覺化調色、Motion 曲線、圖示庫、靜態插槽積木與 `Ctrl+Z` 操作指南 |
| [主題配色與圖示擴充指南](./theme_and_color_guide.md) | `site_config.json`、`svgs.json` 調色與多主題架構說明 |
| [本地測試參數與網頁控制台指南](./debug_testing_guide.md) | 網頁除錯控制台、`generate_projects.py` CLI 參數與測試情境預設（僅限 Git 開發版，未含於 Release ZIP） |
| [建置與發布前檢查流程](./build_verification_checklist.md) | 設定同步、建置、單元測試、公開站點打包與 CI 發布前驗收清單 |
| [Azustock Content Studio 使用說明](./content_studio_guide.md) | 視覺化文章／專案積木編輯、媒體裁切、主站即時預覽與自訂語法擴充指南 |
| [Windows `.bat` 啟動腳本與自動關閉指南](./bat_launchers_guide.md) | 全站 6 支 `.bat` 啟動檔職責、參數透傳、自動關閉機制與疑難排解 |

> 以上所有文件皆可在 **Azustock Project Hub**（`azu_project_hub.bat`）首頁的 **「開發與維護指南」** 區塊，或 **UI Live Studio** 頂部列 **「📖 說明書」** 直接以彈窗閱讀並支援目錄跳轉。
- [Site Config Editor 使用說明](site_config_editor_guide.md)
- [Tracker Manager 使用說明](tracker_guide.md)
- [SEO & Sitemap Studio 使用說明](seo_studio_guide.md)（全站 5 個本機工具皆已統一採用 `base_ui.css` 主題系統）
