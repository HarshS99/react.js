#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PIDS=()

cleanup() {
  echo ""
  echo "[almanet] Shutting down services..."
  for pid in "${PIDS[@]:-}"; do
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "[almanet] Starting Python FastAPI agent-service on :8000..."
(
  cd "$ROOT_DIR/agent-service"
  exec .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
) &
PIDS+=("$!")

echo "[almanet] Starting Node.js Express api-gateway on :4000..."
(
  cd "$ROOT_DIR/api-gateway"
  exec node src/server.js
) &
PIDS+=("$!")

echo "[almanet] Starting Next.js web frontend on :3000..."
(
  cd "$ROOT_DIR/web"
  exec ./node_modules/.bin/next dev -H 127.0.0.1 -p 3000
) &
PIDS+=("$!")

echo "[almanet] All services launched:"
echo "  - Web UI:          http://127.0.0.1:3000"
echo "  - Node Gateway:    http://127.0.0.1:4000/api/health"
echo "  - Python Agents:   http://127.0.0.1:8000/health"
wait
