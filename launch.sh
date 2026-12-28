#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

PORT="${PORT:-4173}"
REBUILD="${REBUILD:-0}"

CC_BIN="${CC:-gcc}"
if ! command -v "$CC_BIN" >/dev/null 2>&1; then
  if command -v clang >/dev/null 2>&1; then
    CC_BIN="clang"
  else
    echo "Error: C11 compiler (gcc or clang) not found." >&2
    exit 1
  fi
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 18+ is required." >&2
  exit 1
fi

mkdir -p build

if [[ "$REBUILD" == "1" || ! -x "build/pbwt-studio-api" ]]; then
  echo "[1/3] Compiling C11 PBWT Studio backend..."
  "$CC_BIN" -std=c11 -Wall -Wextra -Wpedantic -O2 -Iinclude -Ibench -Isrc \
    -o build/pbwt-studio-api \
    src/studio_api.c src/studio_json.c src/top_k.c src/tree.c src/number.c \
    src/panel.c src/pbwt.c src/query.c bench/brute_force.c
fi

if [[ "$REBUILD" == "1" || ! -x "build/pbwt" ]]; then
  "$CC_BIN" -std=c11 -Wall -Wextra -Wpedantic -O2 -Iinclude -Ibench -Isrc \
    -o build/pbwt \
    src/main.c src/top_k.c src/tree.c src/number.c \
    src/panel.c src/pbwt.c src/query.c bench/brute_force.c
fi

if [[ ! -d "frontend/node_modules" ]]; then
  echo "[2/3] Installing frontend dependencies..."
  npm --prefix frontend install
fi

if [[ "$REBUILD" == "1" || ! -f "frontend/dist/index.html" ]]; then
  echo "[2/3] Building PBWT Studio frontend production bundle..."
  npm --prefix frontend run build
fi

echo "[3/3] Starting PBWT Studio at http://127.0.0.1:${PORT} (Press Ctrl+C to stop)..."
HOST="127.0.0.1" PORT="$PORT" exec node server/server.mjs
