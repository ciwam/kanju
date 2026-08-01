#!/bin/bash
#
# Kanju 远程部署脚本
#
# 流程：SSH 密码检查 → 服务器连通性检查 → 自动构建 release 包 →
#       上传产物 → 校验并替换服务管理脚本(kanju.sh) → 重启服务 → 健康检查
#
# 用法：export SSHPASS=<远程密码> && ./deploy.sh deploy
#
set -euo pipefail

# ============================================================
# 配置
# ============================================================
SSH_HOST="qing@10.66.66.1"
SSH_PORT="22"
REMOTE_DIR="/opt/kanju"
REMOTE_TMP="/opt/kanju/tmp"
SERVICE_SCRIPT="kanju.sh"          # 服务管理脚本（仓库内）
LOCAL_BUILD="./build.sh"           # 本地构建脚本
REMOTE_HEALTH_URL="http://localhost:28088/actuator/health"

# ============================================================
# 日志
# ============================================================
log_info()  { echo ">>> [INFO]  $*"; }
log_ok()    { echo ">>> [OK]    $*"; }
log_error() { echo ">>> [ERROR] $*" >&2; }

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
# 4. 上传 release 包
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
    if ! $SCP_CMD dist/kanju "${SSH_HOST}:${REMOTE_DIR}/" 2>/dev/null; then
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
# 5. 服务管理脚本校验与替换
# ============================================================
sync_service_script() {
    log_info "校验远程服务管理脚本 ${SERVICE_SCRIPT} ..."
    local local_hash remote_hash
    if ! local_hash=$(hash_file "$SERVICE_SCRIPT"); then
        log_error "计算本地 ${SERVICE_SCRIPT} 哈希失败"
        exit 1
    fi

    # 远程脚本是否存在
    if ! $SSH_CMD "test -f ${REMOTE_DIR}/${SERVICE_SCRIPT}"; then
        log_info "远程不存在 ${SERVICE_SCRIPT}，直接上传"
        if ! $SCP_CMD "$SERVICE_SCRIPT" "${SSH_HOST}:${REMOTE_DIR}/" 2>/dev/null; then
            log_error "上传 ${SERVICE_SCRIPT} 失败"
            exit 1
        fi
        $SSH_CMD "chmod +x ${REMOTE_DIR}/${SERVICE_SCRIPT}"
        log_ok "${SERVICE_SCRIPT} 已上传"
        return 0
    fi

    # 远程哈希（Linux 自带 sha256sum）
    remote_hash=$($SSH_CMD "sha256sum ${REMOTE_DIR}/${SERVICE_SCRIPT} 2>/dev/null | awk '{print \$1}'" || true)
    if [ -z "$remote_hash" ]; then
        log_error "读取远程 ${SERVICE_SCRIPT} 哈希失败"
        exit 1
    fi

    if [ "$local_hash" != "$remote_hash" ]; then
        log_info "远程 ${SERVICE_SCRIPT} 哈希不一致，覆盖更新"
        if ! $SCP_CMD "$SERVICE_SCRIPT" "${SSH_HOST}:${REMOTE_DIR}/" 2>/dev/null; then
            log_error "覆盖上传 ${SERVICE_SCRIPT} 失败"
            exit 1
        fi
        $SSH_CMD "chmod +x ${REMOTE_DIR}/${SERVICE_SCRIPT}"
        log_ok "${SERVICE_SCRIPT} 已更新 ($local_hash)"
    else
        log_ok "${SERVICE_SCRIPT} 已是最新，无需更新 ($local_hash)"
    fi
}

# ============================================================
# 6. 自动重启服务
# ============================================================
do_restart() {
    log_info "重启远程服务 (${REMOTE_DIR}/${SERVICE_SCRIPT} restart) ..."
    if ! $SSH_CMD "cd ${REMOTE_DIR} && ./${SERVICE_SCRIPT} restart"; then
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
    do_upload            # 4. 上传
    sync_service_script  # 5. 脚本校验替换
    do_restart           # 6. 重启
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
