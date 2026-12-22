#!/bin/bash
# Kanju 服务管理脚本：统一 start / stop / status / restart
# 兼容 Linux（bash + 标准 coreutils / procps-ng）。
set -e

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"

PORT="28088"
BIN="./kanju"
PID_FILE="./kanju.pid"
LOG_FILE="./kanju.log"

# 仅 start / restart 需要二进制就绪
require_binary() {
    if [ ! -x "$BIN" ]; then
        echo ">>> kanju 不存在或不可执行，先构建: ./deploy/build.sh release"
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
    # pgrep -f 匹配完整命令行（如 "./kanju -p 28088 --trust-proxy"）：
    # 旧正则的 $ 锚点要求 kanju 是命令行结尾——加了启动参数后永远匹配
    # 不到，pidfile 丢失时 stop/stop 失效。改为匹配 [./]kanju + 空格/
    # 行尾（容纳后续参数），且不会误伤 kanju.sh（.sh 后缀不满足 \b 词界
    # 后接空格或行尾的 kanju 形态；用 [[:space:]]|$ 显式排除）。
    pid="$(pgrep -f '[./]kanju([[:space:]]|$)' | head -1)"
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

    local args=()
    args+=("-p" "$PORT")
    # 生产部署位于 nginx 反代之后（外部端口 → 127.0.0.1:28088）：
    # 不开 --trust-proxy 时所有请求的 clientIP 都是 127.0.0.1，登录/注册/
    # 搜索限流退化为全站共享桶（正常用户被误伤、攻击者一键锁死全站）。
    # 开启后 clientIP 取 XFF 从右往左第一个非空段（nginx 追加的真实 IP），
    # 客户端伪造的段在最前不会被采信。非反代直连部署可注释掉这一行。
    args+=("--trust-proxy")

    echo ">>> 启动 kanju ${args[*]} ..."
    # setsid --fork 完全脱离 SSH 会话的进程组/会话：部分服务器（systemd
    # LogindKillProcess / cgroup 按会话清理）会在 SSH 连接结束时杀掉会话内
    # 所有进程——nohup 只挡 SIGHUP，挡不住 cgroup 级清理。部署脚本经 ssh
    # 执行 restart 后服务随即死亡（日志显示 running 但进程消失）的根因即此。
    # 【必须 --fork】直接 setsid 在 bash 后台子进程（已是进程组长）上会
    # EPERM 失败并静默退化成普通执行，setsid 形同虚设；--fork 强制创建
    # 新会话。确认 $! 记录的是 setsid 的 pid（fork 后新进程 pid 略有差异，
    # 但 is_running 的 pgrep 兜底会修正 pidfile）。
    # setsid 老版兼容写法（util-linux 2.23 无 --fork）：bash 后台子进程可能
    # 已是进程组长，setsid 遇 EPERM 会静默退化——用 sh -c 包一层，让
    # setsid 的调用者必然不是组长，从而成功创建新会话。
    # setsid 双层启动（老版 util-linux 兼容，实测本服务器生效）：
    # 单层 setsid 在非交互 bash 后台 job 里会因「调用者已是进程组长」
    # 静默 EPERM 退化，进程留在 SSH 会话 scope 内——会话结束被 systemd
    # 清理，服务秒死（部署后健康检查全失败的根因）。双层 setsid：
    # 第一层作为 bash 子进程（非组长）成功创建新会话并 exec 第二层，
    # 第二层 EPERM 退化 exec 目标——进程最终在新会话中，实测会话关闭
    # 后 60s+ 存活。
    setsid setsid nohup "$BIN" "${args[@]}" > "$LOG_FILE" 2>&1 < /dev/null &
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
