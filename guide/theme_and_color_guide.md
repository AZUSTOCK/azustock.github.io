# 主題配色修改與新主題擴充指南

本指南說明如何正確調整本站顏色設定、設定社群圖示（含直接貼上 SVG），以及未來需要新增第三套以上主題時的完整擴充步驟。

## 1. 日常調色：該改 `site_config.json` 還是 `style.css`？

本站以 `tools/config/site_config.json` 作為**單一設定來源（Single Source of Truth）**。執行建置或設定同步時，`tools/config/site_config.py` 會自動覆寫 `style.css` 與 `main.js` 內的 `GENERATED` 標記區塊。

| 修改對象 | 應該編輯哪個檔案 | 直接改 `style.css` 會怎樣 | 
| ----- | ----- | ----- | 
| 深色／淺色模式主題變數（`--bg`、`--card`、`--accent`、`--group-c1`～`c5` 等） | `tools/config/site_config.json` → `themes.dark` / `themes.light` | 下次建置或同步時會被覆寫還原 | 
| 狀態標籤色盤（`NEW`、`UPDATED`、`WIP`、`HOTFIX` 等） | `tools/config/site_config.json` → `status.tags` | 下次建置或同步時會被覆寫還原 | 
| 敏感內容警告視窗主色（`DEFAULT`、`MAIN`、`INSIDE`） | `tools/config/site_config.json` → `sensitive_templates` | 下次建置或同步時會被覆寫還原 | 
| 版面、字體、動畫、未列入 `GENERATED` 標記的零星顏色（如 `.stock-up` / `.stock-down`） | `style.css` | 不受注入影響，會永久保留 | 

### 快速調色工作流

1. **在瀏覽器預覽試色**：開啟 `index_local.html`，先在瀏覽器開發者工具（DevTools）調整 `[data-theme="dark"]` 或 `[data-theme="light"]` 的 CSS 變數，確認視覺效果。

2. **寫回設定檔**：將最終色碼填入 `tools/config/site_config.json` 對應的 `themes.dark`、`themes.light` 或 `status.tags`。

3. **秒速同步設定（免完整建置）**：

   ```
   python -m tools.config.site_config
   
   ```

   這支指令會立刻驗證設定並更新 `style.css` 與 `main.js`，重新整理 `index_local.html` 就能看到結果（也可用 `python -m tools.config.site_config --check` 檢查是否同步）。

4. **正式打包發佈**：確認配色完成後，執行 `python -u generate_projects.py` 產生壓縮版 `style.min.css` 與 `main.min.js`。

### `site_config.json` 調色規則與注意事項

`site_config.py` 內建嚴格驗證，修改時需遵守以下規則，否則同步會報錯中止：

* **雙主題變數必須對稱**：`themes.dark` 與 `themes.light` 的變數名稱集合必須完全一致，不能只在一邊新增或刪除某個 `--xxx` 變數。

* **合法色碼格式**：支援 6 碼 Hex（如 `#38bdf8`）、`rgb(...)`、`rgba(...)`、`transparent`，或是參照同主題內的其他變數（如 `"var(--error-color)"`），但不可形成循環參照。

* **錯誤色與游標連動**：`--error-color` 必須解析為 6 碼 Hex，`--cursor-link` 內的 `@error-color-hex@` 會自動替換為該主題的 `--error-color`（去掉 `#`）。

* **狀態標籤色碼格式**：`status.tags` 的 `color`（以及透過 `status.color_aliases` 參照的標籤）必須能解析為 6 碼 Hex，以供網站生成對應的狀態標籤 CSS。（Discord 發佈通知的 Embed 色碼已改由共用儲存庫 `AZUSTOCK/azu-workflows` 的 `scripts/discord_embed_config.json` 統一管理。）

* **無重複鍵值**：JSON 內不可有重複的 key，且變數值不可包含換行、`{`、`}` 或 `/*`。

### 主題背景色自動連動

`main.js` 中的兩處動態背景已改為自動讀取 CSS 變數，調整 `--bg` 或 `--card` 後不需手動改 JS：

* `applyTheme()`：切換主題後自動讀取 `--bg` 與 `color-scheme`，同步更新頁面底色、`<meta name="theme-color">` 與 PWA 頂部遮罩。

* `downloadMermaidPNG()`：匯出 Mermaid PNG 時自動依深／淺模式讀取 `--bg`／`--card` 作為底色。

## 2. 在 `social_links` 使用圖示名稱或直接貼上 SVG

更新 `main.js` 後，`site_config.json` 的 `social_links[].icon` 同時支援兩種寫法：

```
{
  "name": "GitHub",
  "url": "https://github.com/AZUSTOCK",
  "icon": "socialGithub"
},
{
  "name": "Custom",
  "url": "https://example.com",
  "icon": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"10\"/></svg>"
}

```

* **填寫名稱**：前端會從 `main.js` 的 `GLOBAL_SVGS` 查找對應圖示；找不到時退回預設鎖鏈圖示 `GLOBAL_SVGS.linkLg`。

* **直接貼上 `<svg>`**：只要字串以 `<svg` 開頭（忽略前後空白），前端會直接渲染該 SVG。建議確保內嵌 SVG 帶有 `viewBox`、`aria-hidden="true"`，並使用 `fill="currentColor"` 或 `stroke="currentColor"`，才能自動跟著主題與 Hover 狀態變色。

## 3. 將來如何擴充全新主題樣式（例如第 3 套主題）

目前架構預設為 `dark` 與 `light` 兩套主題。若未來想新增第三套以上主題（以下以 `sepia` 為例），請依序修改以下 5 個位置：

### 步驟一：`tools/config/site_config.json`

在 `themes` 物件下新增 `"sepia"`，完整複製一份與 `dark`／`light` 相同的變數清單並填入新色碼，同時設定其基礎明暗屬性：

```
"themes": {
  "dark": { ... },
  "light": { ... },
  "sepia": {
    "color-scheme": "light",
    "--bg": "#FBF7F0",
    "--card": "#FFFDF9",
    ...
  }
}

```

### 步驟二：`tools/config/site_config.py`

1. **放寬驗證函式 `validate_config()`**：

   * 將 `if site['default_theme'] not in ('dark', 'light'):` 改為檢查 `site['default_theme'] not in config['themes']`。

   * 將 `if set(themes) != {'dark','light'} or set(themes['dark']) != set(themes['light']):` 改為確保至少包含 `{'dark', 'light'}` 且所有主題的 key 集合一致：

     ```
     theme_keys = [set(t) for t in themes.values()]
     if not {'dark', 'light'} <= set(themes) or any(k != theme_keys[0] for k in theme_keys):
         raise ValueError('Theme variables must match')
     
     ```

   * 將 `if theme.get('color-scheme') != mode:` 改為 `if theme.get('color-scheme') not in ('dark', 'light'):`（讓 `sepia` 這類命名也能宣告屬於 `light` 或 `dark` 明暗系統）。

2. **調整 CSS 注入 `inject()`**：

   * **快速做法**：在 `inject()` 補上一行 `generated_css = replace_region(generated_css, 'SEPIA THEME', render_theme(config, 'sepia'), True)`。

   * **長期推薦做法**：將 `style.css` 的兩個主題區塊合併成單一標記 `/* BEGIN GENERATED THEMES */` … `/* END GENERATED THEMES */`，在 `site_config.py` 用 `'\n\n'.join(render_theme(config, mode) for mode in config['themes'])` 一次輸出全部主題，之後再加第 4、第 5 套就完全不用改 Python。

### 步驟三：`style.css`

1. 配合步驟二加上對應的 `/* BEGIN GENERATED SEPIA THEME */` 標記（或改為統一的 `/* BEGIN GENERATED THEMES */`）。

2. 檢查 `style.css` 內少數直接寫死 `[data-theme="dark"]` 或 `[data-theme="light"]` 的專屬規則，決定新主題要跟隨哪一種視覺：

   * `.stock-up` / `.stock-down`（跑馬燈漲跌色）

   * `#icon-sun` / `#icon-moon`（主題切換按鈕圖示）

   * `.lightbox-mermaid-clone`（Mermaid 全螢幕底色）

   * `.sensitive-modal-content[data-sensitive-type="MAIN"]`（深色模式對比度覆寫）

### 步驟四：`main.js`

1. **主題切換順序（`initThemeAndMenu`）**：
   將原本二選一的切換邏輯：

   ```
   let newTheme = currentAttr === 'light' ? 'dark' : 'light';
   
   ```

   改為依陣列輪替（或改成下拉選單）：

   ```
   const AVAILABLE_THEMES = ['dark', 'light', 'sepia'];
   const nextIdx = (AVAILABLE_THEMES.indexOf(currentAttr) + 1) % AVAILABLE_THEMES.length;
   const newTheme = AVAILABLE_THEMES[nextIdx];
   
   ```

2. **Mermaid 主題對應（`initMermaidWithTheme`）**：
   改依 CSS `color-scheme` 判斷要套用 Mermaid 的 `'dark'` 還是 `'default'` 主題，新主題就能自動匹配。

3. **系統記憶匯入／匯出白名單（`window.SysMemory`）**：
   更新 `snapshot()` 與 `validate()` 中原本寫死的 `theme === 'light' || theme === 'dark'`（改為 `AVAILABLE_THEMES.includes(theme)`），避免新主題在備份或還原系統記憶時被擋下。

### 步驟五：同步設定與跑測試

完成上述修改後，依序執行同步與回歸測試：

```
python -m tools.config.site_config
python -m unittest discover -s tools/tests -v

```

若 `tools/tests/test_site_config.py` 中有斷言僅限 `dark`/`light` 的測試案例，也一併更新即可。

## 4. 最新多主題與獨立圖示庫現況（已實作）

* **多主題支援**：`site_config.py`、`style.css`（統一 `/* BEGIN GENERATED THEMES */` 與 `data-theme-scheme`）、`index_local.html`（自動注入 `THEME_MAP`）、`main.js`（`CONFIG.THEMES` 循環切換與 `SysMemory` 驗證）皆已支援新增第三套以上主題，並可直接透過 **UI Live Studio** 新增、複製、刪除、匯出與匯入主題 JSON。
* **獨立圖示庫（`tools/config/svgs.json`）**：全站 `GLOBAL_SVGS`（含 `socialNiconico`）已抽離至 `tools/config/svgs.json`，由 `site_config.py` 注入 `main.js` 並自動驗證 `social_links[].icon` 鍵名，也可在 UI Live Studio 的「🎨 圖示庫」分頁直接管理。
