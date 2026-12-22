#!/usr/bin/env bash
# 把 web-app 的生产产物同步进套壳的 assets/www。
# 用法：bash scripts/sync-web-assets.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WEB="$ROOT/web-app"
DEST="$ROOT/android-shell/app/src/main/assets/www"

echo "==> 构建 web-app"
cd "$WEB"
npm run build

echo "==> 清空并复制 dist → assets/www"
rm -rf "$DEST"
mkdir -p "$DEST"
cp -r "$WEB/dist/." "$DEST/"

echo "==> 完成：$(du -sh "$DEST" | cut -f1) → $DEST"
