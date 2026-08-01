package main

import (
	"fmt"
	"io"
	"io/fs"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

// resolveDBPath returns the database file path.
// If dbPath is explicitly provided (via KANJU_DB) it is used as-is (absolute or
// relative to the current working directory). Otherwise the database lives in a
// data/ subdirectory next to the executable, so a deployment is self-contained
// and the database travels with the binary.
func resolveDBPath(dbPath string) string {
	if dbPath != "" {
		return dbPath
	}
	if exe, err := os.Executable(); err == nil {
		if dir := filepath.Dir(exe); dir != "" {
			return filepath.Join(dir, "data", "kanju.db")
		}
	}
	return DefaultDBPath
}

// ---- proxy (SSRF-safe) ----

func (s *Server) handleProxyPage(w http.ResponseWriter, r *http.Request) {
	rawURL := r.URL.Query().Get("url")
	if !isURLSafeForFetch(rawURL) {
		http.Error(w, "forbidden", 403)
		return
	}
	client := &http.Client{Timeout: 15 * time.Second}
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		http.Error(w, "bad request", 400)
		return
	}
	req.Header.Set("User-Agent", desktopUA)
	resp, err := client.Do(req)
	if err != nil {
		http.Error(w, "not found", 404)
		return
	}
	defer resp.Body.Close()
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	_, _ = io.Copy(w, resp.Body)
}

// doubanImageHosts 是豆瓣图床的所有镜像主机；同一张海报在各主机上的路径完全一致，
// 因此当某一个主机返回风控挑战页（200 + text/html）或 418 时，轮换到其它主机通常能取到真图。
var doubanImageHosts = []string{
	"img1.doubanio.com", "img2.doubanio.com", "img3.doubanio.com",
	"img4.doubanio.com", "img5.doubanio.com", "img6.doubanio.com",
	"img7.doubanio.com", "img8.doubanio.com", "img9.doubanio.com",
}

// buildImageAttempts 生成图床重试候选：豆瓣图床轮换同源主机；其它主机（或非 http(s)）原样返回。
// 最多返回 maxAttempts 个，避免极端情况下把请求拖太久。
func buildImageAttempts(rawURL string, maxAttempts int) []string {
	u, err := url.Parse(rawURL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || !strings.HasSuffix(u.Host, "doubanio.com") {
		return []string{rawURL}
	}
	order := []string{u.Host}
	for _, h := range doubanImageHosts {
		if h != u.Host {
			order = append(order, h)
		}
	}
	out := make([]string, 0, maxAttempts)
	for i, h := range order {
		if i >= maxAttempts {
			break
		}
		cu := *u
		cu.Host = h
		out = append(out, cu.String())
	}
	return out
}

// lastGoodImageHost 记录最近一次成功取到真图的豆瓣图床主机。实测中豆瓣风控会让某些主机
// (如 img9 返回 200+HTML 挑战页、img1 返回 418) 长期不可用，而另一些(如 img2) 长期可用；
// 优先尝试上次成功的主机，可把每张图的冗余请求从 ~3 次降到 1 次。会随风控变化自愈。
var (
	imageHostMu       sync.Mutex
	lastGoodImageHost string
)

// prioritizeGoodHost 把最近成功的图床主机提到候选首位（去重），其余保持原顺序。
func prioritizeGoodHost(attempts []string, good string) []string {
	if good == "" {
		return attempts
	}
	out := make([]string, 0, len(attempts))
	first := true
	for _, a := range attempts {
		u, err := url.Parse(a)
		if err != nil {
			continue
		}
		if first && u.Host == good {
			out = append(out, a)
			first = false
		}
	}
	seen := make(map[string]bool, len(out))
	for _, a := range out {
		seen[a] = true
	}
	for _, a := range attempts {
		if seen[a] {
			continue
		}
		out = append(out, a)
	}
	return out
}

// statusWriter 包装 http.ResponseWriter 以捕获最终写回的状态码，供访问日志使用。
type statusWriter struct {
	http.ResponseWriter
	status      int
	wroteHeader bool
}

func (w *statusWriter) WriteHeader(code int) {
	if !w.wroteHeader {
		w.status = code
		w.wroteHeader = true
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *statusWriter) Write(b []byte) (int, error) {
	if !w.wroteHeader {
		w.status = http.StatusOK
		w.wroteHeader = true
	}
	return w.ResponseWriter.Write(b)
}

func (s *Server) handleProxyImage(w http.ResponseWriter, r *http.Request) {
	rawURL := r.URL.Query().Get("url")
	if !isURLSafeForFetch(rawURL) {
		logWarn("[proxy-image] 非法图片地址，已拒发 403: url=%s", rawURL)
		http.Error(w, "forbidden", 403)
		return
	}
	// 豆瓣图床命中风控时，轮换到其它 imgN 主机重试（路径一致），并交替带/不带 Referer；
	// 部分边缘节点只对其中一种放行。仅在确有候选时才重试，普通站点原样请求。
	attempts := buildImageAttempts(rawURL, 4)
	// 优先尝试最近一次成功的图床主机，避免每次都从被风控的主机重新开始（见 lastGoodImageHost）。
	imageHostMu.Lock()
	good := lastGoodImageHost
	imageHostMu.Unlock()
	attempts = prioritizeGoodHost(attempts, good)
	client := &http.Client{Timeout: 5 * time.Second}
	var lastErr error
	for i, u := range attempts {
		if i > 0 {
			// 轻量退避，缓解风控速率限制
			time.Sleep(time.Duration(100+i*80) * time.Millisecond)
		}
		req, err := http.NewRequest(http.MethodGet, u, nil)
		if err != nil {
			lastErr = err
			continue
		}
		req.Header.Set("User-Agent", desktopUA)
		req.Header.Set("Accept", "image/avif,image/webp,image/apng,image/*,*/*;q=0.8")
		// 交替尝试带/不带 Referer：部分豆瓣边缘节点仅对其中一种放行
		if i%2 == 0 {
			req.Header.Set("Referer", "https://movie.douban.com/")
		} else {
			req.Header.Del("Referer")
		}
		resp, err := client.Do(req)
		if err != nil {
			lastErr = err
			continue
		}
		// 校验状态码与内容类型：风控挑战页是 200 + text/html，绝不能作为图片下发给浏览器（否则灰屏）。
		ct := resp.Header.Get("Content-Type")
		if resp.StatusCode != http.StatusOK || ct == "" || !strings.HasPrefix(ct, "image/") {
			resp.Body.Close()
			lastErr = fmt.Errorf("status=%d ct=%q", resp.StatusCode, ct)
			continue
		}
		w.Header().Set("Content-Type", ct)
		w.Header().Set("Cache-Control", "public, max-age=86400")
		_, _ = io.Copy(w, io.LimitReader(resp.Body, 10*1024*1024))
		resp.Body.Close()
		// 记下来，下次优先走这个图床，少做冗余重试
		if hu, e := url.Parse(u); e == nil {
			imageHostMu.Lock()
			lastGoodImageHost = hu.Host
			imageHostMu.Unlock()
		}
		return
	}
	logWarn("[proxy-image] 全部图床尝试失败，已拒发 404: url=%s err=%v", rawURL, lastErr)
	http.Error(w, "not an image", 404)
}

// handleProxyMedia streams arbitrary media (m3u8 playlists, .ts segments, mp4,
// AES keys, ...) through the SSRF-safe fetcher so the browser can download
// offline content without being blocked by cross-origin restrictions. Bytes are
// streamed (not buffered) so large files do not exhaust memory.
func (s *Server) handleProxyMedia(w http.ResponseWriter, r *http.Request) {
	rawURL := r.URL.Query().Get("url")
	if !isURLSafeForFetch(rawURL) {
		http.Error(w, "forbidden", 403)
		return
	}
	client := &http.Client{Timeout: 120 * time.Second}
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		http.Error(w, "bad request", 400)
		return
	}
	req.Header.Set("User-Agent", desktopUA)
	req.Header.Set("Referer", rawURL)
	resp, err := client.Do(req)
	if err != nil {
		http.Error(w, "not found", 404)
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		logWarn("[proxy-media] 上游返回非 200，已拒发 404: url=%s status=%d", rawURL, resp.StatusCode)
		http.Error(w, "upstream error", 404)
		return
	}
	ct := resp.Header.Get("Content-Type")
	if ct != "" {
		w.Header().Set("Content-Type", ct)
	}
	w.Header().Set("Cache-Control", "public, max-age=86400")
	// 媒体可能很大（整段 mp4），仅做上限保护，默认流式透传。
	const maxMediaBytes int64 = 3 << 30 // 3 GiB
	_, _ = io.Copy(w, io.LimitReader(resp.Body, maxMediaBytes))
}

// ---- poster fallback (alternate source) ----
//
// 豆瓣图床对「部分」海报做了全主机风控（img1..img9 全部返回 200+HTML 挑战页 / 418），
// 这种海报无法通过轮换同源主机救回。此时回退到已配置的 MacCMS 资源站，按片名检索 vod_pic
// 作为替代海报。MacCMS 海报走既有 /api/proxy/image（已 SSRF 加固），前端拿到的仍是
// 一个可被同源代理下来的地址。按片名检索开销较大（需逐个站源发网络请求），故做了内存缓存
// （含负缓存，避免未命中时反复检索）与并发上限（避免打爆站源）。

var (
	posterCacheMu sync.Mutex
	posterCache   = map[string]posterCacheEntry{}
)

type posterCacheEntry struct {
	poster string
	exp    time.Time
}

const posterCacheTTL = 24 * time.Hour

func getCachedPoster(title string) (string, bool) {
	posterCacheMu.Lock()
	defer posterCacheMu.Unlock()
	e, ok := posterCache[title]
	if !ok || time.Now().After(e.exp) {
		if ok {
			delete(posterCache, title)
		}
		return "", false
	}
	return e.poster, true
}

func setCachedPoster(title, poster string) {
	posterCacheMu.Lock()
	defer posterCacheMu.Unlock()
	posterCache[title] = posterCacheEntry{poster: poster, exp: time.Now().Add(posterCacheTTL)}
}

// normalizeTitle 去掉空格（半/全角）并转小写，便于片名模糊比对。
func normalizeTitle(t string) string {
	r := strings.ToLower(strings.TrimSpace(t))
	r = strings.ReplaceAll(r, " ", "")
	r = strings.ReplaceAll(r, "　", "")
	return r
}

// titlesMatch 判断两个片名是否指向同一作品：标准化后全等，或一方（≥2 字符）被另一方包含。
// 后者用于「银魂」⊂「银魂 走光篇」、「钢铁侠」⊂「钢铁侠3」这类常见差异。
func titlesMatch(a, b string) bool {
	an := normalizeTitle(a)
	bn := normalizeTitle(b)
	if an == "" || bn == "" {
		return false
	}
	if an == bn {
		return true
	}
	short, long := an, bn
	if len(short) > len(long) {
		short, long = long, short
	}
	if utf8.RuneCountInString(short) >= 2 && strings.Contains(long, short) {
		return true
	}
	return false
}

// findPosterByTitle 在已启用的资源站中按片名检索替代海报。并发检索、首个命中即返回，
// 失败（全部未命中）返回 ("", false)。结果按片名缓存（含负缓存）。
func (s *Server) findPosterByTitle(title string) (string, bool) {
	if title == "" {
		return "", false
	}
	if p, ok := getCachedPoster(title); ok {
		if p == "" {
			return "", false
		}
		return p, true
	}
	sources, err := s.getActiveSiteSources()
	if err != nil {
		logErrorStack("[poster] 读取资源站失败: %v", err)
		return "", false
	}
	const maxSources = 4
	if len(sources) > maxSources {
		sources = sources[:maxSources]
	}
	type posterResult struct {
		poster string
		source string
	}
	ch := make(chan posterResult, len(sources))
	sem := make(chan struct{}, 4) // 并发上限，避免一次性打爆所有站源
	var wg sync.WaitGroup
	for _, src := range sources {
		wg.Add(1)
		go func(src *SiteSource) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			res, serr := s.search(src, title)
			if serr != nil {
				ch <- posterResult{}
				return
			}
			data, ok := res["data"].([]map[string]any)
			if !ok {
				ch <- posterResult{}
				return
			}
			for _, item := range data {
				t := getMapStr(item, "title")
				cover := getMapStr(item, "cover")
				if cover == "" {
					continue
				}
				if titlesMatch(t, title) {
					ch <- posterResult{poster: cover, source: src.Name}
					return
				}
			}
			ch <- posterResult{}
		}(src)
	}
	go func() {
		wg.Wait()
		close(ch)
	}()
	found := ""
	for res := range ch {
		if res.poster != "" {
			found = res.poster
			break
		}
	}
	setCachedPoster(title, found)
	if found == "" {
		return "", false
	}
	return found, true
}

// handlePoster 供前端在豆瓣海报彻底失败时，按片名回退检索替代海报。
// 返回 { "poster": "<rawURL>" }，前端再经 /api/proxy/image 同源代理下来。
func (s *Server) handlePoster(w http.ResponseWriter, r *http.Request) {
	title := strings.TrimSpace(r.URL.Query().Get("title"))
	if title == "" {
		writeJSON(w, 400, map[string]any{"poster": ""})
		return
	}
	poster, ok := s.findPosterByTitle(title)
	if !ok {
		writeJSON(w, 404, map[string]any{"poster": ""})
		return
	}
	writeJSON(w, 200, map[string]any{"poster": poster})
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]any{"status": "UP"})
}

// ---- CORS ----

func (s *Server) cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// ---- static (SPA) ----

// handleStatic 从静态文件系统（内嵌或磁盘覆盖）提供 SPA。
// 请求的静态文件不存在时回退到 index.html，以支持前端 history 路由。
func (s *Server) handleStatic(w http.ResponseWriter, r *http.Request) {
	p := strings.TrimPrefix(filepath.Clean(r.URL.Path), "/")
	if p == "" {
		p = "index.html"
	}
	// 文件不存在 → SPA 回退到 index.html（前端路由用）
	if _, err := fs.Stat(s.staticFS, p); err != nil {
		p = "index.html"
	}
	http.ServeFileFS(w, r, s.staticFS, p)
}

// ---- routes ----

func (s *Server) routes() *http.ServeMux {
	mux := http.NewServeMux()
	reg := func(pattern string, h http.HandlerFunc) {
		mux.HandleFunc(pattern, h)
	}
	// auth
	reg("POST /api/auth/register", s.handleRegister)
	reg("POST /api/auth/login", s.handleLogin)
	reg("POST /api/auth/logout", s.handleLogout)
	reg("GET /api/auth/me", s.handleMe)
	// admin
	reg("GET /api/admin/users", s.handleAdminUsers)
	reg("GET /api/admin/history", s.handleAdminHistory)
	reg("GET /api/admin/favorites", s.handleAdminFavorites)
	// search/detail/play
	reg("GET /api/search/stream", s.handleSearchStream)
	reg("POST /api/detail", s.handleDetail)
	reg("POST /api/play", s.handlePlay)
	// sources
	reg("GET /api/sources", s.handleGetSources)
	reg("POST /api/sources", s.handleSaveSource)
	reg("POST /api/sources/delete", s.handleDeleteSource)
	reg("POST /api/sources/toggle", s.handleToggleSource)
	reg("POST /api/sources/batch", s.handleBatchSaveSources)
	reg("POST /api/sources/check-update", s.handleCheckSourceUpdate)
	reg("POST /api/sources/apply-update", s.handleApplySourceUpdate)
	reg("POST /api/sources/switch-backup", s.handleSwitchToBackup)
	// history / favorites
	reg("GET /api/history", s.handleGetHistory)
	reg("POST /api/history", s.handleSaveHistory)
	reg("GET /api/favorites", s.handleGetFavorites)
	reg("POST /api/favorites", s.handleSaveFavorite)
	reg("POST /api/favorites/delete", s.handleRemoveFavorite)
	// live
	reg("GET /api/live", s.handleGetLiveChannels)
	// douban
	reg("GET /api/douban", s.handleDouban)
	reg("GET /api/douban/subject", s.handleDoubanSubject)
	// poster fallback (alternate source when Douban CDN blocks a poster)
	reg("GET /api/poster", s.handlePoster)
	// proxy
	reg("GET /api/proxy/page", s.handleProxyPage)
	reg("GET /api/proxy/image", s.handleProxyImage)
	reg("GET /api/proxy/media", s.handleProxyMedia)
	// health
	reg("GET /actuator/health", s.handleHealth)
	// static SPA catch-all
	mux.Handle("/", s.cors(http.HandlerFunc(s.handleStatic)))
	return mux
}

func main() {
	// Enable verbose (full-chain) logging only when KANJU_DEBUG=1.
	initDebug()
	// Microsecond timestamps on every log line so slow-path analysis is precise.
	log.SetFlags(log.LstdFlags | log.Lmicroseconds)

	port := envOr("PORT", DefaultPort)
	dbPath := resolveDBPath(envOr("KANJU_DB", ""))
	staticEnv := envOr("STATIC_DIR", "")

	// 静态资源：默认使用编译进二进制的内嵌前端；若显式设置了 STATIC_DIR
	// 且该目录存在，则从磁盘加载（开发热更新时可不重新编译 Go）。
	var staticFS fs.FS
	if staticEnv != "" {
		if info, err := os.Stat(staticEnv); err == nil && info.IsDir() {
			staticFS = os.DirFS(staticEnv)
			logPrint("Static:  %s (filesystem override)", staticEnv)
		} else {
			logPrint("STATIC_DIR=%q 不存在，回退到内嵌前端", staticEnv)
			staticFS, _ = embeddedStatic()
		}
	} else {
		staticFS, _ = embeddedStatic()
		logPrint("Static:  embedded (前端已编译进二进制)")
	}

	s := &Server{
		tokens:   newTokenCache(),
		rl:       newRateLimiter(),
		staticFS: staticFS,
		port:     port,
	}
	if err := s.openDB(dbPath); err != nil {
		log.Fatalf("open database: %v", err)
	}
	defer s.db.Close()

	addr := ":" + port
	logPrint("============================================================")
	logPrint("Kanju API server is running!")
	logPrint("Local:   http://localhost:%s", port)
	logPrint("DB:      %s", dbPath)
	logPrint("============================================================")

	mux := s.cors(s.routes())
	if err := http.ListenAndServe(addr, mux); err != nil {
		log.Fatalf("server error: %v", err)
	}
}
