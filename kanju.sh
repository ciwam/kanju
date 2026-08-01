#!/bin/bash
# Kanju 服务管理脚本：统一 start / stop / status / restart
# 兼容 Linux（bash + 标准 coreutils / procps-ng）。
set -e

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"

PORT="${PORT:-28088}"
BIN="./kanju"
PID_FILE="./kanju.pid"
LOG_FILE="./kanju.log"

# 仅 start / restart 需要二进制就绪
require_binary() {
    if [ ! -x "$BIN" ]; then
        echo ">>> kanju 不存在或不可执行，先构建: ./build.sh release"
        exit 1
    fi
}

# 判断是否在运行；运行中则把 PID 输出到 stdout 并返回 0，否则返回 1。
# 优先信任 PID 文件，失败兜底按二进制路径匹配（pgrep 来自 procps-ng，主流发行版自带）。
# 正则 [./]kanju$ 匹配 ./kanju 与 /opt/kanju/kanju，且不会误匹配 kanju.sh 脚本。
is_running() {
    if [ -f "$PID_FILE" ]; then
        local pid
        pid="$(cat "$PID_FILE" 2>/dev/null || true)"
        if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
            echo "$pid"
            return 0
        fi
    fi
    local pid
    pid="$(pgrep -f '[./]kanju$' | head -1)"
    if [ -n "$pid" ]; then
        echo "$pid"
        return 0
    fi
    return 1
}

do_start() {
    require_binary

    local pid
    pid="$(is_running || true)"
    if [ -n "$pid" ]; then
        echo ">>> kanju 已在运行 (pid $pid)"
        exit 0
    fi

    # 静态资源已编译进二进制，生产环境无需 STATIC_DIR。
    # 仅在显式设置 STATIC_DIR 且该目录存在时，才从磁盘加载（开发热更新用）。
    export PORT="$PORT"
    if [ -n "${STATIC_DIR:-}" ] && [ -d "${STATIC_DIR}" ]; then
        export STATIC_DIR
        log_info "使用磁盘静态目录覆盖: $STATIC_DIR"
    else
        unset STATIC_DIR 2>/dev/null || true
    fi
    export KANJU_DB="${KANJU_DB:-data/kanju.db}"

    echo ">>> 启动 kanju (PORT=$PORT, STATIC_DIR=$STATIC_DIR) ..."
    # nohup 内部 exec 目标进程，$! 即为真实进程 PID
    nohup "$BIN" > "$LOG_FILE" 2>&1 &
    echo "$!" > "$PID_FILE"
    sleep 1

    local new_pid
    new_pid="$(cat "$PID_FILE" 2>/dev/null || true)"
    if [ -n "$new_pid" ] && kill -0 "$new_pid" 2>/dev/null; then
        echo ">>> kanju 已启动 (pid $new_pid)"
    else
        echo ">>> 启动失败，查看 $LOG_FILE"
        rm -f "$PID_FILE"
        exit 1
    fi
}

do_stop() {
    local pid
    pid="$(is_running || true)"
    if [ -z "$pid" ]; then
        echo ">>> kanju 未运行"
        rm -f "$PID_FILE"
        return 0
    fi

    echo ">>> 停止 kanju (pid $pid) ..."
    kill "$pid" 2>/dev/null || true
    local i
    for i in $(seq 1 10); do
        if ! kill -0 "$pid" 2>/dev/null; then
            break
        fi
        sleep 1
    done
    if kill -0 "$pid" 2>/dev/null; then
        echo ">>> 优雅关闭超时，执行 kill -9 $pid"
        kill -9 "$pid" 2>/dev/null || true
        for i in $(seq 1 5); do
            if ! kill -0 "$pid" 2>/dev/null; then
                break
            fi
            sleep 1
        done
    fi
    rm -f "$PID_FILE"
    echo ">>> 已停止"
}

do_status() {
    local pid
    pid="$(is_running || true)"
    if [ -n "$pid" ]; then
        # 首行保持 "kanju is started (pid N)" 格式，供 deploy.sh 解析
        echo "kanju is started (pid $pid)"
    else
        echo "kanju is stopped"
    fi
}

do_restart() {
    do_stop
    sleep 1
    do_start
}

show_help() {
    echo "用法: $0 {start|stop|status|restart}"
    echo ""
    echo "  start    启动服务（后台 nohup 运行）"
    echo "  stop     停止服务（优雅关闭，超时 kill -9）"
    echo "  status   查询运行状态"
    echo "  restart  重启服务"
}

case "${1}" in
    start)   do_start ;;
    stop)    do_stop ;;
    status)  do_status ;;
    restart) do_restart ;;
    *)       show_help; exit 1 ;;
esac
