#!/bin/bash
set -e

SSH_HOST="qing@10.66.66.1"
SSH_PORT="22"
REMOTE_DIR="/opt/tita_custom"
REMOTE_TMP="/opt/tita_custom/tmp"
JAR_PATTERN="tita-h5-*.jar"
LOCAL_JAR=$(echo h5app/target/${JAR_PATTERN})

SSH_CMD="sshpass -e ssh ${SSH_HOST} -p${SSH_PORT}"
SCP_CMD="sshpass -e scp -P${SSH_PORT}"

show_help() {
    echo "用法: $0 {build-debug|build-release|deploy}"
    echo ""
    echo "  build-debug    构建 debug 包并部署到远程"
    echo "  build-release  构建 release 包并部署到远程"
    echo "  deploy         仅部署已有 jar（不重新构建）"
}

check_sshpass() {
    if [ -z "$SSHPASS" ]; then
        echo ">>> 请先设置 SSHPASS 环境变量: export SSHPASS=<密码>"
        exit 1
    fi
}

check_server() {
    echo ">>> 检查服务器连接 (${SSH_HOST}:${SSH_PORT}) ..."
    if ! $SSH_CMD "echo ok" >/dev/null 2>&1; then
        echo ">>> 无法连接服务器，请检查网络和密码"
        exit 1
    fi
    echo ">>> 服务器连接正常"
}

preflight() {
    check_sshpass
    check_server
}

do_build() {
    local mode="$1"
    echo ">>> 构建项目 (${mode}) ..."
    if [ "$mode" = "release" ]; then
        ./build.sh build
    else
        ./build.sh frontend
        ./build.sh jar
    fi
}

do_deploy() {
    local mode="${1:-debug}"

    check_sshpass

    LOCAL_JAR=$(echo h5app/target/${JAR_PATTERN})
    if [ ! -f "$LOCAL_JAR" ]; then
        echo ">>> 本地 jar 不存在: h5app/target/${JAR_PATTERN}"
        exit 1
    fi

    JAR_NAME=$(basename "$LOCAL_JAR")
    BACKUP_NAME="${JAR_NAME}.backup-$(date +%Y%m%d-%H%M%S)"

    REMOTE_JAR_EXISTS=$($SSH_CMD "test -f ${REMOTE_DIR}/${JAR_NAME} && echo 'yes' || echo 'no'" || true)
    if [ "$REMOTE_JAR_EXISTS" = "yes" ]; then
        echo ">>> 备份远程 jar 到 ${REMOTE_TMP}/${BACKUP_NAME} ..."
        $SSH_CMD "mkdir -p ${REMOTE_TMP} && cp ${REMOTE_DIR}/${JAR_NAME} ${REMOTE_TMP}/${BACKUP_NAME}"
    else
        echo ">>> 远程 jar 不存在，跳过备份"
    fi

    echo ">>> 上传 jar 到 ${REMOTE_DIR} ..."
    TOTAL_BYTES=$(stat -f%z "$LOCAL_JAR" 2>/dev/null || stat -c%s "$LOCAL_JAR")
    FILE_SIZE=$(ls -lh "$LOCAL_JAR" | awk '{print $5}')
    echo ">>> 文件大小: ${FILE_SIZE}"

    $SCP_CMD "$LOCAL_JAR" "${SSH_HOST}:${REMOTE_DIR}/" 2>/dev/null &
    SCP_PID=$!

    while kill -0 $SCP_PID 2>/dev/null; do
        REMOTE_BYTES=$($SSH_CMD "stat -c%s ${REMOTE_DIR}/${JAR_NAME} 2>/dev/null" || echo 0)
        if [ "$TOTAL_BYTES" -gt 0 ] 2>/dev/null && [ "$REMOTE_BYTES" -gt 0 ] 2>/dev/null; then
            PCT=$((REMOTE_BYTES * 100 / TOTAL_BYTES))
            echo -ne "\r>>> 上传进度: ${PCT}%  (${REMOTE_BYTES}/${TOTAL_BYTES} bytes)"
        fi
        sleep 2
    done
    wait $SCP_PID
    echo -e "\r>>> 上传完成 (100%)                              "

    echo ">>> 记录旧 PID ..."
    OLD_PID=$($SSH_CMD "cd ${REMOTE_DIR} && ./status.sh" | head -1)
    echo ">>> 旧 PID: ${OLD_PID}"

    if echo "$OLD_PID" | grep -qE '^[0-9]+$'; then
        echo ">>> 停止服务 ..."
        $SSH_CMD "cd ${REMOTE_DIR} && ./stop.sh"

        echo ">>> 等待旧进程退出 ..."
        STOPPED=0
        for i in $(seq 1 30); do
            CURRENT_PID=$($SSH_CMD "cd ${REMOTE_DIR} && ./status.sh" | head -1 || true)
            if [ "$CURRENT_PID" != "$OLD_PID" ] || [ -z "$CURRENT_PID" ]; then
                echo ">>> 旧进程已退出"
                STOPPED=1
                break
            fi
            sleep 1
        done

        if [ $STOPPED -eq 0 ]; then
            echo ">>> 优雅关闭超时，执行 kill -9 $OLD_PID ..."
            $SSH_CMD "kill -9 $OLD_PID" || true
            for i in $(seq 1 5); do
                CURRENT_PID=$($SSH_CMD "cd ${REMOTE_DIR} && ./status.sh" | head -1 || true)
                if [ "$CURRENT_PID" != "$OLD_PID" ] || [ -z "$CURRENT_PID" ]; then
                    echo ">>> 旧进程已强制退出"
                    STOPPED=1
                    break
                fi
                sleep 1
            done
        fi

        if [ $STOPPED -eq 0 ]; then
            echo ">>> 无法停止旧进程，部署中止"
            exit 1
        fi
    else
        echo ">>> 旧服务未运行，跳过停止步骤"
    fi

    echo ">>> 启动服务 (profile=${mode}) ..."
    $SSH_CMD "cd ${REMOTE_DIR} && SPRING_PROFILES_ACTIVE=${mode} ./start.sh"

    echo ">>> 等待服务启动 ..."
    STARTED=0
    for i in $(seq 1 10); do
        sleep 3
        STATUS=$($SSH_CMD "cd ${REMOTE_DIR} && ./status.sh" || true)
        if echo "$STATUS" | grep -q "is started"; then
            HTTP_CODE=$($SSH_CMD "curl -s -o /dev/null -w '%{http_code}' http://localhost:28088/actuator/health 2>/dev/null" || true)
            if echo "$HTTP_CODE" | grep -qE '^[23]'; then
                echo ">>> 服务启动成功 (HTTP $HTTP_CODE)"
                STARTED=1
                break
            fi
        fi
        echo ">>> 第 ${i} 次检查未就绪，继续等待 ..."
    done

    if [ $STARTED -eq 1 ]; then
        echo ">>> 部署完成"
    else
        echo ">>> 服务启动失败"
        exit 1
    fi
}

case "${1}" in
    build-debug)
        preflight
        do_build debug
        do_deploy debug
        ;;
    build-release)
        preflight
        do_build release
        do_deploy release
        ;;
    deploy)
        do_deploy debug
        ;;
    *)
        show_help
        exit 1
        ;;
esac