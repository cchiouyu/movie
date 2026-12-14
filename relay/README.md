# 台灣代抓服務（relay）

新光、威秀、王牌的官網擋國外主機，GitHub Actions 抓不到。
這個小服務部署在 Google Cloud Run 台灣機房（asia-east1），只替排程抓這三個網站：

- 需要 `x-relay-token` 標頭，值要等於環境變數 `RELAY_TOKEN`
- 只允許 `ALLOW_HOSTS` 裡的網站（預設：威秀、新光、王牌），只能 https
- 用法：`GET /?url=<要抓的網址>`，`GET /health` 檢查是否在線

GitHub Actions 透過 repo secrets `RELAY_URL`、`RELAY_TOKEN` 呼叫它。
- 部署：在 Google Cloud Shell 執行 `relay/deploy.sh`（部署到 asia-east1、設定預算通知，最後印出要存到 GitHub 的 RELAY_URL、RELAY_TOKEN）
