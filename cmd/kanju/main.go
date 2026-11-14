// Command kanju 是 kanju 服务的命令行入口：解析 flag 后以库形态（backend.Serve）
// 启动 HTTP 服务。进程内嵌场景（桌面/移动客户端）直接调 backend.Start，不走这里。
package main

import (
	"flag"
	"fmt"
	"io"
	"log"
	"os"

	"kanju/backend"
)

// 构建期注入的版本信息（通过 -ldflags -X 注入；未注入时回退占位）。
// 这样无需重新编译即可在二进制中携带构建时间与 Git 提交，便于问题溯源。
var (
	buildTime = "unknown"
	gitCommit = "unknown"
)

func main() {
	// Microsecond timestamps on every log line so slow-path analysis is precise.
	log.SetFlags(log.LstdFlags | log.Lmicroseconds)

	// mcp 子命令：启动 MCP stdio 服务端（供 WorkBuddy/Claude 等 MCP 客户端调试
	// kanju），不启动 HTTP 服务。必须在 flag 解析前拦截，且把日志输出钉死在
	// stderr —— stdout 是 JSON-RPC 协议通道，一行杂质都会导致客户端解析失败。
	if len(os.Args) > 1 && os.Args[1] == "mcp" {
		log.SetOutput(os.Stderr)
		if err := backend.MCPServe(os.Stdin, os.Stdout); err != nil {
			log.Fatalf("mcp server: %v", err)
		}
		return
	}

	flagSet := flag.NewFlagSet("kanju", flag.ContinueOnError)
	var (
		portArg       string
		dbArg         string
		debugArg      bool
		availArg      bool
		noAuthArg     bool
		trustProxyArg bool
		tmdbKeyArg    string
		showHelp      bool
		showVersion   bool
	)
	flagSet.StringVar(&portArg, "port", "", "HTTP 监听端口 (默认 "+backend.DefaultPort+")")
	flagSet.StringVar(&portArg, "p", "", "HTTP 监听端口 (同 --port)")
	flagSet.StringVar(&dbArg, "db", "", "SQLite 数据库文件路径")
	flagSet.BoolVar(&debugArg, "debug", false, "开启详细调试日志（全链路计时）")
	flagSet.BoolVar(&availArg, "availability-check", true, "站源可用性探测（默认开启；--availability-check=false 关闭）")
	flagSet.BoolVar(&noAuthArg, "no-auth", false, "调试模式：跳过所有 API 接口鉴权校验（默认关闭，仅本地接口调试用）")
	flagSet.BoolVar(&trustProxyArg, "trust-proxy", false, "信任反向代理的 X-Forwarded-For / X-Real-IP（仅部署在可信反代之后时开启）")
	flagSet.StringVar(&tmdbKeyArg, "tmdb-key", "", "TMDB API key（豆瓣风控时的第二数据源；也可用环境变量 TMDB_API_KEY）")
	flagSet.BoolVar(&showHelp, "help", false, "显示帮助信息")
	flagSet.BoolVar(&showHelp, "h", false, "显示帮助信息 (同 --help)")
	flagSet.BoolVar(&showVersion, "version", false, "显示版本信息 (构建时间 / Git 提交)")
	flagSet.BoolVar(&showVersion, "v", false, "显示版本信息 (同 --version)")
	flagSet.SetOutput(os.Stderr)
	flagSet.Usage = func() { printUsage(os.Stderr) }

	if err := flagSet.Parse(os.Args[1:]); err != nil {
		// flagSet.Parse 已通过 flagSet.Usage 打印帮助，此处以非零码退出。
		os.Exit(2)
	}

	// -h / --help：打印帮助后退出，不启动服务。
	if showHelp {
		printUsage(os.Stdout)
		os.Exit(0)
	}

	// -v / --version：打印版本信息后退出，不启动服务。
	if showVersion {
		printVersion(os.Stdout)
		os.Exit(0)
	}

	// 不带任何参数直接执行：先输出帮助信息作为使用提示，再以默认端口启动服务。
	if len(os.Args) == 1 {
		printUsage(os.Stdout)
	}

	// TMDB key：参数优先，环境变量兜底。
	tmdbKey := tmdbKeyArg
	if tmdbKey == "" {
		tmdbKey = os.Getenv("TMDB_API_KEY")
	}
	backend.SetTMDBKey(tmdbKey)

	avail := availArg
	err := backend.Serve(backend.ServeOptions{
		Port:              portArg,
		DBPath:            dbArg,
		Debug:             debugArg,
		AvailabilityCheck: &avail,
		NoAuth:            noAuthArg,
		TrustProxy:        trustProxyArg,
		Public:            true, // 命令行部署场景监听全部接口（与历史行为一致）
	})
	if err != nil {
		log.Fatalf("server error: %v", err)
	}
}

// printVersion writes the build/version information to w.
func printVersion(w io.Writer) {
	fmt.Fprintf(w, "kanju (影视资源聚合服务)\n")
	fmt.Fprintf(w, "构建时间: %s\n", buildTime)
	fmt.Fprintf(w, "Git 提交: %s\n", gitCommit)
}

// printUsage writes the command-line help to w. It documents the program's
// purpose, every flag, and concrete usage examples so operators can configure
// the binary without guessing.
func printUsage(w io.Writer) {
	fmt.Fprint(w, `Kanju 影视资源聚合服务

用途:
  Kanju 是一个影视资源搜索与聚合服务，内置可播放的影视站点源，
  提供搜索、详情、播放与离线下载能力。本程序同时托管 HTTP API 与前端页面。

用法:
  kanju [选项]

选项:
  -p, --port <端口>        HTTP 监听端口 (默认 `+backend.DefaultPort+`)
      --db <路径>          SQLite 数据库文件路径
                          (默认 <可执行文件所在目录>/data/kanju.db；
                           相对路径相对于当前工作目录解析)
      --debug             开启详细调试日志（全链路计时）
      --availability-check 站源可用性探测（默认开启；=false 关闭）
      --no-auth           调试模式：跳过所有 API 接口鉴权（默认关闭，仅本地调试用）
      --trust-proxy       信任反向代理的 X-Forwarded-For / X-Real-IP
                          （仅当服务位于可信反向代理之后时开启，否则客户端可伪造该头绕过限流）
  -h, --help               显示本帮助信息并退出
  -v, --version            显示版本信息 (构建时间 / Git 提交) 并退出

示例:
  kanju                           # 使用默认端口 `+backend.DefaultPort+` 启动
  kanju -p 8080                  # 监听 8080 端口
  kanju --port 8080              # 同上 (-p / --port 等价)
  kanju --db /var/data/kanju.db  # 自定义数据库路径
  kanju --debug                  # 开启详细调试日志
  kanju --availability-check=false  # 关闭站源可用性探测
  kanju --no-auth                # 调试模式：跳过所有 API 鉴权（无需登录即可访问）
  kanju -h                       # 显示帮助信息并退出
  kanju -v                       # 显示版本信息 (构建时间 / Git 提交)

默认管理员账号: admin / admin
`)
}
