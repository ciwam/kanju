package backend

// serve.go — 库入口：让宿主进程（macOS/iOS/Android 客户端、测试、其它 Go
// 程序）在进程内启动完整的 kanju HTTP 服务。命令行入口在 cmd/kanju/main.go，
// 它解析 flag 后最终也走这里的 Serve / Start。

import (
	"context"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"strconv"
	"time"
)

// ServeOptions 描述一次进程内启动的全部可调项。零值即合理默认：
// 随机端口、可执行文件目录下的 data/kanju.db。
type ServeOptions struct {
	// Port 为空则绑定随机空闲端口（Start 会回填实际端口到 Addr）。
	Port string
	// DBPath 为空则用 <可执行文件目录>/data/kanju.db。
	DBPath string
	// StaticFS 覆盖内嵌前端（测试可注入内存 FS）；nil 用 embeddedStatic。
	StaticFS fs.FS
	// Debug 开启全链路计时日志。
	Debug bool
	// AvailabilityCheck 关闭站源可用性探测（默认开启，false 才生效语义由调用方决定）。
	AvailabilityCheck *bool
	// NoAuth 跳过鉴权（仅测试用）。
	NoAuth bool
	// TrustProxy 信任 X-Forwarded-For。
	TrustProxy bool
	// LogOutput 接收启动横幅等运营日志；nil 用标准 log。
	LogOutput *log.Logger
}

// validate 检查端口合法性。
func (o *ServeOptions) validate() error {
	if o.Port != "" {
		n, err := strconv.Atoi(o.Port)
		if err != nil || n < 1 || n > 65535 {
			return fmt.Errorf("非法端口 %q，端口需为 1-65535 之间的整数", o.Port)
		}
	}
	return nil
}

func (o *ServeOptions) apply() {
	debugMode = o.Debug
	authBypass = o.NoAuth
	trustProxy = o.TrustProxy
	if o.AvailabilityCheck != nil {
		availabilityCheckEnabled = *o.AvailabilityCheck
	}
}

// Serve 以阻塞方式启动 HTTP 服务（等价原命令行行为的库形态）。
// 返回时说明服务已因错误退出。
func Serve(opts ServeOptions) error {
	srv, err := startServer(opts)
	if err != nil {
		return err
	}
	err = srv.Wait()
	if err == http.ErrServerClosed {
		return nil
	}
	return err
}

// Start 在后台 goroutine 启动服务并立即返回。
// Addr 是实际监听的 "127.0.0.1:<port>"（Port 为空时自动选端口）。
// Stop 优雅关停（关闭数据库）；重复调用安全。
func Start(opts ServeOptions) (addr string, stop func(), err error) {
	srv, err := startServer(opts)
	if err != nil {
		return "", func() {}, err
	}
	go func() { _ = srv.Wait() }()
	return srv.addr, srv.stop, nil
}

// running 是 startServer 的产物：已监听、待服务的实例。
type running struct {
	http *http.Server
	addr string
	db   *Server
	stop func()
}

// Wait 阻塞直到服务退出。
func (r *running) Wait() error { return r.http.ListenAndServe() }

// startServer 打开数据库、装配路由并完成监听（不开始 Accept）。
func startServer(opts ServeOptions) (*running, error) {
	if err := opts.validate(); err != nil {
		return nil, err
	}
	opts.apply()
	logger := opts.LogOutput
	if logger == nil {
		logger = log.Default()
	}

	staticFS := opts.StaticFS
	if staticFS == nil {
		embedded, e := embeddedStatic()
		if e != nil {
			logger.Printf("警告: 读取内嵌前端失败: %v", e)
		}
		staticFS = embedded
	}

	port := opts.Port
	if port == "" {
		// 预占一个随机端口再释放，避免探测竞态：最终以 Listener 实际地址为准。
		l, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			return nil, fmt.Errorf("分配端口: %w", err)
		}
		port = strconv.Itoa(l.Addr().(*net.TCPAddr).Port)
		_ = l.Close()
	}
	_ = port

	s := &Server{
		tokens:   newTokenCache(),
		rl:       newRateLimiter(),
		staticFS: staticFS,
		port:     port,
	}
	resolvedDB := resolveDBPath(opts.DBPath)
	if err := s.openDB(resolvedDB); err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}
	s.startDBCleanupLoop()

	mux := securityHeaders(gzipMiddleware(s.cors(s.authGate(s.routes()))))
	srv := &http.Server{
		Addr:           ":" + port,
		Handler:        mux,
		ReadTimeout:    15 * time.Second,
		WriteTimeout:   0, // 流式媒体下载无固定时长，靠 ctx 取消与字节上限终止
		IdleTimeout:    120 * time.Second,
		MaxHeaderBytes: 1 << 20,
	}

	// 在独立 Listener 上监听，绑定 127.0.0.1：进程内嵌场景只服务本进程/本机。
	ln, err := net.Listen("tcp", "127.0.0.1:"+port)
	if err != nil {
		_ = s.db.Close()
		return nil, fmt.Errorf("listen: %w", err)
	}
	listenAddr := ln.Addr().String()

	logger.Printf("============================================================")
	logger.Printf("Kanju API server is running!")
	logger.Printf("Local:   http://%s", listenAddr)
	logger.Printf("DB:      %s", resolvedDB)
	logger.Printf("============================================================")

	stopOnce := false
	r := &running{
		http: srv,
		addr: listenAddr,
		db:   s,
		stop: func() {
			if stopOnce {
				return
			}
			stopOnce = true
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer cancel()
			_ = srv.Shutdown(ctx)
			_ = s.db.Close()
		},
	}
		// 用 Serve(ln) 让实际端口与监听地址严格一致（端口竞态下 srv.Addr 可能失效）。
	go func() {
		if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
			logger.Printf("kanju server error: %v", err)
		}
	}()
	return r, nil
}
