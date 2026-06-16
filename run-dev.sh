#!/usr/bin/env bash
# 本機 dev：DEV_FAKE_USER bypass，瀏覽器直接玩（不需 bot token）
set -euo pipefail
cd "$(dirname "$0")"

export DEV_FAKE_USER="${DEV_FAKE_USER:-99}"
export PORT="${PORT:-8787}"

echo "dev server：http://localhost:${PORT}/?dev_user=99"
exec bun run server/src/index.ts
