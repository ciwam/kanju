#!/bin/bash
set -eo pipefail

# 以脚本自身位置为基准定位仓库根（deploy/ 的上一级），
# 支持从仓库任意目录调用。
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_info()  { echo -e "${GREEN}[INFO]${NC}  $*"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $*"; }

check_prereqs() {
    local missing=0

    if ! command -v go &>/dev/null; then
        log_error "未找到 go，请先安装 Go 1.22+ (https://go.dev/dl/)"
        missing=1
    fi

    if ! command -v node &>/dev/null; then
        log_error "未找到 node，请先安装 Node.js 18+"
        missing=1
    fi

    if ! command -v npm &>/dev/null; then
        log_error "未找到 npm，请先安装 npm"
        missing=1
    fi

    if [ ! -d "web-react" ]; then
        log_error "未找到 web-react/ 目录（应以 deploy/build.sh 相对仓库根定位，检查仓库完整性）"
        missing=1
    fi

    return $missing
}

# clean_build_cache 清理构建中间产物（缓存），不动最终产物与依赖：
#   - web-react/node_modules/.vite : Vite 依赖预构建缓存
# 注意：backend/ui/dist（embed 中转）**不能删**——构建后删除会让后续
# go build / go test 因 //go:embed 找不到文件而失败；它在每次构建时
# 会被重新覆盖生成，保留即可。
# 保留：dist/kanju（构建产物）、web-react/dist、node_modules。
clean_build_cache() {
    log_info "清理构建缓存..."
    local dirs=(
        "web-react/node_modules/.vite"
    )
    for d in "${dirs[@]}"; do
        if [ -e "$d" ]; then
            rm -rf "$d"
            log_info "已删除: $d"
        fi
    done
}

build_frontend() {
    log_info "开始构建前端 (React / Vite)..."

    cd web-react

    if [ ! -f "package.json" ]; then
        log_error "未找到 web-react/package.json"
        cd ..
        return 1
    fi

    if [ ! -d "node_modules" ]; then
        log_info "首次安装前端依赖 (npm install)..."
        npm install 2>&1 | tail -3
    else
        npm ci --silent 2>&1 | tail -3 || npm install 2>&1 | tail -3
    fi
    if [ ${PIPESTATUS[0]} -ne 0 ]; then
        log_error "npm install 失败"
        cd ..
        return 1
    fi

    npm run build 2>&1 | tail -5
    if [ ${PIPESTATUS[0]} -ne 0 ]; then
        log_error "npm run build 失败"
        cd ..
        return 1
    fi

    cd ..

    if [ ! -d "web-react/dist" ]; then
        log_error "前端构建产物 web-react/dist/ 不存在"
        return 1
    fi

    log_info "前端构建完成 → web-react/dist/"
}

build_backend() {
    local out="${1:-dist/kanju}"
    log_info "开始构建后端 (Go) → ${out} ..."

    if [ ! -f "go.mod" ]; then
        log_error "未找到 go.mod"
        return 1
    fi

    # 将前端构建产物拷贝进 backend/ui/dist，供 //go:embed 打包进二进制
    # （embed 不支持 ".." 路径，故必须先拷贝到 backend/ 内）
    log_info "打包前端产物到 backend/ui/dist (供 embed) ..."
    rm -rf backend/ui/dist
    mkdir -p backend/ui/dist
    if [ -d "web-react/dist" ]; then
        cp -R web-react/dist/. backend/ui/dist/
    else
        log_warn "web-react/dist 不存在，二进制将不含前端（开发/生产需先构建前端）"
    fi

    # 代码规范检查：gofmt 自动格式化，go vet 静态检查
    log_info "代码规范检查 (gofmt / go vet)..."
    local unformatted
    unformatted=$(gofmt -l backend/ 2>&1 || true)
    if [ -n "$unformatted" ]; then
        log_warn "以下文件未格式化，已自动执行 gofmt -w:"
        echo "$unformatted"
        gofmt -w backend/
    fi
    if ! go vet ./backend/... 2>&1; then
        log_error "go vet 发现问题时退出"
        return 1
    fi

    # 注入构建期版本信息：构建时间(ISO8601 年月日时分秒，不含空格以免破坏
    # -ldflags 解析) 与 Git 提交哈希。
    local build_time git_commit ldflags
    build_time="$(date '+%Y-%m-%dT%H:%M:%S')"
    git_commit="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
    ldflags="-X main.buildTime=${build_time} -X main.gitCommit=${git_commit}"

    CGO_ENABLED=0 go build -ldflags "${ldflags}" -o "${out}" ./cmd/kanju 2>&1
    if [ ${PIPESTATUS[0]} -ne 0 ]; then
        log_error "go build 失败"
        return 1
    fi

    log_info "后端构建完成 → ${out} (build: ${build_time}, commit: ${git_commit})"
}

build_release() {
    log_info "======== 开始构建 Kanju 发布包 (Go + React) ========"
    check_prereqs || return 1
    # 构建前清理：缓存 + 上一次构建的旧二进制，确保干净构建
    clean_build_cache
    if [ -f dist/kanju ]; then
        rm -f dist/kanju
        log_info "已删除旧产物: dist/kanju"
    fi
    build_frontend || return 1
    build_backend dist/kanju || return 1
    # 构建后清理缓存（embed 中转目录等），产物 dist/kanju 保留
    clean_build_cache
    log_info "======== 构建成功 ========"
    log_info "产物: ./dist/kanju"
    log_info "启动: deploy/kanju.sh start   或   ./dist/kanju -p 28088"
}

run_dev() {
    log_info "======== 启动 Kanju (development) ========"
    # 开发模式：开启全量链路日志。
    #   --debug            → 后端（Go）打印全链路计时日志
    #   前端（React）调试日志由 Vite 开发服务器（import.meta.env.DEV）开启，
    #   release 构建（deploy/deploy.sh 部署产物）不含调试日志。

    check_prereqs || return 1
    # 构建前清理缓存，确保干净构建
    clean_build_cache
    build_frontend || return 1
    build_backend dist/kanju || return 1
    log_info "======== 启动应用 → http://localhost:28088 (DEBUG 日志已开启) ========"

    # 前台运行：Ctrl+C（SIGINT）或正常退出时清理构建缓存（保留可执行的
    # dist/kanju，方便手动重启）。trap 覆盖 INT/TERM/EXIT。
    trap 'log_info "应用已退出，清理构建缓存..."; clean_build_cache; trap - EXIT' INT TERM EXIT
    ./dist/kanju -p 28088 --debug
}

clean() {
    log_info "开始清理构建缓存..."
    local dirs=(
        "web-react/node_modules/.vite"
        "backend/ui/dist"
        "dist"
    )
    for d in "${dirs[@]}"; do
        if [ -d "$d" ]; then
            rm -rf "$d"
            log_info "已删除目录: $d"
        fi
    done
    log_info "======== 清理完成 ========"
}

show_help() {
    echo "用法: $0 {release|run|clean}"
    echo ""
    echo "  release    构建发布包（前端 React + 后端 Go）→ dist/kanju"
    echo "             构建前后各清理一次缓存（中间产物），保留最终产物"
    echo "  run        构建并前台启动（开发模式）；Ctrl+C 退出时自动清理缓存"
    echo "  clean      深度清理（含 dist 产物与 Vite 缓存；不删 node_modules）"
}

case "${1}" in
    release)
        build_release
        ;;
    run)
        run_dev
        ;;
    clean)
        clean
        ;;
    *)
        show_help
        exit 1
        ;;
esac
