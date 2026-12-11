# Site Config Editor（網站核心設定編輯器）使用說明

## 1. 啟動方式
- **透過 AzuWorkflows Project Hub（推薦）**：雙擊專案根目錄 `azu_project_hub.bat`，點選 **[4] Site Config Editor**。
- **獨立啟動**：雙擊 `tools/config/start_config_editor.bat`，或執行 `python -m tools.config.site_config_editor`。

## 2. 主要功能區
- **全站設定編輯（`tools/config/site_config.json`）**：視覺化管理站點基本資訊、社群連結、狀態標籤與色碼、分組設定、有效期限與預設主題。
- **本機除錯覆寫控制台（Debug Overrides）**：直接勾選測試模式、強制顯示 PWA 橫幅或覆寫鎖定狀態，供本機預覽除錯使用（不影響正式公開發布）。
- **差異預覽與安全存檔**：點擊 **預覽變更與存檔** 會先顯示完整 Unified Diff，確認後才寫入磁碟並自動建立快照備份。
- **僅執行注入**：將已儲存的 `site_config.json` 與 `svgs.json` 立即重新注入前端 `src/js/`、`style.css` 與 `index.html`／`404.html`。
- **備份還原**：點擊頂部 **備份還原** 可檢視歷史快照並一鍵復原設定。

## 3. 常見建議流程
1. 修改設定後先點 **預覽變更與存檔**（勾選自動注入前端）。
2. 開啟 **[5] 整站本機預覽 (Site Preview)** 確認畫面無誤。
3. 發版前執行 **[13] 發版前一站式總檢** 驗證全站設定與靜態產物。
