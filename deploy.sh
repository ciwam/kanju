#!/bin/bash
set -e

SSH_HOST="qing@10.66.66.1"
SSH_PORT="22"
REMOTE_DIR="/opt/kanju_custom"
REMOTE_TMP="/opt/kanju_custom/tmp"

SSH_CMD="sshpass -e ssh ${SSH_HOST} -p${SSH_PORT}"
SCP_CMD="sshpass -e scp -P${SSH_PORT}"

show_help() {
    echo "用法: $0 {build|deploy}"
    echo ""
    echo "  build    本地构建（前端 React + 后端 Go 二进制）"
    echo "  deploy   本地构建并部署到远程服务器"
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

do_build() {
    echo ">>> 构建项目 (Go + React) ..."
    ./build.sh build
}

do_deploy() {
    check_sshpass

    local needed=(dist/kanju web-react/dist tvbox-sources.json start.sh stop.sh status.sh)
    for f in "${needed[@]}"; do
        if [ ! -e "$f" ]; then
            echo ">>> 缺少部署文件: $f，请先执行 ./build.sh build"
            exit 1
        fi
    done

    echo ">>> 准备远程目录 ${REMOTE_DIR} ..."
    $SSH_CMD "mkdir -p ${REMOTE_DIR}/dist ${REMOTE_DIR}/web-react ${REMOTE_DIR}/data ${REMOTE_TMP}"

    echo ">>> 上传应用文件 ..."
    # Go 二进制（单文件，无 cgo 依赖）
    $SCP_CMD dist/kanju "${SSH_HOST}:${REMOTE_DIR}/dist/" 2>/dev/null
    # 前端静态资源
    $SCP_CMD -r web-react/dist "${SSH_HOST}:${REMOTE_DIR}/web-react/" 2>/dev/null
    # 站源种子 & 运维脚本
    $SCP_CMD tvbox-sources.json "${SSH_HOST}:${REMOTE_DIR}/" 2>/dev/null
    $SCP_CMD start.sh stop.sh status.sh "${SSH_HOST}:${REMOTE_DIR}/" 2>/dev/null
    $SSH_CMD "chmod +x ${REMOTE_DIR}/dist/kanju ${REMOTE_DIR}/*.sh"

    echo ">>> 记录旧 PID ..."
    OLD_PID=$($SSH_CMD "cd ${REMOTE_DIR} && ./status.sh" | head -1)
    if echo "$OLD_PID" | grep -qE 'pid [0-9]+'; then
        OLD_PID=$(echo "$OLD_PID" | grep -oE '[0-9]+')
        echo ">>> 旧 PID: ${OLD_PID}"
        echo ">>> 停止服务 ..."
        $SSH_CMD "cd ${REMOTE_DIR} && ./stop.sh"
        for i in $(seq 1 30); do
            CURRENT=$($SSH_CMD "cd ${REMOTE_DIR} && ./status.sh" | head -1)
            if ! echo "$CURRENT" | grep -qE 'pid [0-9]+'; then
                echo ">>> 旧进程已退出"
                break
            fi
            sleep 1
        done
    else
        echo ">>> 旧服务未运行，跳过停止步骤"
    fi

    echo ">>> 启动服务 ..."
    $SSH_CMD "cd ${REMOTE_DIR} && ./start.sh"

    echo ">>> 等待服务启动 ..."
    STARTED=0
    for i in $(seq 1 10); do
        sleep 3
        HTTP_CODE=$($SSH_CMD "curl -s -o /dev/null -w '%{http_code}' http://localhost:28088/actuator/health 2>/dev/null" || true)
        if echo "$HTTP_CODE" | grep -qE '^[23]'; then
            echo ">>> 服务启动成功 (HTTP $HTTP_CODE)"
            STARTED=1
            break
        fi
        echo ">>> 第 ${i} 次检查未就绪，继续等待 ..."
    done

    if [ $STARTED -eq 1 ]; then
        echo ">>> 部署完成"
    else
        echo ">>> 服务启动失败，请登录服务器查看 ${REMOTE_DIR}/kanju.log"
        exit 1
    fi
}

case "${1}" in
    build)
        do_build
        ;;
    deploy)
        do_build
        do_deploy
        ;;
    *)
        show_help
        exit 1
        ;;
esac
