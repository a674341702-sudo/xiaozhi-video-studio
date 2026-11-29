#!/usr/bin/env bash
set -euo pipefail

YOVOICE_BIN="${YOVOICE_BIN:-/opt/yovoice/yovoice}"
YOVOICE_DATA_DIR="${YOVOICE_DATA_DIR:-/mnt/workspace/yovoice-data}"
YOVOICE_API_TOKEN="${YOVOICE_API_TOKEN:-}"
mkdir -p "$YOVOICE_DATA_DIR"

if [[ ! -x "$YOVOICE_BIN" ]]; then
  echo "yovoice CLI not found at $YOVOICE_BIN" >&2
  exit 1
fi

# Engine and model downloads use the CPU runtime and ModelScope model source.
"$YOVOICE_BIN" setup --backend cpu --data-dir "$YOVOICE_DATA_DIR"
"$YOVOICE_BIN" models download kokoro-1.1-zh-q8 --source modelscope --data-dir "$YOVOICE_DATA_DIR"

if [[ -z "$YOVOICE_API_TOKEN" ]]; then
  YOVOICE_API_TOKEN="$(python -c 'import secrets; print(secrets.token_hex(32))')"
fi
export YOVOICE_API_TOKEN
export XIAOZHI_TTS_ENGINE=kokoro
export YOVOICE_API_URL="${YOVOICE_API_URL:-http://127.0.0.1:8081}"

"$YOVOICE_BIN" serve --data-dir "$YOVOICE_DATA_DIR" --listen 127.0.0.1:8081 --generation-timeout 5m &
YOVOICE_PID=$!
cleanup() {
  kill "$YOVOICE_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

READY=0
for attempt in $(seq 1 90); do
  if curl -fsS -H "Authorization: Bearer $YOVOICE_API_TOKEN" "$YOVOICE_API_URL/v1/status" >/dev/null; then
    READY=1
    break
  fi
  if ! kill -0 "$YOVOICE_PID" 2>/dev/null; then
    echo "yovoice inference service exited during startup" >&2
    exit 1
  fi
  sleep 1
done

if [[ "$READY" -ne 1 ]]; then
  echo "yovoice inference service did not become ready within 90 seconds" >&2
  exit 1
fi

exec uvicorn app:app --host 0.0.0.0 --port 7860 --workers 1
