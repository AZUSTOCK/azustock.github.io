# Azustock 開發與維護指南索引（`/guide`）

本目錄集中存放網站的開發、調色、測試與發布說明文件（僅供本機維護使用，不會發佈至公開站點）：

| 文件 | 說明 |
| --- | --- |
| [前端 JS 模組化與維護指南](./js_architecture_guide.md) | `src/js/*.js` 九大模組職責、「開發多檔、發布單檔」合併流程與維護規範 |
| [UI Live Studio 使用說明書](./ui_studio_guide.md) | 本機視覺化調色、Motion 曲線、圖示庫、靜態插槽積木與 `Ctrl+Z` 操作指南 |
| [主題配色與圖示擴充指南](./theme_and_color_guide.md) | `site_config.json`、`svgs.json` 調色與多主題架構說明 |
| [本地測試參數與網頁控制台指南](./debug_testing_guide.md) | 網頁除錯控制台、`generate_projects.py` CLI 參數與測試情境預設 |
| [建置與發布前檢查流程](./build_verification_checklist.md) | 設定同步、建置、單元測試、公開站點打包與 CI 發布前驗收清單 |
| [GitHub 遠端同步與 `GH_SYNC_TOKEN` 設定指南](./github_sync_token_guide.md) | Private Repo 404 排查、Fine-grained Token 建立與本機／CI 設定教學 |

> 以上所有文件皆可在 **Azustock Tools Hub**（`azustock_tools.bat`）首頁的 **「開發與維護指南」** 區塊，或 **UI Live Studio** 頂部列 **「📖 說明書」** 直接以彈窗閱讀並支援目錄跳轉。
