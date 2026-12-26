# SEO & Sitemap Studio 使用說明

`tools/seo_studio/` 是主站專屬的本機 SEO、Open Graph、Canonical 與 Sitemap 設定工作台，已全面統一接入共用 `base_ui.css` 主題系統。

## 主要功能

1. **全站 SEO 與社群分享設定**：集中編輯 `site_config.json` 中的 `seo` 欄位（網站名稱、預設描述、Canonical 網域、Open Graph／Twitter Card 預覽圖與 robots 規則）。
2. **即時搜尋與社群預覽**：右側即時模擬 Google 搜尋結果片段與社群分享卡片，快速檢查標題與描述長度。
3. **安全儲存與備份還原**：寫入 `site_config.json` 前統一經由 `AzuSaveGuard` 顯示差異比對，並支援一鍵還原歷史備份。

## 啟動方式

- 透過專案根目錄的 `azu_project_hub.bat` 開啟 **SEO & Sitemap Studio**，或執行 `python tools/seo_studio/seo_studio_server.py`。
- 修改完成後執行 `python generate_projects.py` 重新產出 `sitemap.xml`、`robots.txt` 與前端靜態產物。
