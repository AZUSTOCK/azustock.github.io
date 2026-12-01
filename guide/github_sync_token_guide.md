# GitHub 遠端同步與 `GH_SYNC_TOKEN` 設定指南

當 `generate_projects.py` 掃描專案或文章的 `detail.json` 並發現 `github` 設定時，會透過 GitHub REST API 自動同步版本號、更新日期、描述或標籤。若同步失敗，建置會自動降級沿用本地 `detail.json` 不會中斷，並顯示如下提示：

```text
⚠️ GitHub 同步失敗 (專案 01_azubar / Kazekawa-azusa/azubar)，將沿用本地 detail.json：HTTP 404 Not Found: ...
```

## 1. 先確認常見原因

GitHub API 基於隱私考量，對「不存在」與「沒有讀取權限的 Private Repo」**一律回傳 `HTTP 404 Not Found`**。遇到 401 / 403 / 404 時，建議依序檢查：

1. **Repo 路徑是否已變更或搬移組織**：例如原本在個人帳號 `Kazekawa-azusa/azubar`，若已搬移至 `AZUSTOCK/azubar`，請先更新該專案 `detail.json` 內的 `github.repo`（以及 `link` / `hide_link`）。
2. **目標是否為 Private Repo**：公開 Repo 不需要 Token 即可同步；私人 Repo 必須提供具備該儲存庫讀取權限的 `GH_SYNC_TOKEN`。
3. **Token 是否過期或缺少該 Repo 授權**：Fine-grained PAT 若有限定儲存庫清單，新增 Private Repo 後須到 GitHub Token 設定頁面補勾選。

## 2. 在 GitHub 建立 Fine-grained Token（唯讀即可）

1. 開啟 GitHub 右上角頭像 → **Settings → Developer settings → Personal access tokens → Fine-grained tokens** → 點擊 **Generate new token**。
2. 設定基本資訊：
   - **Token name**：例如 `azustock-site-sync`
   - **Resource owner**：選擇該 Private Repo 所屬帳號（個人帳號或 `AZUSTOCK` 組織）
   - **Expiration**：依需求設定有效期限
3. **Repository access**：選擇 **Only select repositories**，勾選需要同步的 Private Repo（例如 `azubar`）。
4. **Permissions → Repository permissions**（僅需最小唯讀權限）：
   - **Contents**：`Read-only`
   - **Metadata**：`Read-only`（系統會自動勾選）
5. 點擊 **Generate token** 並複製產生的 `github_pat_...` 字串。

## 3. 在 GitHub Actions 設定（雲端 CI 建置用）

1. 前往主站儲存庫 **Settings → Secrets and variables → Actions**。
2. 點擊 **New repository secret**：
   - **Name**：`GH_SYNC_TOKEN`
   - **Secret**：貼上剛才建立的 Token
3. 確認 `.github/workflows/deploy.yml` 已將 Secret 傳入：
   ```yaml
   secrets:
     GH_SYNC_TOKEN: ${{ secrets.GH_SYNC_TOKEN }}
   ```

## 4. 在本機設定（二選一，本機執行 `generate_projects.py` 用）

`tools/build/github_sync.py` 會依序讀取環境變數（`GH_SYNC_TOKEN`、`GH_TOKEN`、`GITHUB_SYNC_TOKEN`、`GITHUB_TOKEN`），若未設定則讀取本機私密檔案（`.github_sync.json` 或 `tools/.secrets.json`）。

### 方式 A：建立本機 `.github_sync.json`（推薦）
在專案根目錄建立 `.github_sync.json`（已列入 `.gitignore`，且公開打包會自動排除）：

```json
{
  "GH_SYNC_TOKEN": "github_pat_貼上你的Token"
}
```

### 方式 B：設定系統環境變數
於 Windows PowerShell 暫時測試：

```powershell
$env:GH_SYNC_TOKEN = "github_pat_貼上你的Token"
python -u generate_projects.py
```

若要永久生效，可在 Windows「編輯帳戶的環境變數」新增使用者變數 `GH_SYNC_TOKEN`。

## 5. 驗證與排查

- 執行 `python -u generate_projects.py`，若同步成功會看到 `GitHub 同步` 並列出同步到的欄位（如 `version=...`, `date=...`）。
- 本機離線開發不想打 GitHub API 時，可加上 `--skip-github` 參數略過：
  ```bash
  python -u generate_projects.py --skip-github
  ```
- **安全提醒**：請勿將 `.github_sync.json`、`tools/.secrets.json` 或任何 Token 明文提交至 Git。
