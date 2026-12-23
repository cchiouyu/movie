#!/bin/bash
# 在 Google Cloud Shell 執行：把代抓服務部署到台灣機房，並設定預算通知
set -e
PROJECT=$(gcloud config get-value project 2>/dev/null)
if [ -z "$PROJECT" ]; then
  PROJECT=$(gcloud projects list --format='value(projectId)' --limit=1)
  gcloud config set project "$PROJECT"
fi
echo "== 專案：$PROJECT"

echo "== 啟用需要的服務（第一次約 1 分鐘）"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com billingbudgets.googleapis.com

echo "== 給建置用的服務帳號權限（新專案預設可能沒有）"
NUM=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
SA="$NUM-compute@developer.gserviceaccount.com"
for ROLE in roles/run.builder roles/logging.logWriter roles/artifactregistry.writer roles/storage.objectViewer; do
  gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$SA" --role="$ROLE" --condition=None --quiet >/dev/null \
    && echo "  OK $ROLE" || echo "  （$ROLE 設定失敗，繼續）"
done
sleep 20

# 已經部署過就沿用原本的金鑰（GitHub 上存的不用改）
TOKEN=$(gcloud run services describe movie-relay --region asia-east1 --format=json 2>/dev/null | python3 -c '
import json,sys
try:
  for e in json.load(sys.stdin)["spec"]["template"]["spec"]["containers"][0].get("env",[]):
    if e["name"]=="RELAY_TOKEN": print(e["value"])
except Exception: pass')
OLD=1
if [ -z "$TOKEN" ]; then TOKEN=$(openssl rand -hex 24); OLD=0; fi
echo "== 部署代抓服務到台灣機房 asia-east1（約 2～3 分鐘）"
cd "$(dirname "$0")"
gcloud run deploy movie-relay --source . --region asia-east1 \
  --allow-unauthenticated --max-instances 1 --memory 256Mi --cpu 1 \
  --set-env-vars "RELAY_TOKEN=$TOKEN" --quiet || {
  echo; echo "== 部署失敗，以下是建置紀錄最後幾行（請截圖給 Claude）"
  BID=$(gcloud builds list --region asia-east1 --limit 1 --format='value(id)')
  gcloud builds log "$BID" --region asia-east1 2>&1 | tail -25
  exit 1
}
URL=$(gcloud run services describe movie-relay --region asia-east1 --format='value(status.url)')

echo "== 設定預算通知（超過門檻會寄信給你）"
# 只算這個專案的花費；沒指定專案的話，同一個帳單帳戶的其他服務（例如 Gemini API）也會算進來
BA=$(gcloud billing projects describe "$PROJECT" --format='value(billingAccountName)' | sed 's|billingAccounts/||')
CUR=$(gcloud billing accounts describe "$BA" --format='value(currencyCode)' 2>/dev/null || echo USD)
if [ "$CUR" = "TWD" ]; then AMT=30TWD; else AMT=1USD; fi
if gcloud billing budgets list --billing-account="$BA" --format='value(displayName)' 2>/dev/null | grep -q 'movie-relay'; then
  echo "（已經有預算通知，略過）"
else gcloud billing budgets create --billing-account="$BA" --display-name="movie-relay 預算" \
  --filter-projects="projects/$PROJECT" --budget-amount="$AMT" --threshold-rule=percent=0.5 --threshold-rule=percent=1.0 \
  && echo "預算通知：$AMT" || echo "（預算通知沒設定成功，可以之後在「帳單 → 預算與快訊」手動設定）"
fi

echo "== 測試"
curl -s "$URL/health"; echo
echo
if [ "$OLD" = 1 ]; then
  echo "=============================================="
  echo "更新完成！金鑰沒變，GitHub 上的設定不用改。"
  echo "=============================================="
  exit 0
fi
echo "=============================================="
echo "完成！請把下面兩個值存到 GitHub："
echo "repo → Settings → Secrets and variables → Actions → New repository secret"
echo
echo "名稱 RELAY_URL"
echo "值   $URL"
echo
echo "名稱 RELAY_TOKEN"
echo "值   $TOKEN"
echo "=============================================="
