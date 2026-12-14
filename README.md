# Kanju — 视频聚合播放

基于 **React (Vite) + Go** 的视频聚合应用：后端用纯 Go 实现（标准库 `net/http` + `modernc.org/sqlite`，无 cgo、无外部服务依赖），前端用 React + Vite 构建为静态资源，由 Go 服务直接托管。

## 项目结构

```
.
├── backend/             # Go 后端源码 (包 main，module 根在 go.mod)
│   ├── server.go        # HTTP 服务、路由、CORS、SPA 静态托管、SSRF 安全代理
│   ├── auth.go          # 注册/登录/登出/鉴权/管理员 (SHA-256+salt, Bearer Token)
│   ├── db_schema.go     # 表结构、迁移、种子数据 (站源/直播/管理员)
│   ├── db_queries.go    # 站源/历史/收藏/直播 的数据访问
│   ├── handlers.go      # 业务路由处理 (搜索/详情/播放/站源/历史/收藏/直播)
│   ├── scrape.go        # 站源抓取 (MacCMS JSON API + HTML CSS/XPath 解析)
│   ├── netutil.go       # 豆瓣榜单/关键词搜索、豆瓣影片详情抓取
│   ├── helpers.go       # 通用工具 (JSON、限流、Token 缓存)
│   └── config.go        # 常量与配置
│
├── web-react/           # React + Vite 前端
│   ├── src/             # 页面、组件、API 封装
│   ├── vite.config.js   # 开发代理 /api → http://localhost:28088
│   └── dist/            # 构建产物 (由 Go 服务托管)
│
├── data/                # SQLite 数据库 (data/kanju.db，自动创建)
├── go.mod / go.sum      # Go 模块 (module 根)
├── deploy/             # 构建、部署与服务管理脚本
│   ├── build.sh       # 本地构建 (前端 + 后端)
│   ├── deploy.sh      # 远程部署 (SSH/SCP)
│   └── kanju.sh       # 进程管理 (start|stop|status|restart)
├── Makefile            # Make 快捷指令
├── .editorconfig / .golangci.yml   # 编辑器与 Go lint 规范
└── dist/kanju     # 编译产物 (Go 单文件二进制)
```

## 快速开始

### 1. 一键构建并启动

```bash
./deploy/build.sh release  # 构建前端 + 后端发布包 → dist/kanju
deploy/kanju.sh start   # 启动服务 → http://localhost:28088
```

或开发模式（自动构建前端并在改动后启动）：

```bash
./deploy/build.sh run
```

### 2. 仅启动已构建的服务

```bash
./dist/kanju                 # 使用默认端口 28088 启动
./dist/kanju -p 8080         # 自定义监听端口
./dist/kanju -h              # 查看完整帮助（用途 / 参数 / 示例）

# 可用命令行参数：
#   -p, --port <端口>        监听端口        (默认 28088)
#   --db <路径>              SQLite 路径     (默认 <可执行文件目录>/data/kanju.db)
#   --debug                  开启详细调试日志（全链路计时）
#   --availability-check     站源可用性探测（默认开启；=false 关闭）
#   -h, --help               显示帮助信息并退出
```

默认管理员账号：**admin / admin**（首次启动后请尽快修改密码）。

### 3. 前端开发服务器（热更新）

```bash
cd web-react
npm install
npm run dev          # Vite 开发服务器，/api 代理到 http://localhost:28088
```

## 代码规范

项目按 Go / 前端社区惯例统一了配置文件，`deploy/build.sh` 与 `Makefile` 已固化检查：

- **Go**：`gofmt`（Tab 缩进）、`go vet`；可选 `golangci-lint`（见 `.golangci.yml`，启用 gofmt/govet/ineffassign/unused/staticcheck）。
  ```bash
  make fmt      # gofmt -w backend/
  make vet      # go vet ./backend/...
  make lint     # fmt + vet + (若已装) golangci-lint
  make release  # 构建前端 + 后端（等价 ./deploy/build.sh release）
  ```
- **前端**：`web-react` 下提供 ESLint + Prettier 配置，格式化不改动业务逻辑。
  ```bash
  cd web-react
  npm run lint      # 检查
  npm run format    # 自动格式化 src/
  ```
- **通用**：`.editorconfig` 统一换行符（LF）、UTF-8、末尾换行与缩进风格。

## 功能

- 搜索影片（豆瓣关键词搜索，结果按影片去重，点击复用首页详情页）
- 影片详情 / 播放（支持 MacCMS `json_api` 与 HTML CSS/XPath 规则解析，多站源并发选集）
- DPlayer 播放（M3U8 / MP4 / FLV）
- 播放历史 & 收藏（按用户隔离）
- 站源管理（增删改、启用/停用、批量导入/导出、可用性检测与备用源切换）
- 直播频道（央视/卫视）与自动故障切换
- 豆瓣高分榜单与影片详情
- SSRF 安全代理（`/api/proxy/*` 禁止访问内网/元数据地址）

## API 接口

| 接口 | 方法 | 说明 |
|------|------|------|
| `/api/auth/register` `/api/auth/login` `/api/auth/logout` `/api/auth/me` | POST/GET | 账号与鉴权 |
| `/api/douban` | GET | 豆瓣榜单；`q` 参数时按关键词搜索影片（每片一条，去重） |
| `/api/detail` | POST | 获取详情与选集（按站源解析播放地址） |
| `/api/play` | POST | 获取播放地址并识别类型 |
| `/api/sources` | GET/POST | 站源管理 |
| `/api/sources/delete` `/api/sources/toggle` `/api/sources/batch` | POST | 站源删除/切换/批量导入 |
| `/api/sources/check-update` `/api/sources/apply-update` `/api/sources/switch-backup` | POST | 站源更新检测/应用/切换备用 |
| `/api/history` | GET/POST | 播放历史 |
| `/api/favorites` | GET/POST | 收藏 |
| `/api/favorites/delete` | POST | 取消收藏 |
| `/api/live` | GET | 直播频道 |
| `/api/douban` `/api/douban/subject` | GET | 豆瓣榜单 / 影片详情 |
| `/api/proxy/page` `/api/proxy/image` | GET | SSRF 安全代理 |
| `/actuator/health` | GET | 健康检查 (`{"status":"UP"}`) |

## 部署

```bash
export SSHPASS=<服务器密码>   # 也可用兼容别名 SSH_PASS
./deploy/deploy.sh deploy     # 自动构建 release → 上传 → 校验 kanju.sh → 重启 → 健康检查
```

`deploy/deploy.sh` 部署流程：SSH 密码检查 → 服务器连通性 → **自动 `./deploy/build.sh release` 构建（交叉编译 linux/amd64，前端已 embed 进二进制）** → 上传二进制 `kanju` + `kanju.sh` 到远程 → 校验并（按需）替换远程 `kanju.sh`（sha256 比对，不一致才覆盖）→ `kanju.sh restart` 重启 → 轮询 `/actuator/health` 健康检查。服务默认监听 `28088`。

远程目录布局（极简，前端已编译进二进制，无需静态目录）：
```
/opt/kanju/
├── kanju          # 单文件二进制（含内嵌前端 SPA + 后端 API）
├── data/          # SQLite 库（<exeDir>/data/kanju.db）
├── kanju.sh       # 服务管理（start|stop|status|restart）
├── kanju.pid / kanju.log
└── tmp/
```
前端静态资源在编译期由 `//go:embed` 打包进 `kanju` 二进制；运行时直接由二进制托管，远程无需 `static/` 目录。前端改动后需重新构建（`make release` / `./deploy/build.sh release`）才会生效。
