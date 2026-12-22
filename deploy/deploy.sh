#!/bin/bash
#
# Kanju 远程部署脚本
#
# 流程：SSH 密码检查 → 服务器连通性检查 → 自动构建 release 包 →
#       停止远程服务 → 备份旧二进制 → 上传产物 →
#       校验并替换服务管理脚本(kanju.sh) → 重启服务 → 健康检查
#
# 注意：
#  - 上传新二进制前必须先停止远程正在运行的服务，否则 Linux 会因
#    "Text file busy"(ETXTBSY) 拒绝覆盖正在执行的可执行文件。
#  - 上传前会自动把旧二进制备份到临时目录（/opt/kanju/tmp/kanju.年月日时分秒），便于回滚。
#
# 用法：export SSHPASS=<远程密码> && ./deploy/deploy.sh deploy
#
set -euo pipefail

# ============================================================
# 日志函数（先定义，配置校验要用）
# ============================================================
log_info()  { echo ">>> [INFO]  $*"; }
log_ok()    { echo ">>> [OK]    $*"; }
log_error() { echo ">>> [ERROR] $*" >&2; }

# ============================================================
# 配置
# ============================================================
# 脚本可能从仓库根或 deploy/ 目录执行：以脚本自身位置为基准定位仓库根。
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# 服务器信息从 deploy/deploy.env 读取（本地私有文件，不入库）：
#   SSH_HOST=qing@10.66.66.1
#   SSH_PORT=22
# 环境变量 SSH_HOST/SSH_PORT 优先于 env 文件。
ENV_FILE="$SCRIPT_DIR/deploy.env"
if [ -f "$ENV_FILE" ]; then
    # shellcheck disable=SC1091
    source "$ENV_FILE"
fi
SSH_HOST="${SSH_HOST:-}"
SSH_PORT="${SSH_PORT:-22}"
if [ -z "$SSH_HOST" ]; then
    log_error "未配置服务器地址！"
    log_error "请创建 $ENV_FILE（不入库）并写入："
    log_error '  SSH_HOST=<user@host>'
    log_error '  SSH_PORT=<port>'
    exit 1
fi
REMOTE_DIR="/opt/kanju"
REMOTE_TMP="/opt/kanju/tmp"
SERVICE_SCRIPT="$SCRIPT_DIR/kanju.sh"   # 服务管理脚本（仓库内 deploy/）
REMOTE_SCRIPT="kanju.sh"                # 远程侧固定文件名（/opt/kanju/kanju.sh）
LOCAL_BUILD="$SCRIPT_DIR/build.sh"      # 本地构建脚本
REMOTE_HEALTH_URL="http://localhost:28088/actuator/health"

show_help() {
    echo "用法: $0 {deploy}"
    echo ""
    echo "  deploy   自动构建并部署到远程服务器 ${SSH_HOST}:${REMOTE_DIR}"
    echo ""
    echo "环境变量:"
    echo "  SSHPASS   远程服务器 SSH 密码（必填，sshpass -e 读取）"
    echo "  SSH_PASS  同上（SSHPASS 未设置时的兼容别名）"
}

# ============================================================
# 1. SSH 密码环境检查
# ============================================================
check_sshpass() {
    # 兼容 SSH_PASS 别名
    if [ -z "${SSHPASS:-}" ] && [ -n "${SSH_PASS:-}" ]; then
        export SSHPASS="$SSH_PASS"
    fi
    if [ -z "${SSHPASS:-}" ]; then
        log_error "未设置 SSH 密码环境变量，无法部署！"
        log_error "请先执行: export SSHPASS=<远程服务器密码>"
        log_error "(也支持别名 SSH_PASS)"
        exit 1
    fi
    log_ok "SSH 密码环境变量已就绪"
}

# SSH / SCP 命令（关闭主机密钥严格检查，便于自动化部署）
SSH_CMD="sshpass -e ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null ${SSH_HOST} -p${SSH_PORT}"
SCP_CMD="sshpass -e scp -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -P${SSH_PORT}"

# 可靠传输本地文件到远程目录：先 scp（重试 3 次），连续失败则回退 ssh+cat 流式写入，
# 彻底绕开远端 scp/SFTP 子系统异常。失败时输出真实错误而非吞掉。
# 用法: transfer <本地路径> <远程目录>
transfer() {
    local local_path="$1" remote_dir="$2"
    local base remote_path err_file="/tmp/kanju_scp_err"
    base="$(basename "$local_path")"
    remote_path="${remote_dir%/}/${base}"
    local attempt
    for attempt in 1 2 3; do
        if $SCP_CMD "$local_path" "${SSH_HOST}:${remote_dir}/" 2>"$err_file"; then
            return 0
        fi
        log_info "传输 ${base} 失败（第 ${attempt} 次），2s 后重试 ..."
        sleep 2
    done
    # 回退：通过 ssh 把本地文件流式写进远程（不依赖远端 scp/SFTP 子系统）
    log_info "scp 连续失败，回退 ssh+cat 传输 ${base} ..."
    if sshpass -e ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -p${SSH_PORT} \
        "${SSH_HOST}" "cat > '${remote_path}'" < "$local_path" 2>"$err_file"; then
        return 0
    fi
    log_error "传输 ${base} 失败: $(cat "$err_file" 2>/dev/null | tail -3)"
    return 1
}

# ============================================================
# 2. 服务器连通性检查
# ============================================================
check_server() {
    log_info "检查服务器连接 (${SSH_HOST}:${SSH_PORT}) ..."
    if ! $SSH_CMD "echo ok" >/dev/null 2>&1; then
        log_error "无法连接服务器 ${SSH_HOST}:${SSH_PORT}"
        log_error "请检查：网络连通性、SSH 端口、SSHPASS 密码是否正确"
        exit 1
    fi
    log_ok "服务器连接正常"
}

# ============================================================
# 3. 自动构建 release 包
# ============================================================
do_build() {
    log_info "开始构建 release 包 (${LOCAL_BUILD} release, 目标 linux/amd64) ..."
    if [ ! -x "$LOCAL_BUILD" ]; then
        log_error "未找到本地构建脚本: $LOCAL_BUILD"
        exit 1
    fi
    # 远程为 x64-Linux，交叉编译后端二进制（build.sh 内 CGO_ENABLED=0，纯静态可执行）
    # 前端为平台无关的 JS/CSS，不受 GOOS/GOARCH 影响
    if ! GOOS=linux GOARCH=amd64 "$LOCAL_BUILD" release; then
        log_error "release 构建失败，终止部署"
        exit 1
    fi
    log_ok "release 构建完成 (linux/amd64)"
}

# 本地 sha256（兼容 macOS / Linux）
hash_file() {
    local f="$1"
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum "$f" | awk '{print $1}'
    elif command -v shasum >/dev/null 2>&1; then
        shasum -a 256 "$f" | awk '{print $1}'
    else
        openssl sha256 -r "$f" | awk '{print $1}'
    fi
}

# 部署产物完整性检查
check_artifacts() {
    local needed=(dist/kanju web-react/dist "$SERVICE_SCRIPT")
    for f in "${needed[@]}"; do
        if [ ! -e "$f" ]; then
            log_error "缺少部署文件: $f，构建可能未完成"
            exit 1
        fi
    done
    log_ok "部署产物完整性检查通过"
}

# ============================================================
# 4. 停止远程服务（上传前，避免 ETXTBSY "Text file busy"）
# ============================================================
# 远程 kanju 若正在运行，Linux 不允许覆盖其可执行文件（ETXTBSY）。
# 必须在上传新二进制之前先停止进程。停止失败（如原本未运行、首次部署无脚本）
# 不阻断部署，故整体不 exit。
stop_remote_service() {
    log_info "停止远程运行中的 kanju 服务（避免覆盖运行中的二进制）..."
    # 优先用远程 kanju.sh stop；脚本不存在（首次部署）则 pkill 兜底。
    # pkill 正则 [./]kanju$ 匹配 ./kanju 与 /opt/kanju/kanju，且不误伤 kanju.sh 自身。
    $SSH_CMD "cd ${REMOTE_DIR} && { [ -x ./${REMOTE_SCRIPT} ] && ./${REMOTE_SCRIPT} stop || pkill -f '[./]kanju\$' || true; }" 2>/dev/null || true
    # 留时间让进程退出并释放可执行文件锁
    sleep 2
    log_ok "远程服务已停止（或原本未运行）"
}

# ============================================================
# 5. 备份远程旧二进制（便于回滚）
# ============================================================
# 上传新二进制之前，把当前(旧)二进制备份到临时目录，文件名带时间戳
# （kanju.YYYYMMDDHHMMSS，年月日时分秒），每次部署留一个带时间的快照，
# 可按时间回滚。首次部署无旧文件则跳过。
backup_remote() {
    log_info "备份远程旧二进制 ..."
    if ! $SSH_CMD "test -f ${REMOTE_DIR}/kanju"; then
        log_info "远程无旧二进制（首次部署），跳过备份"
        return 0
    fi
    # 备份到 REMOTE_TMP（/opt/kanju/tmp），文件名加时间戳；\$(date...) 转义后由远端 shell 展开
    if ! $SSH_CMD "mkdir -p ${REMOTE_TMP} && cp -f ${REMOTE_DIR}/kanju ${REMOTE_TMP}/kanju.\$(date +%Y%m%d%H%M%S)"; then
        log_error "备份旧二进制失败"
        exit 1
    fi
    log_ok "已备份旧二进制 → ${REMOTE_TMP}/kanju.<时间戳>(年月日时分秒)"
}

# ============================================================
# 6. 上传 release 包
# ============================================================
do_upload() {
    log_info "准备远程目录 ${REMOTE_DIR} ..."
    if ! $SSH_CMD "mkdir -p ${REMOTE_DIR}/data ${REMOTE_TMP}"; then
        log_error "无法创建远程目录 ${REMOTE_DIR}"
        exit 1
    fi

    log_info "上传应用文件 ..."
    # Go 二进制（单文件，无 cgo 依赖）直接放到 /opt/kanju/kanju，不再套 dist/ 层。
    # 前端已编译进二进制（embed），无需单独上传静态目录。
    if ! transfer dist/kanju "${REMOTE_DIR}"; then
        log_error "上传 dist/kanju 失败"
        exit 1
    fi
    # 二进制需可执行
    if ! $SSH_CMD "chmod +x ${REMOTE_DIR}/kanju"; then
        log_error "设置远程二进制可执行权限失败"
        exit 1
    fi
    log_ok "应用文件上传完成（前端已内嵌于二进制）"
}

# ============================================================
# 7. 服务管理脚本校验与替换
# ============================================================
sync_service_script() {
    log_info "校验远程服务管理脚本 ${SERVICE_SCRIPT} ..."
    local local_hash remote_hash
    if ! local_hash=$(hash_file "$SERVICE_SCRIPT"); then
        log_error "计算本地 ${SERVICE_SCRIPT} 哈希失败"
        exit 1
    fi

    # 远程脚本是否存在
    if ! $SSH_CMD "test -f ${REMOTE_DIR}/${REMOTE_SCRIPT}"; then
        log_info "远程不存在 ${SERVICE_SCRIPT}，直接上传"
        if ! transfer "$SERVICE_SCRIPT" "${REMOTE_DIR}"; then
            log_error "上传 ${SERVICE_SCRIPT} 失败"
            exit 1
        fi
        $SSH_CMD "chmod +x ${REMOTE_DIR}/${REMOTE_SCRIPT}"
        log_ok "${SERVICE_SCRIPT} 已上传"
        return 0
    fi

    # 远程哈希（Linux 自带 sha256sum）
    remote_hash=$($SSH_CMD "sha256sum ${REMOTE_DIR}/${REMOTE_SCRIPT} 2>/dev/null | awk '{print \$1}'" || true)
    if [ -z "$remote_hash" ]; then
        log_error "读取远程 ${SERVICE_SCRIPT} 哈希失败"
        exit 1
    fi

    if [ "$local_hash" != "$remote_hash" ]; then
        log_info "远程 ${SERVICE_SCRIPT} 哈希不一致，覆盖更新"
        if ! transfer "$SERVICE_SCRIPT" "${REMOTE_DIR}"; then
            log_error "覆盖上传 ${SERVICE_SCRIPT} 失败"
            exit 1
        fi
        $SSH_CMD "chmod +x ${REMOTE_DIR}/${REMOTE_SCRIPT}"
        log_ok "${SERVICE_SCRIPT} 已更新 ($local_hash)"
    else
        log_ok "${SERVICE_SCRIPT} 已是最新，无需更新 ($local_hash)"
    fi
}

# ============================================================
# 8. 自动重启服务
# ============================================================
do_restart() {
    log_info "重启远程服务 (${REMOTE_DIR}/${REMOTE_SCRIPT} restart) ..."
    if ! $SSH_CMD "cd ${REMOTE_DIR} && ./${REMOTE_SCRIPT} restart"; then
        log_error "远程服务重启命令执行失败"
        exit 1
    fi
    log_ok "重启命令已执行"
}

# 健康检查
health_check() {
    log_info "等待并检查服务健康状态 (${REMOTE_HEALTH_URL}) ..."
    local started=0 http_code
    for i in $(seq 1 10); do
        sleep 3
        http_code=$($SSH_CMD "curl -s -o /dev/null -w '%{http_code}' ${REMOTE_HEALTH_URL} 2>/dev/null" || true)
        if echo "$http_code" | grep -qE '^[23]'; then
            log_ok "服务启动成功 (HTTP $http_code)"
            started=1
            break
        fi
        log_info "第 ${i} 次检查未就绪，继续等待 ..."
    done
    if [ "$started" -ne 1 ]; then
        log_error "服务启动失败，请登录服务器查看 ${REMOTE_DIR}/kanju.log"
        exit 1
    fi
}

# ============================================================
# 部署主流程
# ============================================================
do_deploy() {
    log_info "======== 开始部署 Kanju ========"
    check_sshpass        # 1. 密码检查
    check_server         # 2. 连通性
    do_build             # 3. 自动构建
    check_artifacts      #    产物检查
    stop_remote_service  # 4. 上传前先停止远程服务（避免覆盖运行中的二进制 ETXTBSY）
    backup_remote        # 5. 备份远程旧二进制（便于回滚）
    do_upload            # 6. 上传
    sync_service_script  # 7. 脚本校验替换
    do_restart           # 8. 重启（已停止则直接启动）
    health_check         #    健康检查
    log_ok "======== 部署完成 ========"
}

case "${1:-}" in
    deploy)
        do_deploy
        ;;
    *)
        show_help
        exit 1
        ;;
esac
