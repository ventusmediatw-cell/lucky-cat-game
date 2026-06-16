#!/usr/bin/env bash
# 正式一鍵起服：build web → 起 server → cloudflared tunnel → setChatMenuButton
set -euo pipefail
cd "$(dirname "$0")"

# 載入 .env（若存在）
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

if [ -z "${BOT_TOKEN:-}" ]; then
  echo "錯誤：BOT_TOKEN 未設定（請寫入 .env 或以環境變數提供）" >&2
  exit 1
fi

PORT="${PORT:-8787}"

# 正式環境硬關 dev bypass：即使 .env 誤留 DEV_FAKE_USER，?dev_user 也失效
export NODE_ENV=production

# build 前端
(cd web && bun install && bun run build)

# 起 server
bun run server/src/index.ts &
SERVER_PID=$!

# cloudflared quick tunnel 背景跑，URL 從輸出（stderr）解析
TUNNEL_LOG="$(mktemp -t lucky-cat-tunnel)"
cloudflared tunnel --url "http://localhost:${PORT}" >"$TUNNEL_LOG" 2>&1 &
TUNNEL_PID=$!

cleanup() {
  kill "$SERVER_PID" "$TUNNEL_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

# 等 trycloudflare URL（最多 30 秒）
PUBLIC_URL=""
for _ in $(seq 1 30); do
  PUBLIC_URL="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$TUNNEL_LOG" | head -1 || true)"
  [ -n "$PUBLIC_URL" ] && break
  sleep 1
done
if [ -z "$PUBLIC_URL" ]; then
  echo "錯誤：30 秒內未取得 trycloudflare URL，tunnel log：$TUNNEL_LOG" >&2
  exit 1
fi
echo "PUBLIC_URL：$PUBLIC_URL"

# 以 tunnel URL 設定 bot 的 menu button
HTTP_CODE="$(curl -s -o /tmp/lucky-cat-menubtn.json -w '%{http_code}' \
  "https://api.telegram.org/bot${BOT_TOKEN}/setChatMenuButton" \
  -H 'Content-Type: application/json' \
  -d "{\"menu_button\":{\"type\":\"web_app\",\"text\":\"🐱 開玩\",\"web_app\":{\"url\":\"${PUBLIC_URL}\"}}}")"
if [ "$HTTP_CODE" != "200" ]; then
  echo "警告：setChatMenuButton 失敗（HTTP ${HTTP_CODE}），回應見 /tmp/lucky-cat-menubtn.json" >&2
else
  echo "menu button 已設定 ✅"
fi

echo ""
echo "完成！去 Telegram 打開你的 bot，點左下角「🐱 開玩」即可遊玩。"
echo "（Ctrl-C 結束會自動收掉 server 與 tunnel）"

wait "$SERVER_PID"
