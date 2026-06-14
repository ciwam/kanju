#!/bin/bash
set -e

# ─── Configuration ──────────────────────────────────────────────────────────
SSH_HOST="qing@10.66.66.1"
SSH_PORT="22"
REMOTE_DIR="/opt/tita_custom"
REMOTE_TMP="${REMOTE_DIR}/tmp"
JAR_NAME="tita-h5.jar"
LOCAL_JAR_PATTERN="h5app/target/tita-h5-*.jar"

SSH_CMD="sshpass -e ssh ${SSH_HOST} -p${SSH_PORT}"
SCP_CMD="sshpass -e scp -P${SSH_PORT}"

# ─── Colors ─────────────────────────────────────────────────────────────────
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'
log_info()  { echo -e "${GREEN}[INFO]${NC}  $*"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $*"; }

# ─── Help ───────────────────────────────────────────────────────────────────
show_help() {
    echo "用法: $0 {build-debug|build-release|deploy|deploy-jar|init}"
    echo ""
    echo "  build-debug     构建前端 + debug JAR 并部署到远程"
    echo "  build-release   构建前端 + release JAR 并部署到远程"
    echo "  deploy          仅部署已有构建产物（不重新构建）"
    echo "  deploy-jar      仅部署 JAR（跳过前端构建，适合后端改动）"
    echo "  init            初始化远程目录结构"
}

# ─── SSH credentials check ──────────────────────────────────────────────────
check_sshpass() {
    if [ -z "$SSHPASS" ]; then
        log_error "请先设置 SSHPASS 环境变量: export SSHPASS=<密码>"
        exit 1
    fi
}

# ─── Build helpers (call build.sh) ──────────────────────────────────────────
do_build_frontend() {
    log_info "构建前端 ..."
    cd "$(dirname "$0")"
    bash build.sh frontend
}

do_build_jar() {
    local mode="$1"
    log_info "构建 JAR (${mode}) ..."
    cd "$(dirname "$0")"
    bash build.sh "jar"
}

# ─── Remote init ────────────────────────────────────────────────────────────
do_init_remote() {
    check_sshpass

    log_info "初始化远程目录 ${REMOTE_DIR} ..."
    $SSH_CMD "mkdir -p ${REMOTE_DIR} ${REMOTE_TMP} ${REMOTE_DIR}/data ${REMOTE_DIR}/logs"

    # Create start.sh
    $SSH_CMD "cat > ${REMOTE_DIR}/start.sh << 'SCRIPT'
#!/bin/bash
cd ${REMOTE_DIR}
JAR=\$(ls -t ${REMOTE_DIR}/tita-h5-*.jar 2>/dev/null | head -1)
if [ -z \"\$JAR\" ]; then
    echo \"JAR 不存在\"
    exit 1
fi
PROFILE=\${SPRING_PROFILES_ACTIVE:-release}
nohup java -jar \"\$JAR\" --spring.profiles.active=\$PROFILE \\
    > ${REMOTE_DIR}/logs/tita.log 2>&1 &
echo \"\$!\" > ${REMOTE_DIR}/pid
echo \"服务已启动 (PID \$!), profile=\$PROFILE\"
SCRIPT"

    # Create stop.sh
    $SSH_CMD "cat > ${REMOTE_DIR}/stop.sh << 'SCRIPT'
#!/bin/bash
if [ -f ${REMOTE_DIR}/pid ]; then
    PID=\$(cat ${REMOTE_DIR}/pid)
    if kill -0 \$PID 2>/dev/null; then
        echo \"停止服务 PID=\$PID ...\"
        kill \$PID 2>/dev/null
        for i in \$(seq 1 15); do
            if ! kill -0 \$PID 2>/dev/null; then
                echo \"服务已停止\"
                rm -f ${REMOTE_DIR}/pid
                exit 0
            fi
            sleep 1
        done
        echo \"优雅停止超时，强制终止 ...\"
        kill -9 \$PID 2>/dev/null || true
        rm -f ${REMOTE_DIR}/pid
    else
        echo \"进程 \$PID 不存在\"
        rm -f ${REMOTE_DIR}/pid
    fi
else
    echo \"PID 文件不存在\"
fi
SCRIPT"

    # Create status.sh
    $SSH_CMD "cat > ${REMOTE_DIR}/status.sh << 'SCRIPT'
#!/bin/bash
if [ -f ${REMOTE_DIR}/pid ]; then
    PID=\$(cat ${REMOTE_DIR}/pid)
    if kill -0 \$PID 2>/dev/null; then
        echo \"\$PID\"
        echo \"is started\"
    else
        echo \"PID 文件存在但进程不存在 (stale PID \$PID)\"
        rm -f ${REMOTE_DIR}/pid
    fi
else
    echo \"not running\"
fi
SCRIPT"

    # Make scripts executable
    $SSH_CMD "chmod +x ${REMOTE_DIR}/*.sh"

    log_info "远程目录初始化完成:"
    $SSH_CMD "ls -la ${REMOTE_DIR}/"
}

# ─── Deploy ─────────────────────────────────────────────────────────────────
do_deploy() {
    local mode="${1:-release}"

    check_sshpass

    # Find local JAR
    cd "$(dirname "$0")"
    LOCAL_JAR=$(ls -t ${LOCAL_JAR_PATTERN} 2>/dev/null | head -1)
    if [ -z "$LOCAL_JAR" ]; then
        log_error "本地 JAR 不存在，请先构建 (${LOCAL_JAR_PATTERN})"
        exit 1
    fi
    log_info "本地 JAR: ${LOCAL_JAR}"

    BACKUP_NAME="tita-h5.jar.backup-$(date +%Y%m%d-%H%M%S)"

    # Backup remote jar
    REMOTE_JAR_EXISTS=$($SSH_CMD "ls ${REMOTE_DIR}/tita-h5-*.jar 2>/dev/null | head -1" || true)
    if [ -n "$REMOTE_JAR_EXISTS" ]; then
        log_info "备份远程 JAR → ${REMOTE_TMP}/${BACKUP_NAME}"
        $SSH_CMD "cp ${REMOTE_JAR_EXISTS} ${REMOTE_TMP}/${BACKUP_NAME}"
    else
        log_info "远程 JAR 不存在，跳过备份"
    fi

    # Upload JAR
    log_info "上传 JAR 到 ${REMOTE_DIR}/ ..."
    $SCP_CMD "$LOCAL_JAR" "${SSH_HOST}:${REMOTE_DIR}/"

    # Record old PID
    OLD_PID=$($SSH_CMD "cd ${REMOTE_DIR} && bash status.sh 2>/dev/null | head -1" || true)
    log_info "旧 PID: ${OLD_PID}"

    # Stop old service
    if echo "$OLD_PID" | grep -qE '^[0-9]+$'; then
        log_info "停止旧服务 ..."
        $SSH_CMD "cd ${REMOTE_DIR} && bash stop.sh"

        log_info "等待旧进程退出 ..."
        STOPPED=0
        for i in $(seq 1 30); do
            CURRENT=$($SSH_CMD "cd ${REMOTE_DIR} && bash status.sh 2>/dev/null | head -1" || true)
            if [ "$CURRENT" != "$OLD_PID" ] || [ -z "$CURRENT" ] || echo "$CURRENT" | grep -q "not running"; then
                log_info "旧进程已退出"
                STOPPED=1
                break
            fi
            sleep 1
        done

        if [ $STOPPED -eq 0 ]; then
            log_warn "优雅停止超时，强制终止 ..."
            $SSH_CMD "kill -9 $OLD_PID 2>/dev/null || true"
            sleep 2
        fi
    else
        log_info "旧服务未运行，跳过停止"
    fi

    # Start new service
    log_info "启动新服务 (profile=${mode}) ..."
    $SSH_CMD "cd ${REMOTE_DIR} && SPRING_PROFILES_ACTIVE=${mode} bash start.sh"

    # Health check
    log_info "等待服务启动 ..."
    STARTED=0
    for i in $(seq 1 12); do
        sleep 3
        STATUS=$($SSH_CMD "cd ${REMOTE_DIR} && bash status.sh 2>/dev/null" || true)
        if echo "$STATUS" | grep -q "is started"; then
            HTTP_CODE=$($SSH_CMD "curl -s -o /dev/null -w '%{http_code}' http://localhost:28088/actuator/health 2>/dev/null" || true)
            if echo "$HTTP_CODE" | grep -qE '^[23]'; then
                log_info "服务启动成功 (HTTP ${HTTP_CODE})"
                STARTED=1
                break
            fi
        fi
        log_info "第 ${i} 次检查未就绪，继续等待 ..."
    done

    if [ $STARTED -eq 1 ]; then
        log_info "======== 部署完成 ========"
    else
        log_error "服务启动失败，请检查远程日志: ${REMOTE_DIR}/logs/tita.log"
        exit 1
    fi
}

# ─── Entry ──────────────────────────────────────────────────────────────────
cd "$(dirname "$0")"

case "${1}" in
    build-debug)
        do_build_frontend
        do_build_jar debug
        do_deploy debug
        ;;
    build-release)
        do_build_frontend
        do_build_jar release
        do_deploy release
        ;;
    deploy)
        do_deploy debug
        ;;
    deploy-jar)
        do_build_jar debug
        do_deploy debug
        ;;
    init)
        do_init_remote
        ;;
    *)
        show_help
        exit 1
        ;;
esac
