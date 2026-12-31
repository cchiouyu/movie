# 電影查詢

個人使用的電影查詢網頁 App（PWA），加到手機主畫面（iPhone、Android）使用。

首頁點標題（「台中電影 ⌄」）選擇區域：**台北（含新北）、台中、台南**，記在手機裡，整個 App 都跟著變；票房和經典榜是全國資料，不受影響。

首頁七個區塊，用不同方式快速找到這一區的電影場次：

1. **選電影**：選電影 → 這一區所有影城的場次依時間排列，可篩選特別廳、影城。分類列：熱映中、最新上映（選到的那天往前 7 天內上映，由新到舊；重新上映的也算）、好評推薦、各類型、即將上映
2. **選時段**：接下來 3 小時、早場、午場、傍晚、晚場、深夜或自訂時段
3. **選影城**：選影城 → 每部片的場次時間一覽
4. **選特殊廳**：IMAX、4DX、ScreenX、TITAN、Gold Class、杜比…的場次
5. **選好評**：依 IMDb、TMDB 評分篩選、排序，另外有票房榜和歷史經典榜
6. **選熱門**：依這一區未來 7 天排片數，或 TMDB 熱門度排序（Google 沒有公開搜尋次數）
7. **即將上映**：這一區之後才開始有場次的片（抓資料時記下每部片最早有場次的日期 `since`，排除已在上映的片），以及 TMDB 台灣即將上映的片（全台同一份清單，不管這一區有沒有場次）

- 電影介紹頁右上角的分享鈕：把海報、評分、簡介、自己選的日期、影城（或影廳）的場次畫成一張圖，用系統的分享選單傳出去（對方不用裝 App）。畫圖的程式在 `app.js` 的 `drawShareCard`。
- 不需要伺服器，也不用金鑰：打開網址就能用。場次、海報、介紹、評分都由 GitHub Actions 定時抓好，App 只讀 `data/` 裡的結果

## 使用方式

1. 用手機的瀏覽器開啟網址，照畫面上的教學加到主畫面
2. 從主畫面的圖示打開就能用，不用做任何設定

用瀏覽器打開只會看到教學頁（`install.js`），App 和資料都不會載入。由 `index.html` 開頭那段判斷：`navigator.standalone`（iPhone）或 display-mode 是 standalone／minimal-ui（Android、電腦）才載入 `app.js`。要在電腦上看 App，用 Chrome 網址列的安裝鈕裝起來，或用 `chrome --app=網址` 打開。

- iPhone、Android 分兩頁，自動選好；iPhone 第一步依 Safari 版本換圖（分享鈕每一代位置不同）
- 從 LINE 點開會自動換到手機的瀏覽器（網址加 `?openExternalBrowser=1`，LINE 官方的參數）；其他 App 裡打開的會教怎麼換
- Android 的 Chrome 允許時，下面會多一顆直接安裝的按鈕；電腦多一個 QR Code

右上角的設定鈕先隱藏了（不用金鑰之後用不到，`index.html` 的 `#btn-settings` 拿掉 `hidden` 就會回來）。設定頁可以填自己的 TMDB 金鑰（不填也沒關係）：填了的話，剛公布、GitHub 還沒抓到的片會直接去 TMDB 查。金鑰只存在那支手機的瀏覽器裡，可以用 QR Code、連結或設定碼搬到另一支手機。

## 電影資料（TMDB）

`.github/workflows/tmdb.yml` 在每次更新場次之後執行 `scripts/tmdb.mjs`，把海報、簡介、演員、預告片、評分、台灣上映日抓下來。需要在 repo 的 Settings → Secrets and variables → Actions 加上 `TMDB_KEY`（免費金鑰：https://www.themoviedb.org/settings/api ，個人、非商業用途；從 App 設定頁複製的設定碼也可以），沒設定就跳過。

- `data/tmdb.json`：總表。`films` 三個區域有場次的片、`box` 票房榜、`classics` 經典榜、`soon` 台灣即將上映、`m` 每部片的評分和人數
- `films` 裡的 `d` 是台灣的院線上映日（重新上映的也在裡面）。「最新上映」看它和 `data/ratings.json` 裡開眼的上映日：開眼對重映的舊片寫的是當年的日期，所以兩邊都要看
- 片長以影城寫的為準（TMDB 常差十幾分鐘），介紹頁和散場時間都用它。影城沒寫、或只先填 100 分的，依序用影城官網、別區影城、TMDB 的補（總表裡的 `rt`）
- `data/m/<TMDB 編號>.json`：每部片的介紹，只留 App 用得到的欄位
- 比對順序：IMDb 編號 → 片名一樣（拿掉「重映版、4K 修復版」這類說明再比，年份相近優先）→ 同名舊片（台灣上映日對得上，或片名寫了重映、修復）→ 其他同名舊片或像的片名（語言要對，標 `w`，之後會再比對）。執行紀錄最後會列出 TMDB 找不到、不太有把握的片
- 新的片馬上抓；抓過的輪流更新：上映中約 6 小時、即將上映一天、票房榜一週、經典榜一個月（TMDB 規定最多存六個月）。離開清單的片一週後刪掉
- TMDB 連不上或金鑰失效時沿用上次的資料。手動執行時勾「全部重新比對」會整批重抓一次
- 金鑰只能放在 Secret：不要寫進網頁、資料檔或執行紀錄

## 場次資料

`.github/workflows/showtimes.yml` 每兩小時執行 `scripts/scrape.mjs`，有變動時更新 `data/taipei.json`、`data/taichung.json`、`data/tainan.json`（App 只下載選到的那一區）和 `data/areas.json`（各區影城數，選單用）。只抓一區：`node scripts/scrape.mjs taipei`。

- 秀泰影城（台中站前、文心、麗寶，台北大巨蛋、欣欣、土城、樹林，台南仁德）：讀秀泰官網的公開資料，有確切廳號，通常公布約一週的場次
- 日日新、親親、時代：各自的官網（`scripts/sources.mjs`），官網有公布的日期用官網，沒有的日期用開眼
- 威秀（台中、台北、新北、台南各館）、王牌：官網擋國外主機，經 Google Cloud 台灣機房的代抓服務（`relay/`）讀取，約一週；需要 GitHub secrets `RELAY_URL`、`RELAY_TOKEN`。威秀常常一陣一陣連不上，所以失敗的排到最後，最多抓三輪，第三輪離上次失敗至少隔一分鐘；還是不行就用開眼，加上最多 12 小時內抓到的官網場次
- in89 豐原：官網的場次 API，有廳號，約一週
- 新光（台中、台南、台北獅子林、台北天母）：擋所有雲端主機，改由 iPhone「捷徑」定時抓場次頁、Base64 後上傳到同一個 Gist，排程再從 Gist 讀（內容讀原始檔，GitHub 的 API 只用來看更新時間；API 偶爾會被次數限制擋下，那次就照頁面上的日期判斷新舊）。一間一個檔：`skcinemas.html`（台中，cinemaId=1003）、`tainan.html`（台南，1002）、`taipei.html`（獅子林，1001）、`tianmu.html`（天母，1005）。超過 30 小時沒更新就用開眼
- 國賓（國賓大戲院、長春、新莊晶冠、林口昕境、淡水禮萊）：官網，有廳號，約公布到下週。官網同時收到多個請求會把不同影城的場次混在一起，所以一頁一頁排隊抓，並用廳名＋座位數檢查，不對就重抓
- 美麗華大直：官網，一頁就有全部場次（一般、特別場各一頁）
- 喜樂時代南港、永和：官網的場次 API，有廳號。一部片一天要問一次，所以今明兩天每次更新，之後的日期約 6 小時更新一次（`farAt`），中間沿用上次的；西門今日店還沒加入他們的新網站，用開眼
- 其他影城（美麗新、哈拉、百老匯、喜樂時代今日店…）：開眼電影網，通常只有今明兩天，只標特別廳種類、沒有廳號
- 不收二輪戲院（全球影城、景美佳佳、台南全美），早就上映過的片會被當成「即將上映」
- 任何官網讀取失敗都會自動改用開眼的資料；開眼還沒有的日期，沿用最多 12 小時內抓到的官網場次（秀泰也是）
- 秀泰官網 2026/12/26 起拒絕排程（HTTP 403）：每次先試官網，被拒絕就讀 iPhone「捷徑」存到 Gist 的同一份資料（`showtimes.json`，`https://capi.showtimes.com.tw/4/app/bootstrap` 的內容，跟新光同一個捷徑、同一個 Gist，超過 30 小時沒更新就不用）
- 兩邊都讀不到時用開眼，開眼沒有廳號，站前秀泰就看不出 1 館、2 館：用上次官網的廳號補回同一場，補好的存在場次檔裡接著用；SCREENX、4DX 這類固定在同一個廳的，新的場次也補得到。官網恢復後會自動改回讀官網
- 開眼和官網的片名差很多的片（「復仇者聯盟5」和「復仇者聯盟：末日崛起」）：平常靠秀泰官網的英文片名連起來，讀不到時用 TMDB 的台灣片名認，不然會變成兩部
- 影城會在片名後面加字（「彩蛋版」「元旦場」「彩蛋版【末日模式】」）：拆下來變成場次標籤，片名只留原本的；看不懂的字就用 TMDB 的台灣片名。票房頁除了比片名也比 TMDB 編號，片名寫得不一樣也找得到場次

也可以在 GitHub 的 Actions 頁面手動執行「更新場次（台北、台中、台南）」。

## 特殊廳票價

`.github/workflows/prices.yml` 每月 1、15 號執行 `scripts/prices.mjs`，讀各影城官網的全票，存成 `data/prices.json`，顯示在「選特殊廳」的卡片右下角。`halls` 是 2D 全票、`d3` 是 3D 全票（廳 → 影城 → 票價），`long` 是片長加價。App 照卡片上每一場的版本和片長，算出那一場的全票，不一樣就寫範圍。

- 秀泰：官網的公開資料；美麗華、國賓：官網的票價頁；威秀：官網的影城介紹頁（經代抓服務）
- 官網票價表上的是基本價，片長 150 分（含）以上要 +20，之後每多 30 分再 +10（威秀、美麗華寫在票價表下面，國賓是一則公告）
- 秀泰的加價寫在官網「票價說明」頁的表格下面（寫死在網頁程式裡，公開資料沒有，所以是手動寫的）：3D +60（大巨蛋 +70），片長超過 2.5／3／3.5 小時 +20／+30／+40，HFR +10（還沒有這種場次，沒算）
- 新光官網擋雲端主機，讀不到，票價手動寫在 `scripts/prices.mjs` 的 `SKC`（2026/12/24）。官網改價時要自己改；「影城介紹」裡有一張是團體票價，不是全票
- 網路訂票的手續費（每張 20 元左右）不算在內
- 這次讀不到的影城沿用上次的；跟上次差太多（少四成或多七成）當成讀錯，不改
- 沒有官方票價可讀的顯示「—」，並列在卡片下面：豐原 in89 的 BOOM、日日新的至尊廳、台中站前秀泰的 4DX／ULTRA 4DX（官網票價表沒列）
- INFINITY VISION 是大銀幕的認證標章，沒有自己的票價，寫「依影廳」

## 檔案

- `index.html`：頁面骨架
- `app.js`：所有功能
- `install.js`：用瀏覽器打開時的「加到主畫面」教學頁（樣式也在裡面，不用 `style.css`）
- `style.css`：樣式
- `assets/`：圖示、街景、影城標誌（風格和產生方式寫在 `CLAUDE.md`）
- `scripts/scrape.mjs`：場次抓取程式（開眼、秀泰）
- `scripts/sources.mjs`：其他影城官網的場次解析
- `scripts/tmdb.mjs`：電影資料（海報、介紹、評分）抓取程式
- `scripts/prices.mjs`：特殊廳官方票價抓取程式
- `relay/`：台灣機房的代抓服務（Google Cloud Run）
- `data/taipei.json`、`data/taichung.json`、`data/tainan.json`：各區場次資料（自動更新）
- `vendor/qrcode.js`：QR Code 產生器（qrcode-generator，MIT 授權）
- `manifest.webmanifest`、`*.png`：主畫面圖示設定

電影資料來自 TMDB。This product uses the TMDB API but is not endorsed or certified by TMDB.

## 版本號
每次推上去都要同時更新：`app.js` 的 `APP_VERSION`、`version.json`、`index.html` 裡 `app.js?v=` / `style.css?v=` / `install.js?v=` 的參數（有改到的才要換）。
App 打開、回到前景、回首頁時會讀 `version.json`（加時間參數繞過 GitHub Pages 快取），發現新版就換網址重新載入一次。

## 補充評分（選好評）
`scripts/boxoffice.mjs` 由 `.github/workflows/boxoffice.yml` 每天檢查國家影視聽中心的全國票房開放資料（官方約每週公布），輸出 `data/boxoffice.json`；每期票房由兩次公布的累計相減。

`scripts/imdb-recent.mjs` 由 `.github/workflows/imdb.yml` 每天整理近 3 年電影（評分人數 ≥ 100）的 IMDb 分數，輸出 `data/imdb.json`；選到的區域沒有場次的片（已下檔、沒上映）打開電影介紹時，用 IMDb 編號查這張表顯示 IMDb 分數。`scripts/ratings.mjs` 查三個區域在演的片（OMDb 免費額度一天 1,000 次，舊片一天只查一次），下檔的片保留評分半年（IMDb 分數持續用資料集更新）。

`scripts/classics.mjs` 由 `.github/workflows/classics.yml` 每月 1、15 號（約兩週一次）讀 IMDb 官方資料集（title.ratings、title.basics，串流讀取），用加權分數算出前 250 名電影，OMDb 補爛番茄、Metacritic、國家、海報（存 60 天），輸出 `data/classics.json`。中文片名與 TMDB 海報由 `scripts/tmdb.mjs` 用 IMDb 編號查。

`scripts/ratings.mjs` 由 `.github/workflows/ratings.yml` 每 6 小時跑一次（PTT 一天搜兩次），輸出 `data/ratings.json`：
- IMDb：開眼電影頁上的 IMDb 編號／英文片名 → OMDb API。需要在 repo 的 Settings → Secrets → Actions 加上 `OMDB_KEY`（免費金鑰：https://www.omdbapi.com/apikey.aspx），沒設定就只抓 PTT。
- PTT：movie 版搜尋片名主標題，只算標題有雷標籤的原文心得（好雷／普好雷＝正面、普雷＝中性、普負雷／負雷／爛雷＝負面），只算上映前 45 天之後的文章，少於 5 篇 App 不顯示。
