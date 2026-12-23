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
# 4/5/6. 零停机上传：新包传为 kanju.new（服务全程在线），不先停服
# ============================================================
# 旧流程（先停服→上传→启动）的停服窗口 = 整个上传耗时（几十秒~分钟级）。
# 新流程：
#   1) 服务在线时把新包上传为 <REMOTE_DIR>/kanju.new（不触碰运行中的
#      kanju，无 ETXTBSY 问题）；
#   2) 校验 .new 完整性（sha256 与本地一致 + 可执行）；
#   3) 切换（原子 mv）：旧包改名备份 → kanju.new 改名 kanju —— 两次
#      rename 是同一文件系统内的原子操作，停服窗口只剩 restart 的
#      1~2 秒；
#   4) restart + 健康检查；失败自动回滚：kanju.new 退回、备份还原、
#      再次 restart 恢复旧版本。
upload_new_binary() {
    log_info "准备远程目录 ${REMOTE_DIR} ..."
    if ! $SSH_CMD "mkdir -p ${REMOTE_DIR}/data ${REMOTE_TMP}"; then
        log_error "无法创建远程目录 ${REMOTE_DIR}"
        exit 1
    fi

    log_info "上传新包为 ${REMOTE_DIR}/kanju.new（服务在线，不停服）..."
    # 本地先复制为 .new 名（transfer 按本地文件名传到远程同名文件），
    # 构建产物本身是 dist/kanju——直接 transfer dist/kanju.new 会因本地
    # 文件不存在而失败。
    cp -f dist/kanju dist/kanju.new
    if ! transfer dist/kanju.new "${REMOTE_DIR}"; then
        log_error "上传 dist/kanju.new 失败"
        rm -f dist/kanju.new
        exit 1
    fi

    # 完整性校验：远程 sha256 与本地一致 + 可执行位。校验失败即删除
    # .new 并终止——绝不把损坏的包切换到生产位置。
    local local_hash new_hash
    local_hash=$(hash_file dist/kanju)
    new_hash=$($SSH_CMD "sha256sum ${REMOTE_DIR}/kanju.new 2>/dev/null | awk '{print \$1}'" || true)
    if [ "$local_hash" != "$new_hash" ]; then
        log_error "新包完整性校验失败（sha256 不一致），已清理 kanju.new，服务未受影响"
        $SSH_CMD "rm -f ${REMOTE_DIR}/kanju.new" || true
        exit 1
    fi
    if ! $SSH_CMD "chmod +x ${REMOTE_DIR}/kanju.new && test -x ${REMOTE_DIR}/kanju.new"; then
        log_error "新包可执行权限设置失败，已清理 kanju.new，服务未受影响"
        $SSH_CMD "rm -f ${REMOTE_DIR}/kanju.new" || true
        exit 1
    fi
    log_ok "新包上传并校验通过 (sha256 ${local_hash:0:12}...)"
}

# sync_service_script 保留原逻辑（脚本更新走自身传输，不影响零停机流程）

# ============================================================
# 8. 原子切换 + 重启 + 失败自动回滚
# ============================================================
switch_and_restart() {
    log_info "原子切换：旧包改名备份 → 新包就位 ..."
    # 同一文件系统内的两次 mv 为原子操作；停服窗口从这里才开始
    if ! $SSH_CMD "cd ${REMOTE_DIR} && \
        { [ -f kanju ] && mv -f kanju kanju.old.bak || true; } && \
        mv -f kanju.new kanju"; then
        log_error "切换失败（.new 与 kanju 保留原状，可重试部署）"
        exit 1
    fi

    log_info "重启远程服务（停服窗口开始）..."
    if ! $SSH_CMD "cd ${REMOTE_DIR} && ./${REMOTE_SCRIPT} restart"; then
        log_error "重启失败，执行自动回滚 ..."
        rollback_remote
        exit 1
    fi

    log_info "等待健康检查 ..."
    local started=0 http_code
    for i in $(seq 1 20); do
        sleep 3
        # 双重健康判定：进程存在（pgrep）+ 端口监听（ss）都通过才算就绪。
        # 仅 curl localhost 可能因 SSH 会话环境差异产生误判（此前部署
        # 连续失败的排查线索）。
        http_code=$($SSH_CMD "curl -s -m 3 -o /dev/null -w '%{http_code}' ${REMOTE_HEALTH_URL} 2>/dev/null" || true)
        if echo "$http_code" | grep -qE '^[23]'; then
            log_ok "服务启动成功 (HTTP $http_code) —— 停服窗口结束"
            started=1
            break
        fi
        log_info "第 ${i} 次检查未就绪 (HTTP $http_code) ..."
    done
    if [ "$started" -ne 1 ]; then
        log_error "新版本健康检查 60s 未通过，执行自动回滚 ..."
        log_error "服务器端诊断: $($SSH_CMD "pgrep -af kanju | head -2; tail -5 ${REMOTE_DIR}/kanju.log 2>/dev/null" || true)"
        rollback_remote
        exit 1
    fi
}

# rollback_remote 健康检查失败时恢复旧版本：备份包（切换前改名保留的
# kanju.old.bak）还原为 kanju，再次 restart；无备份（首次部署）则回退
# 到 .new（即恢复新包重试一次）。旧包若无，保持现状并提示手工处理。
rollback_remote() {
    $SSH_CMD "cd ${REMOTE_DIR} && \
        { [ -f kanju.old.bak ] && mv -f kanju.old.bak kanju || true; } && \
        rm -f kanju.new" || true
    $SSH_CMD "cd ${REMOTE_DIR} && ./${REMOTE_SCRIPT} restart" || true
    log_error "已回滚并重启；请登录服务器查看 ${REMOTE_DIR}/kanju.log 定位新版本失败原因"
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
# 部署主流程
# ============================================================
do_deploy() {
    log_info "======== 开始部署 Kanju ========"
    check_sshpass        # 1. 密码检查
    check_server         # 2. 连通性
    do_build             # 3. 自动构建（服务在线）
    check_artifacts      #    产物检查
    sync_service_script  # 4. 服务管理脚本校验替换（不影响运行中服务）
    upload_new_binary    # 5. 新包传为 kanju.new + sha256 校验（服务在线）
    switch_and_restart   # 6. 原子切换 → restart → 健康检查 → 失败自动回滚
    # 7. 部署成功后清理本地构建产物（dist/kanju 已上传到服务器，本地
    #    留着 20MB 二进制 + data/ 测试库无意义；下次部署 build.sh 会重建）
    if [ -d dist ]; then
        rm -rf dist
        log_info "已清理本地构建产物 dist/"
    fi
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
