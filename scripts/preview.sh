#!/bin/sh
# 本地静态预览：从仓库根目录启动 python3 http.server
# 用法：
#   ./scripts/preview.sh            # 默认 http://localhost:4173/
#   PORT=8080 ./scripts/preview.sh  # 用环境变量改端口
#   ./scripts/preview.sh 8080       # 或用参数改端口
set -eu

cd "$(dirname "$0")/.."

PORT="${1:-${PORT:-4173}}"
HOST="${HOST:-127.0.0.1}"

case "$PORT" in
  ''|*[!0-9]*)
    echo "preview.sh: 端口必须是数字：$PORT" >&2
    exit 2
    ;;
esac

if ! command -v python3 >/dev/null 2>&1; then
  echo "preview.sh: 需要 python3" >&2
  exit 1
fi

printf 'Preview: http://localhost:%s/\n' "$PORT"
printf 'Serving: %s\n' "$(pwd)"
printf 'Press Ctrl-C to stop.\n'

# 让子进程忽略 SIGINT，由脚本统一清理，Ctrl-C 停止时不打印 Python traceback
(
  trap '' INT
  exec python3 -m http.server "$PORT" --bind "$HOST"
) &
SERVER_PID=$!

STOPPED=0
cleanup() {
  STOPPED=1
  kill "$SERVER_PID" 2>/dev/null || true
  wait "$SERVER_PID" 2>/dev/null || true
}
trap 'cleanup; echo; echo "Preview stopped."; exit 0' INT TERM
trap 'cleanup' EXIT HUP

wait "$SERVER_PID" || true
if [ "$STOPPED" -eq 0 ]; then
  echo "preview.sh: 预览服务器已退出" >&2
  exit 1
fi
