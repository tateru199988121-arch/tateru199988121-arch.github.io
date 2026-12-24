# 游覺輝 Tateru Yu — 個人作品集網站

網址：<https://tateru199988121-arch.github.io/>

本網站為零建置、純靜態 HTML／CSS／JavaScript 個人作品集網站，收錄主打 AI 應用／Agent 作品專頁與作品導覽。

---

## 維護說明

### 1. 本機預覽

在專案根目錄執行 Python 內建靜態伺服器：

```sh
python3 -m http.server 8000
```

啟動後以瀏覽器開啟 `http://127.0.0.1:8000/` 預覽（請勿直接以 `file://` 開啟，以免相對路徑或跨頁導覽行為與線上環境不同）。

### 2. 發布來源與靜態託管取捨

- **發布來源**：由 GitHub Pages 直接從 **`main` 分支根目錄**靜態發布，無需額外建置工具或前端框架。
- **取捨說明**：
  - 優點：零建置步驟、零執行期後端依賴、可完全離線驗收，維護與除錯成本低。
  - 代價：各作品專頁各自維護完整 HTML 骨架與導覽列；為避免新增作品時漏改他頁，由自動化一致性測試（`tests/test_site.py`）強制檢查全站導覽列、`index.html` 與 `tour.html` 同步。

### 首頁作品清單

首頁的主打卡、各作品站、右側導覽、編號與作品數量都由 `home/works.json` 生成。新增、移除或排序作品只改這個檔案，再執行：

```bash
python3 scripts/build_home.py          # 寫入 index.html
python3 scripts/build_home.py --check  # 只檢查是否同步（CI 使用）
```

不要手改 `index.html` 裡 `<!-- build:* -->` 之間的內容。作品專頁導覽、`tour.html` 與首頁「關於」裡手寫的「主打方向」仍需手動同步。`tests/test_home.py` 寫有目前的作品清單，增減作品時一併更新。

### 3. 新增作品頁面模板與同步清單

新增主打作品頁 `projects/<slug>.html` 時，建議以現有作品頁（例如 `projects/partpilot.html`）為範本，並確認以下必備結構：

1. **`<head>` 中繼資料**：
   - `<html lang="zh-Hant">`、`<meta name="viewport" content="width=device-width, initial-scale=1">`
   - `<link rel="canonical" href="https://tateru199988121-arch.github.io/projects/<slug>.html">`
   - `og:type`、`og:title`、`og:description`、`og:url`、`og:image`（`og:image` 指向本站現存截圖的絕對網址）
2. **頂部導覽與切換按鈕**：
   - `<nav aria-label="其他主打作品">` 必須與所有主打作品頁維持**相同連結集合與順序**，並於本頁連結加上 `aria-current="page"`。
   - `.theme-toggle` 維持固定 `aria-label="深色模式"` 與 `aria-pressed`；若有 `.fx-toggle` 維持固定 `aria-label="背景光場特效"` 與 `aria-pressed`。
3. **必要區塊**：
   - `#intro`（一分鐘介紹）、`#demo`（至少 1 部 `<video>`、2 張 `<img>`，或純 CLI 作品標註「真實指令與輸出」且至少 3 個 `<pre>`；圖片皆須有非空 `alt`、`loading="lazy"` 與正整數 `width`/`height`）
   - `#architecture`（內嵌 `<svg class="arch-svg" role="img">` 含 `<title>`，並附對應的窄螢幕 `<ol class="arch-flow-mobile">` 逐步流程版與 `.arch-summary` 等價文字）
   - 原始碼連結（指向 `https://github.com/tateru199988121-arch/<repo>`，尚未公開則明確標示「原始碼整理中」且不得放 GitHub 連結）
4. **同步更新**：
   - `index.html`：新增主打作品卡片並連往新頁。
   - `tour.html`：在 `#tour-list` 新增列、更新 `PORTFOLIO TOUR / 01–NN` 與 `<meta name="description">`。
   - 所有既有 `projects/*.html`：同步更新頂部 `<nav aria-label="其他主打作品">` 連結清單。

### 4. 驗收指令

開發依賴固定於 `requirements-dev.txt`（`python3 -m pip install -r requirements-dev.txt`）。每次修改後執行：

```sh
# 1. 離線驗收網站內容、SEO/OG、手機架構流程、無障礙屬性、圖片屬性與導覽一致性
python3 -m pytest -q

# 2. 離線檢查全站站內連結與頁內錨點
python3 scripts/check_site.py

# 3. 檢查全站 HTML 結構、標籤配對、ID 唯一性與 ARIA/SVG 引用
python3 scripts/lint_html.py

# 4. 檢查 JavaScript 語法並執行 Node 單元與 DOM 狀態機測試
node --check script.js
node --test tests/test_script.mjs

# 5. （選用，需網路）一併檢查外部連結（節流 0.5 秒；403/999 判警告，404 判失敗）
python3 scripts/check_site.py --online --delay 0.5
```

GitHub Actions 亦配置了兩條工作流程：
- `.github/workflows/check.yml`：每次 `push`／`pull_request` 自動執行上述第 1–4 項離線檢查，另檢查 `home/js/*.js` 語法與首頁是否和 `home/works.json` 同步。
- `.github/workflows/external-links.yml`：每週一定期以節流方式執行外部連結檢查（亦支援手動 `workflow_dispatch`）。

### 5. 已知檢查範圍

- **已由自動化涵蓋**：HTML 結構與 ID／ARIA／SVG 引用、站內檔案與錨點連結、憑證字面值防護、SEO／Open Graph 必填欄位與 `og:image` 檔案存在性、圖片 `alt`／`loading="lazy"`／`width`／`height`、作品頁導覽列與 `tour.html` 同步、台北時區 24 小時制與 DST 跨日格式化、按鈕固定可存取名稱與 `aria-pressed`、光場動畫於關閉／隱藏分頁／`prefers-reduced-motion` 時的排程停止。
- **尚未由自動化涵蓋（發佈前需人工抽檢）**：實機螢幕報讀器（VoiceOver／NVDA）朗讀體驗、真實手機（320px／390px）與 200% 縮放的視覺排版、色彩對比實測、以及線上網路環境的 Core Web Vitals。
