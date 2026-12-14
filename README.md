# 電影查詢

個人使用的電影查詢網頁 App（PWA），可加入 iPhone 主畫面使用。

- 上映中／即將上映（台灣地區）、搜尋、收藏
- 電影詳細資料：海報、簡介、片長、分級、演員、預告片
- **台中場次**：單部電影在台中 14 間影城的所有場次，依時間排列，標出影城與特別廳（IMAX、4DX、Gold Class、TITAN 廳…），可篩選廳別、影城
- 查場次：連到常去影城的官網，或用 Google 搜尋場次
- 分享設定：用 QR Code、連結或設定碼，把金鑰、常去影城、收藏搬到另一支手機
- 不需要伺服器；TMDB 金鑰、收藏、影城清單都只存在手機的瀏覽器裡

## 使用方式

1. 到 [TMDB](https://www.themoviedb.org/settings/api) 免費申請 API 金鑰（個人、非商業用途）
2. 用 iPhone Safari 開啟網址，按「分享 → 加入主畫面」
3. 打開 App，按右上角齒輪貼上金鑰

## 場次資料

`.github/workflows/showtimes.yml` 每兩小時執行 `scripts/scrape.mjs`，有變動時更新 `data/taichung.json`。

- 秀泰影城（站前、文心、麗寶）：讀秀泰官網的公開資料，有確切廳號，通常公布約一週的場次
- 日日新、親親、時代：各自的官網（`scripts/sources.mjs`），官網有公布的日期用官網，沒有的日期用開眼
- 威秀（大遠百、老虎城、iFG）、王牌：官網擋國外主機，經 Google Cloud 台灣機房的代抓服務（`relay/`）讀取，約一週；需要 GitHub secrets `RELAY_URL`、`RELAY_TOKEN`
- in89 豐原：官網的場次 API，有廳號，約一週
- 新光：擋所有雲端主機，改由 iPhone「捷徑」定時抓場次頁、Base64 後上傳到 Gist，排程再從 Gist 讀；超過 30 小時沒更新就用開眼
- 全球：開眼電影網，通常只有今明兩天，只標特別廳種類、沒有廳號
- 任何官網讀取失敗都會自動改用開眼的資料

也可以在 GitHub 的 Actions 頁面手動執行「更新台中場次」。

## 檔案

- `index.html`：頁面骨架
- `app.js`：所有功能
- `style.css`：樣式
- `scripts/scrape.mjs`：場次抓取程式（開眼、秀泰）
- `scripts/sources.mjs`：日日新、親親、時代官網的場次解析
- `data/taichung.json`：台中場次資料（自動更新）
- `vendor/qrcode.js`：QR Code 產生器（qrcode-generator，MIT 授權）
- `manifest.webmanifest`、`*.png`：主畫面圖示設定

電影資料來自 TMDB。This product uses the TMDB API but is not endorsed or certified by TMDB.
