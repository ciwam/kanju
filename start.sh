#!/bin/bash
# 启动 Kanju Go 服务（前台/后台均可由此脚本管理）
set -e

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"

PORT="${PORT:-28088}"
BIN="./dist/kanju"
PID_FILE="./kanju.pid"
LOG_FILE="./kanju.log"

if [ ! -x "$BIN" ]; then
    echo ">>> kanju 不存在，先构建: ./build.sh backend"
    exit 1
fi

if [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
    echo ">>> kanju 已在运行 (pid $(cat "$PID_FILE"))"
    exit 0
fi

# 静态目录默认 web-react/dist（已构建），如未构建则前端走 vite 开发服务器
export PORT="$PORT"
export STATIC_DIR="${STATIC_DIR:-web-react/dist}"
export KANJU_DB="${KANJU_DB:-data/kanju.db}"

echo ">>> 启动 kanju (PORT=$PORT, STATIC_DIR=$STATIC_DIR) ..."
nohup "$BIN" > "$LOG_FILE" 2>&1 &
echo $! > "$PID_FILE"
sleep 1
if kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
    echo ">>> kanju 已启动 (pid $(cat "$PID_FILE"))"
else
    echo ">>> 启动失败，查看 $LOG_FILE"
    exit 1
fi
