package main

import (
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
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

func (s *Server) handleProxyImage(w http.ResponseWriter, r *http.Request) {
	rawURL := r.URL.Query().Get("url")
	if !isURLSafeForFetch(rawURL) {
		http.Error(w, "forbidden", 403)
		return
	}
	client := &http.Client{Timeout: 8 * time.Second}
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		http.Error(w, "bad request", 400)
		return
	}
	req.Header.Set("User-Agent", desktopUA)
	req.Header.Set("Referer", "https://movie.douban.com/")
	req.Header.Set("Accept", "image/avif,image/webp,image/apng,image/*,*/*;q=0.8")
	resp, err := client.Do(req)
	if err != nil {
		http.Error(w, "not found", 404)
		return
	}
	defer resp.Body.Close()
	// Douban 等站点在风控命中时会返回 200 + text/html 的挑战页；必须校验
	// 状态码与内容类型，否则浏览器会把 HTML 当图片渲染（灰屏）。
	if resp.StatusCode != http.StatusOK {
		logWarn("[proxy-image] 上游返回非 200，已拒发 404: url=%s status=%d", rawURL, resp.StatusCode)
		http.Error(w, "upstream error", 404)
		return
	}
	ct := resp.Header.Get("Content-Type")
	if ct == "" || !strings.HasPrefix(ct, "image/") {
		logWarn("[proxy-image] 上游返回非图片内容，已拒发 404 (疑似风控挑战页): url=%s status=%d content-type=%q",
			rawURL, resp.StatusCode, ct)
		http.Error(w, "not an image", 404)
		return
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Cache-Control", "public, max-age=86400")
	_, _ = io.Copy(w, io.LimitReader(resp.Body, 10*1024*1024))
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

func (s *Server) handleStatic(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path
	if p == "/" {
		p = "/index.html"
	}
	clean := filepath.Clean(p)
	file := filepath.Join(s.staticDir, clean)
	if !strings.HasPrefix(file, filepath.Clean(s.staticDir)) {
		http.NotFound(w, r)
		return
	}
	if info, err := os.Stat(file); err == nil && !info.IsDir() {
		http.ServeFile(w, r, file)
		return
	}
	// SPA fallback
	index := filepath.Join(s.staticDir, "index.html")
	if _, err := os.Stat(index); err == nil {
		http.ServeFile(w, r, index)
		return
	}
	http.NotFound(w, r)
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
	staticDir := envOr("STATIC_DIR", DefaultStatic)

	s := &Server{
		tokens:    newTokenCache(),
		rl:        newRateLimiter(),
		staticDir: staticDir,
		port:      port,
	}
	if err := s.openDB(dbPath); err != nil {
		log.Fatalf("open database: %v", err)
	}
	defer s.db.Close()

	addr := ":" + port
	logInfo("============================================================")
	logInfo("Kanju API server is running!")
	logInfo("Local:   http://localhost:%s", port)
	logInfo("Static:  %s", staticDir)
	logInfo("DB:      %s", dbPath)
	logInfo("============================================================")

	mux := s.cors(s.routes())
	if err := http.ListenAndServe(addr, mux); err != nil {
		log.Fatalf("server error: %v", err)
	}
}
