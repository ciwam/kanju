#!/bin/bash
set -eo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_info()  { echo -e "${GREEN}[INFO]${NC}  $*"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $*"; }

detect_cores() {
  if [[ "$(uname -s)" == "Darwin" ]]; then
    sysctl -n hw.ncpu 2>/dev/null || echo 4
  else
    nproc 2>/dev/null || echo 4
  fi
}

check_prereqs() {
    local missing=0

    if ! command -v node &>/dev/null; then
        log_error "未找到 node，请先安装 Node.js"
        missing=1
    fi

    if ! command -v npm &>/dev/null; then
        log_error "未找到 npm，请先安装 npm"
        missing=1
    fi

    if ! command -v java &>/dev/null; then
        log_error "未找到 java，请先安装 JDK 17+"
        missing=1
    fi

    if ! command -v mvn &>/dev/null; then
        log_error "未找到 mvn，请先安装 Maven"
        missing=1
    fi

    if [ ! -d "web-react" ]; then
        log_error "未找到 web-react/ 目录，请在项目根目录运行此脚本"
        missing=1
    fi

    if [ ! -d "h5app" ]; then
        log_error "未找到 h5app/ 目录，请在项目根目录运行此脚本"
        missing=1
    fi

    return $missing
}

build_frontend() {
    log_info "开始构建前端..."

    cd web-react

    if [ ! -f "package.json" ]; then
        log_error "未找到 web-react/package.json"
        cd ..
        return 1
    fi

    npm ci --silent 2>&1 | tail -3
    if [ ${PIPESTATUS[0]} -ne 0 ]; then
        log_error "npm ci 失败"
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

    # Copy frontend dist into Spring Boot static resources
    rm -rf h5app/src/main/resources/static
    cp -r web-react/dist h5app/src/main/resources/static
    log_info "前端构建完成 → web-react/dist/ → h5app/src/main/resources/static/"
}

build_jar() {
    local mode="$1"
    local cores
    cores=$(detect_cores)

    log_info "开始打包 JAR (-T ${cores}C)..."

    cd h5app

    if [ ! -f "pom.xml" ]; then
        log_error "未找到 h5app/pom.xml"
        cd ..
        return 1
    fi

    if [ "$mode" = "debug" ]; then
        mvn clean package -DskipTests -q -T "${cores}C" 2>&1
    else
        mvn clean package -q -T "${cores}C" 2>&1
    fi

    if [ $? -ne 0 ]; then
        log_error "Maven 打包失败"
        cd ..
        return 1
    fi

    cd ..

    JAR=$(echo h5app/target/tita-h5-*.jar)
    if [ ! -f "$JAR" ]; then
        log_error "JAR 文件未生成"
        return 1
    fi

    log_info "JAR 打包完成 → ${JAR}"
}

build_all() {
    local mode="$1"
    log_info "======== 开始构建 Tita (${mode}) ========"
    check_prereqs || return 1
    build_frontend || return 1
    build_jar "$mode" || return 1
    log_info "======== 构建成功 (${mode}) ========"
}

run_debug() {
    log_info "======== 开始构建并启动 Tita (debug) ========"
    build_all debug || return 1
    JAR=$(echo h5app/target/tita-h5-*.jar)
    mkdir -p h5app/data
    log_info "======== 启动应用 → http://localhost:8899 ========"
    java -jar "$JAR" --spring.profiles.active=dev
}

run_release() {
    log_info "======== 开始构建并启动 Tita (release) ========"
    build_all release || return 1
    JAR=$(echo h5app/target/tita-h5-*.jar)
    mkdir -p h5app/data
    log_info "======== 启动应用 → http://localhost:8899 ========"
    java -jar "$JAR"
}

clean() {
    log_info "开始清理构建缓存..."

    local dirs=(
        ".vite"
        "web-react/node_modules"
        "web-react/dist"
        "h5app/target"
        "h5app/src/main/resources/static"
    )

    local files=(
        "h5app/dependency-reduced-pom.xml"
    )

    for d in "${dirs[@]}"; do
        if [ -d "$d" ]; then
            rm -rf "$d"
            log_info "已删除目录: $d"
        fi
    done

    for f in "${files[@]}"; do
        if [ -f "$f" ]; then
            rm -f "$f"
            log_info "已删除文件: $f"
        fi
    done

    log_info "======== 清理完成 ========"
}

show_help() {
    echo "用法: $0 {build|run|run-debug|frontend|jar|clean}"
    echo ""
    echo "  build         构建全部（前端 + JAR release）"
    echo "  run           构建 release 包并启动应用"
    echo "  run-debug     构建 debug 包并启动应用（开发模式）"
    echo "  frontend      仅构建前端 → web/dist/"
    echo "  jar           仅打包 JAR（debug，跳过测试）"
    echo "  clean         清理构建缓存（node_modules、dist、target 等）"
}

case "${1}" in
    build)
        build_all release
        ;;
    run)
        run_release
        ;;
    run-debug)
        run_debug
        ;;
    frontend)
        check_prereqs || exit 1
        build_frontend
        ;;
    jar)
        build_jar debug
        ;;
    clean)
        clean
        ;;
    *)
        show_help
        exit 1
        ;;
esac
