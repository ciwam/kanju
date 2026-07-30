#!/bin/bash
# 查询 Kanju 服务状态
APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"

PID_FILE="./kanju.pid"

if [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
    echo "kanju is started (pid $(cat "$PID_FILE"))"
    exit 0
else
    # 兜底：按进程名查找
    PID="$(pgrep -f 'dist/kanju' | head -1)"
    if [ -n "$PID" ]; then
        echo "kanju is started (pid $PID)"
        exit 0
    fi
fi

echo "kanju is stopped"
exit 0
