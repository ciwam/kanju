package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/PuerkitoBio/goquery"
)

var (
	reYearStrip   = regexp.MustCompile(`\s*\(\d{4}\)$`)
	reYearExtract = regexp.MustCompile(`.*\((\d{4})\)$`)
	reDesc        = regexp.MustCompile(`<meta[^>]+name="description"[^>]+content="([^"]+)"`)
	reWhitespace  = regexp.MustCompile(`\s+`)
)

// trustProxy 控制 clientIP 是否信任反向代理设置的 X-Forwarded-For / X-Real-IP。
// 默认关闭：服务直接对客户端开放时，XFF 完全可由客户端伪造，若被限流逻辑信任
// 即可绕过登录/注册/搜索限流。仅在服务确实位于可信反向代理之后（由部署者显式
// 通过 --trust-proxy 开启）时才应读取这些头。
var trustProxy = false

func clientIP(r *http.Request) string {
	// 仅在显式信任反向代理时读取 XFF/X-Real-IP；否则一律用 TCP 对端地址，
	// 防止客户端伪造 XFF 绕过 IP 限流。
	if trustProxy {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			parts := strings.Split(xff, ",")
			return strings.TrimSpace(parts[0])
		}
		if xri := r.Header.Get("X-Real-IP"); xri != "" {
			return xri
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func isUrlReachable(rawURL string) bool {
	client := safeHTTPClientNoRedirect(8 * time.Second)
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		return false
	}
	req.Header.Set("User-Agent", desktopUA)
	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	return resp.StatusCode == 200 || resp.StatusCode == 301 || resp.StatusCode == 302
}

func fetchURLContent(rawURL string) (string, error) {
	client := safeHTTPClient(10 * time.Second)
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", desktopUA)
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return "", fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	b, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

func buildTestURL(baseURL, searchURL string) string {
	if searchURL != "" {
		t := strings.Replace(searchURL, "{search}", "test", 1)
		if strings.HasPrefix(t, "http") {
			return t
		}
		return baseURL + t
	}
	return baseURL
}

// ---- source update ----

func (s *Server) handleCheckSourceUpdate(w http.ResponseWriter, r *http.Request) {
	if _, err := s.requireAdmin(r); err != nil {
		writeJSON(w, 200, fail("无权限"))
		return
	}
	var baseURL string
	if r.Method == http.MethodPost {
		m, _ := readJSONMap(w, r)
		baseURL = getStr(m, "baseUrl")
	} else {
		baseURL = r.URL.Query().Get("baseUrl")
	}
	if baseURL == "" {
		s.handleCheckAllSourceUpdates(w, r)
		return
	}
	source, err := s.getSiteSourceByBaseURL(baseURL)
	if err != nil || source == nil {
		writeJSON(w, 200, fail("站源不存在"))
		return
	}
	result := map[string]any{
		"isSuccess":     true,
		"name":          source.Name,
		"baseUrl":       source.BaseURL,
		"backupBaseUrl": source.BackupBaseURL,
	}
	testURL := buildTestURL(source.BaseURL, source.SearchURL)
	apiReachable := isUrlReachable(testURL)
	result["apiReachable"] = apiReachable
	result["testUrl"] = testURL
	if !apiReachable && source.BackupBaseURL != "" {
		backupTest := buildTestURL(source.BackupBaseURL, source.SearchURL)
		result["backupReachable"] = isUrlReachable(backupTest)
		result["backupTestUrl"] = backupTest
	}
	if source.RemoteConfigURL != "" {
		if cfg, e := fetchURLContent(source.RemoteConfigURL); e == nil {
			result["hasRemoteConfig"] = true
			result["remoteConfig"] = cfg
		} else {
			result["hasRemoteConfig"] = false
			result["remoteConfigError"] = e.Error()
		}
	} else {
		result["hasRemoteConfig"] = false
	}
	writeJSON(w, 200, result)
}

// handleCheckAllSourceUpdates 并发检查所有站源的连通性/远程配置，
// 避免串行逐个探测（每个源最长 8-10s 超时）把 admin 检查拖到几十秒。
func (s *Server) handleCheckAllSourceUpdates(w http.ResponseWriter, r *http.Request) {
	sources, err := s.getAllSiteSources()
	if err != nil {
		writeJSON(w, 200, fail("获取站源失败"))
		return
	}
	const checkConcurrency = 6
	type srcResult struct {
		res map[string]any
	}
	ch := make(chan srcResult, len(sources))
	sem := make(chan struct{}, checkConcurrency)
	var wg sync.WaitGroup
	for _, source := range sources {
		wg.Add(1)
		sem <- struct{}{}
		go func(source *SiteSource) {
			defer wg.Done()
			defer func() { <-sem }()
			res := map[string]any{
				"name":          source.Name,
				"baseUrl":       source.BaseURL,
				"backupBaseUrl": source.BackupBaseURL,
				"enabled":       source.IsDisable == 0,
			}
			testURL := buildTestURL(source.BaseURL, source.SearchURL)
			reachable := isUrlReachable(testURL)
			res["apiReachable"] = reachable
			res["testUrl"] = testURL
			if !reachable && source.BackupBaseURL != "" {
				backupTest := buildTestURL(source.BackupBaseURL, source.SearchURL)
				res["backupReachable"] = isUrlReachable(backupTest)
				res["backupTestUrl"] = backupTest
			}
			if source.RemoteConfigURL != "" {
				if cfg, e := fetchURLContent(source.RemoteConfigURL); e == nil {
					res["hasRemoteConfig"] = true
					res["remoteConfigUpdated"] = true
					res["remoteConfig"] = cfg
				} else {
					res["hasRemoteConfig"] = true
					res["remoteConfigUpdated"] = false
					res["remoteConfigError"] = e.Error()
				}
			} else {
				res["hasRemoteConfig"] = false
				res["remoteConfigUpdated"] = false
			}
			ch <- srcResult{res: res}
		}(source)
	}
	go func() { wg.Wait(); close(ch) }()
	results := []map[string]any{}
	for r := range ch {
		results = append(results, r.res)
	}
	writeJSON(w, 200, map[string]any{"isSuccess": true, "data": results})
}

func (s *Server) handleApplySourceUpdate(w http.ResponseWriter, r *http.Request) {
	if _, err := s.requireAdmin(r); err != nil {
		writeJSON(w, 200, fail("无权限"))
		return
	}
	m, err := readJSONMap(w, r)
	if err != nil {
		writeJSON(w, 200, fail("请求格式错误"))
		return
	}
	baseURL := getStr(m, "baseUrl")
	remoteConfig := getStr(m, "remoteConfig")
	if baseURL == "" || remoteConfig == "" {
		writeJSON(w, 200, fail("参数不完整"))
		return
	}
	source, err := s.getSiteSourceByBaseURL(baseURL)
	if err != nil || source == nil {
		writeJSON(w, 200, fail("站源不存在"))
		return
	}
	var cfg map[string]any
	if err := json.Unmarshal([]byte(remoteConfig), &cfg); err != nil {
		writeJSON(w, 200, fail("更新失败: "+err.Error()))
		return
	}
	if v := getMapStr(cfg, "name"); v != "" {
		source.Name = v
	}
	if v := getMapStr(cfg, "baseUrl"); v != "" {
		source.BaseURL = v
	}
	if v := getMapStr(cfg, "searchUrl"); v != "" {
		source.SearchURL = v
	}
	if v := getMapStr(cfg, "apiDetailUrl"); v != "" {
		source.ApiDetailURL = v
	}
	if v := getMapStr(cfg, "sourceType"); v != "" {
		source.SourceType = v
	}
	if v := getMapStr(cfg, "userAgent"); v != "" {
		source.UserAgent = v
	}
	if err := s.saveSiteSource(toMap(source)); err != nil {
		writeJSON(w, 200, fail("更新失败: "+err.Error()))
		return
	}
	writeJSON(w, 200, map[string]any{"isSuccess": true, "msg": "站源已更新"})
}

func (s *Server) handleSwitchToBackup(w http.ResponseWriter, r *http.Request) {
	if _, err := s.requireAdmin(r); err != nil {
		writeJSON(w, 200, fail("无权限"))
		return
	}
	m, err := readJSONMap(w, r)
	if err != nil {
		writeJSON(w, 200, fail("请求格式错误"))
		return
	}
	baseURL := getStr(m, "baseUrl")
	source, err := s.getSiteSourceByBaseURL(baseURL)
	if err != nil || source == nil {
		writeJSON(w, 200, fail("站源不存在"))
		return
	}
	if source.BackupBaseURL == "" {
		writeJSON(w, 200, fail("该站源没有备用地址"))
		return
	}
	oldBase := source.BaseURL
	newBase := source.BackupBaseURL
	if source.SearchURL != "" {
		source.SearchURL = strings.Replace(source.SearchURL, oldBase, newBase, 1)
	}
	source.BaseURL = newBase
	source.BackupBaseURL = oldBase
	if err := s.saveSiteSource(toMap(source)); err != nil {
		writeJSON(w, 200, fail("切换失败: "+err.Error()))
		return
	}
	writeJSON(w, 200, map[string]any{"isSuccess": true, "msg": "已切换到备用地址: " + newBase})
}

// toMap converts a SiteSource back into a map for re-saving.
func toMap(ss *SiteSource) map[string]any {
	b, _ := json.Marshal(ss)
	var m map[string]any
	_ = json.Unmarshal(b, &m)
	return m
}

// ---- douban ----

func (s *Server) handleDouban(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	// keyword search: reuse the homepage's douban-subject detail flow by
	// returning one card per unique film (deduplicated by douban id), so the
	// search page can navigate to /subject/:id just like the homepage grid.
	if kw := strings.TrimSpace(q.Get("q")); kw != "" {
		s.handleDoubanSearch(w, kw)
		return
	}
	dType := q.Get("type")
	tag := q.Get("tag")
	limit := q.Get("limit")
	start := q.Get("start")
	sort := q.Get("sort")
	if limit == "" {
		limit = "20"
	}
	if start == "" {
		start = "0"
	}
	u := "https://movie.douban.com/j/search_subjects?type=" + url.QueryEscape(dType) +
		"&tag=" + url.QueryEscape(tag) + "&page_limit=" + limit + "&page_start=" + start
	if sort != "" {
		u += "&sort=" + url.QueryEscape(sort)
	}
	req, _ := http.NewRequest(http.MethodGet, u, nil)
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
	req.Header.Set("Referer", "https://movie.douban.com/")
	resp, err := safeHTTPClient(10 * time.Second).Do(req)
	if err != nil {
		writeJSON(w, 200, fail("查询豆瓣失败，请稍后重试"))
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		writeJSON(w, 200, fail(fmt.Sprintf("豆瓣接口返回异常，状态码: %d", resp.StatusCode)))
		return
	}
	b, _ := io.ReadAll(resp.Body)
	var obj struct {
		Subjects []map[string]any `json:"subjects"`
	}
	if err := json.Unmarshal(b, &obj); err != nil {
		writeJSON(w, 200, fail("查询豆瓣失败，请稍后重试"))
		return
	}
	list := []map[string]any{}
	for _, v := range obj.Subjects {
		list = append(list, map[string]any{
			"title":        getMapStr(v, "title"),
			"cover":        getMapStr(v, "cover"),
			"url":          getMapStr(v, "url"),
			"rate":         getMapStr(v, "rate"),
			"episodesInfo": getMapStr(v, "episodes_info"),
		})
	}
	writeJSON(w, 200, map[string]any{"isSuccess": true, "data": list})
}

// handleDoubanSearch performs a free-text keyword search against Douban and
// returns one subject per unique film (deduplicated by douban id), matching the
// shape of the homepage grid so the search page can reuse the same cards and
// navigate to /subject/:id. It uses Douban's suggest endpoint, which is stable
// and returns id/title/url/cover for each match.
func (s *Server) handleDoubanSearch(w http.ResponseWriter, keyword string) {
	keyword = strings.TrimSpace(keyword)
	if keyword == "" {
		writeJSON(w, 200, fail("搜索词不能为空"))
		return
	}
	u := "https://movie.douban.com/j/subject_suggest?q=" + url.QueryEscape(keyword)
	req, _ := http.NewRequest(http.MethodGet, u, nil)
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
	req.Header.Set("Referer", "https://movie.douban.com/")
	resp, err := safeHTTPClient(10 * time.Second).Do(req)
	if err != nil {
		writeJSON(w, 200, fail("搜索失败，请稍后重试"))
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		writeJSON(w, 200, fail(fmt.Sprintf("豆瓣接口返回异常，状态码: %d", resp.StatusCode)))
		return
	}
	b, _ := io.ReadAll(resp.Body)
	var items []map[string]any
	if err := json.Unmarshal(b, &items); err != nil {
		// Non-JSON (e.g. empty/captcha) -> treat as no results rather than error.
		writeJSON(w, 200, map[string]any{"isSuccess": true, "data": []any{}})
		return
	}
	seen := map[string]bool{}
	list := []map[string]any{}
	for _, it := range items {
		id := getMapStr(it, "id")
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		list = append(list, map[string]any{
			"id":           id,
			"title":        getMapStr(it, "title"),
			"cover":        getMapStr(it, "img"),
			"url":          getMapStr(it, "url"),
			"rate":         "",
			"year":         getMapStr(it, "year"),
			"episodesInfo": "",
		})
	}
	logInfo("douban search: keyword=%q results=%d", keyword, len(list))
	writeJSON(w, 200, map[string]any{"isSuccess": true, "data": list})
}

// doubanCoverViaSuggest resolves a subject's poster by querying Douban's
// suggest endpoint with the (year-stripped) title and matching the returned
// subject id. This is far more reliable than scraping og:image from the
// mobile subject page (which Douban serves inconsistently to non-browser
// clients) and reuses the same cover data the app shows on the home/search
// grids. Returns "" if no cover can be resolved.
func doubanCoverViaSuggest(id, title string) string {
	if id == "" || title == "" {
		return ""
	}
	u := "https://movie.douban.com/j/subject_suggest?q=" + url.QueryEscape(cleanSuggestTitle(title))
	req, _ := http.NewRequest(http.MethodGet, u, nil)
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
	req.Header.Set("Referer", "https://movie.douban.com/")
	client := safeHTTPClient(8 * time.Second)
	resp, err := client.Do(req)
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return ""
	}
	b, _ := io.ReadAll(resp.Body)
	var items []map[string]any
	if err := json.Unmarshal(b, &items); err != nil {
		return ""
	}
	// Prefer the exact id match; fall back to the first result with a cover.
	for _, it := range items {
		if getMapStr(it, "id") == id {
			if c := getMapStr(it, "img"); c != "" {
				return c
			}
		}
	}
	for _, it := range items {
		if c := getMapStr(it, "img"); c != "" {
			return c
		}
	}
	return ""
}

// cleanSuggestTitle trims the trailing foreign/English portion of a bilingual
// title (e.g. "肖申克的救赎 The Shawshank Redemption" -> "肖申克的救赎") so the
// Douban suggest endpoint matches the original name. Titles that do not start
// with CJK are returned unchanged.
func cleanSuggestTitle(title string) string {
	t := strings.TrimSpace(title)
	if t == "" {
		return t
	}
	r0 := []rune(t)[0]
	isCJK := r0 >= 0x4e00 && r0 <= 0x9fff
	if !isCJK {
		return t
	}
	for i, r := range t {
		if r == ' ' {
			return strings.TrimSpace(t[:i])
		}
	}
	return t
}

func (s *Server) handleDoubanSubject(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	id := q.Get("id")
	if id == "" {
		writeJSON(w, 200, fail("缺少 id 参数"))
		return
	}
	cover := q.Get("cover")
	apiURL := "https://movie.douban.com/j/subject_abstract?subject_id=" + url.QueryEscape(id)
	req, _ := http.NewRequest(http.MethodGet, apiURL, nil)
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
	req.Header.Set("Referer", "https://movie.douban.com/")
	resp, err := safeHTTPClient(10 * time.Second).Do(req)
	if err != nil {
		writeJSON(w, 200, fail("获取影片详情失败"))
		return
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	var obj struct {
		R       int            `json:"r"`
		Subject map[string]any `json:"subject"`
	}
	if err := json.Unmarshal(b, &obj); err != nil || obj.R != 0 {
		writeJSON(w, 200, fail("获取详情失败"))
		return
	}
	subject := obj.Subject
	data := map[string]any{}
	data["id"] = id
	data["url"] = "https://movie.douban.com/subject/" + id + "/"
	rawTitle := getMapStr(subject, "title")
	data["title"] = strings.TrimSpace(reYearStrip.ReplaceAllString(rawTitle, ""))
	yr := reYearExtract.ReplaceAllString(rawTitle, "$1")
	if yr == rawTitle {
		yr = getMapStr(subject, "release_year")
	}
	data["year"] = yr
	coverURL := cover
	if coverURL == "" {
		// The subject_abstract response does not carry a usable `cover`, and
		// scraping og:image from the mobile subject page is unreliable (Douban
		// serves inconsistent HTML to non-browser clients). Instead resolve the
		// poster via Douban's suggest endpoint — the same cover data the app
		// already uses on the home/search grids — matching by subject id.
		coverURL = doubanCoverViaSuggest(id, getMapStr(data, "title"))
	}
	data["cover"] = coverURL
	data["rating"] = getMapStr(subject, "rate")
	data["directors"] = subject["directors"]
	data["actors"] = subject["actors"]
	data["genres"] = subject["types"]
	data["region"] = getMapStr(subject, "region")
	data["episodes"] = getMapStr(subject, "episodes_count")
	data["duration"] = getMapStr(subject, "duration")
	data["subtype"] = getMapStr(subject, "subject_type")

	intro := getMapStr(subject, "intro")
	if intro == "" {
		intro = getMapStr(subject, "description")
	}
	if intro == "" {
		intro = getMapStr(subject, "card_subtitle")
	}
	if intro == "" {
		subjectType := getMapStr(subject, "subject_type")
		mobileURL := "https://m.douban.com/movie/subject/" + id + "/"
		if subjectType != "movie" {
			mobileURL = "https://m.douban.com/tv/subject/" + id + "/"
		}
		if doc, e := fetchDoc(mobileURL); e == nil {
			html, _ := doc.Html()
			if m := reDesc.FindStringSubmatch(html); len(m) > 1 {
				if idx := strings.Index(m[1], "简介："); idx >= 0 {
					intro = strings.TrimSpace(m[1][idx+len("简介："):])
				} else {
					intro = strings.TrimSpace(m[1])
				}
			}
		}
	}
	data["intro"] = strings.TrimSpace(reWhitespace.ReplaceAllString(intro, " "))
	writeJSON(w, 200, map[string]any{"isSuccess": true, "data": data})
}

func fetchDoc(rawURL string) (*goquery.Document, error) {
	if !isURLSafeForFetch(rawURL) {
		return nil, fmt.Errorf("blocked")
	}
	client := safeHTTPClient(8 * time.Second)
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148")
	req.Header.Set("Referer", "https://m.douban.com/")
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	return goquery.NewDocumentFromReader(strings.NewReader(string(b)))
}
