# 建置與發布前檢查流程

本清單用於驗證網站設定同步、靜態建置、單元測試、公開站點打包與 CI 發布流程是否正常運作。

## 1. 驗證全站設定檔與前端注入

```bash
python -m tools.config.site_config
```

- [ ] `tools/config/site_config.json` 與 `tools/config/svgs.json` 通過結構與欄位驗證，無缺失或格式錯誤
- [ ] `main.js` 與 `style.css` 內的自動生成設定區塊已正確同步更新

## 2. 執行完整本地建置

```bash
python generate_projects.py
```

- [ ] 建置流程全程無例外或中斷錯誤
- [ ] 核心輸出檔案皆正常產生：`index.html`、`all_projects.json`、`contents.json`、`meta.json`、`data_version.json`、`version.json`、`changelogs.json`
- [ ] 壓縮版前端資源、WebP 圖片、縮圖與 OG 圖片（`1200x630`）皆正常產出

## 3. 執行自動化單元測試

```bash
# Python 單元測試
python -m unittest discover -s tools/tests

# Node.js 前端與工具測試
node --test tools/tests/*.cjs
```

- [ ] Python 單元測試全數通過（含通知模組與公開站點打包相關測試）
- [ ] Node.js（`.cjs`）測試全數通過

## 4. 打包公開站點並檢查排除規則

```bash
python -m tools.deployment.prepare_public_site
```

- [ ] 部署前檔案與資源驗證通過，無遺失檔案或無效路徑
- [ ] `.gh-pages-temp/` 成功產出公開站點內容
- [ ] `tools/public-site-inventory/` 正常產生 SHA-256 檔案清單報告
- [ ] 確認公開共享資源皆已帶入：根目錄 `LICENSE.md`、`content/`（`credits.md`、`kotoba.md`、`quotes.md`）與 `config/`（`mermaid_styles.txt`）
- [ ] 確認內部與開發用檔案皆已排除：
  - `tools/`
  - `logs/`
  - `guide/`
  - 根目錄 `README.md`
  - `api/**/meta.json`
  - `projects/**/detail.json`
  - `projects/**/index.md`

## 5. 本地預覽打包後的站點

```bash
python -m http.server -d .gh-pages-temp 8000
```

開啟瀏覽器前往 `http://localhost:8000` 並檢查以下項目：

- [ ] DevTools Console 無 JavaScript 錯誤或警告異常
- [ ] DevTools Network 無 404（圖片、favicon、JSON、共享資源皆正確載入）
- [ ] 主題切換（`M` 鍵深／淺色模式）與字體縮放（`T` 鍵）正常
- [ ] Header 社群圖示（`header-social-icons`）與全螢幕選單（`fullscreen-menu`）顯示正常
- [ ] Kotoba 點擊紀錄、Filter Toast 收集進度與導覽按鈕運作正常
- [ ] System Memory 匯出、合併匯入與重設（含確認與備份選項）運作正常
- [ ] Lightbox 開關與 Mermaid 圖表渲染／匯出正常

## 6. 通知與 CI 流程驗證（選用）

```bash
# 本地預覽 Discord Release 通知 payload
python -m tools.notifications.discord_release
```
```bash
python -m tools.notifications.discord_release --file logs\U1.7\U1.7.3\update.md --tag U1.7.3 --title "[REFACTOR] Unified site configuration, modularized tools and resource structure, and application fixes" --preview
```
```bash
python -m tools.notifications.discord_release --file logs\U1.7\U1.7.3\update.md --tag U1.7.3 --title "[REFACTOR] Unified site configuration, modularized tools and resource structure, and application fixes" --json
```

- [ ] Discord 通知本地預覽的 JSON payload 正常產出，標題階層（H3）與 `[STATUS]` 對應 Embed 顏色正確
- [ ] 在非 `main` 分支透過 GitHub Actions 手動觸發 `deploy.yml`（`workflow_dispatch`），確認雲端建置、快取機制與 `public-site-inventory` artifact 皆正常產出（不會覆蓋正式站）
- [ ] 若準備正式切換至新部署流程，確認 GitHub 儲存庫的 Pages Source 已設為 **GitHub Actions**
