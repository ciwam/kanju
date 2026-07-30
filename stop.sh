#!/bin/bash
# 停止 Kanju Go 服务
set -e

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"

PID_FILE="./kanju.pid"

if [ ! -f "$PID_FILE" ]; then
    echo ">>> 未找到 $PID_FILE，尝试按进程名查找..."
    pkill -f "dist/kanju" || echo ">>> 没有运行中的 kanju 进程"
    exit 0
fi

PID="$(cat "$PID_FILE")"
if kill -0 "$PID" 2>/dev/null; then
    echo ">>> 停止 kanju (pid $PID) ..."
    kill "$PID"
    for i in $(seq 1 10); do
        if ! kill -0 "$PID" 2>/dev/null; then
            break
        fi
        sleep 1
    done
    if kill -0 "$PID" 2>/dev/null; then
        echo ">>> 优雅关闭超时，执行 kill -9 $PID"
        kill -9 "$PID" || true
    fi
    echo ">>> 已停止"
else
    echo ">>> 进程 $PID 不存在"
fi

rm -f "$PID_FILE"
