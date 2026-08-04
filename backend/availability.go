package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"strings"
	"sync"
	"time"
)

// availabilityCheckEnabled toggles the pre-display source availability gate.
// It is on by default; pass --availability-check=false to disable (the search
// stream then behaves exactly as before, showing every searchable source).
var availabilityCheckEnabled = true

// mediaProbeResult reports whether a resolved media URL is usable for playback
// and for offline download. Both are derived from the same underlying URL (the
// app downloads through /api/proxy/media using the very URL /api/play returns),
// so a reachable, non-empty media resource is both playable and downloadable.
// For HLS (m3u8) we additionally probe the first segment to validate the
// download path specifically; a reachable playlist with an unreachable segment
// is still considered playable (the player may adapt) but flagged undownloadable.
type mediaProbeResult struct {
	Playable     bool
	Downloadable bool
	Info         string
}

// probeMedia validates that a resolved media URL actually serves playable /
// downloadable content. It is SSRF-safe (reuses isURLSafeForFetch) and never
// downloads more than a small preview of the resource.
func (s *Server) probeMedia(rawURL, mediaType string) mediaProbeResult {
	start := time.Now()
	status := 0
	var ct string

	finish := func(r mediaProbeResult) mediaProbeResult {
		logInfo("avail: probe url=%s type=%s status=%d ct=%q dur=%s -> play=%v down=%v info=%q",
			rawURL, mediaType, status, ct, time.Since(start), r.Playable, r.Downloadable, r.Info)
		return r
	}

	if rawURL == "" {
		return finish(mediaProbeResult{Info: "empty media url"})
	}
	if !isURLSafeForFetch(rawURL) {
		return finish(mediaProbeResult{Info: "blocked by security policy"})
	}
	client := safeHTTPClientWithRedirect(probeMediaTimeout)
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		return finish(mediaProbeResult{Info: "bad url"})
	}
	req.Header.Set("User-Agent", desktopUA)
	req.Header.Set("Referer", getBaseURL(rawURL))
	// Ask for a tiny slice of direct media so we never pull a whole file just
	// to confirm reachability.
	if mediaType == "mp4" || mediaType == "flv" || mediaType == "mpd" {
		req.Header.Set("Range", "bytes=0-0")
	}
	resp, err := client.Do(req)
	if err != nil {
		return finish(mediaProbeResult{Info: "fetch failed: " + err.Error()})
	}
	defer resp.Body.Close()
	status = resp.StatusCode
	ct = resp.Header.Get("Content-Type")
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusPartialContent {
		return finish(mediaProbeResult{Info: fmt.Sprintf("status %d", resp.StatusCode)})
	}

	switch mediaType {
	case "m3u8":
		body, err := io.ReadAll(io.LimitReader(resp.Body, availabilityMediaProbeBytes))
		if err != nil {
			return finish(mediaProbeResult{Info: "playlist read failed"})
		}
		if !strings.Contains(string(body), "#EXTM3U") {
			// Not a real playlist (often an HTML error / challenge page).
			return finish(mediaProbeResult{Info: "not a valid m3u8 playlist"})
		}
		downloadable := true
		// Follow the playlist chain: a master playlist (#EXT-X-STREAM-INF)
		// only references child playlists, so we must descend into the child
		// and resolve the first real media segment there. Probing that segment
		// is what actually proves the source is playable/downloaded — a live
		// master with a dead child or segment tier would otherwise slip through.
		if seg := s.resolveFirstSegment(rawURL, string(body), 0); seg != "" {
			if !s.probeSegment(seg) {
				downloadable = false
			}
		} else {
			return finish(mediaProbeResult{Playable: false, Downloadable: false, Info: "no media segment resolvable from playlist chain"})
		}
		return finish(mediaProbeResult{Playable: true, Downloadable: downloadable, Info: "m3u8 ok"})
	case "iframe":
		// Server side cannot verify an iframe player's playback, so we never
		// filter iframe-type sources (avoiding false negatives).
		return finish(mediaProbeResult{Playable: true, Downloadable: true, Info: "iframe (unverified)"})
	default:
		// mp4 / flv / mpd / unknown direct media: a 200/206 with a body is
		// enough to prove the link is live and downloadable.
		if _, err := io.ReadAll(io.LimitReader(resp.Body, 1)); err != nil {
			return finish(mediaProbeResult{Info: "media read failed"})
		}
		return finish(mediaProbeResult{Playable: true, Downloadable: true, Info: "media reachable"})
	}
}

// probeSegment does a tiny ranged GET against an HLS segment to confirm the
// download path is real. Failure is treated as "download not validated" rather
// than a hard failure, since some CDNs gate segments behind cookies we lack.
func (s *Server) probeSegment(rawURL string) bool {
	start := time.Now()
	if !isURLSafeForFetch(rawURL) {
		logInfo("avail: segment blocked by policy url=%s dur=%s", rawURL, time.Since(start))
		return false
	}
	client := safeHTTPClient(probeMediaTimeout)
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		logInfo("avail: segment bad url url=%s err=%v dur=%s", rawURL, err, time.Since(start))
		return false
	}
	req.Header.Set("User-Agent", desktopUA)
	req.Header.Set("Range", "bytes=0-0")
	resp, err := client.Do(req)
	if err != nil {
		logInfo("avail: segment fetch failed url=%s err=%v dur=%s", rawURL, err, time.Since(start))
		return false
	}
	defer resp.Body.Close()
	ok := resp.StatusCode == http.StatusOK || resp.StatusCode == http.StatusPartialContent
	logInfo("avail: segment url=%s status=%d dur=%s -> %v", rawURL, resp.StatusCode, time.Since(start), ok)
	return ok
}

// resolveFirstSegment walks an HLS playlist chain and returns the absolute URL
// of the first real media segment (a .ts/.m4s/.aac/.mp4 file) that can be
// resolved, descending through master playlists (#EXT-X-STREAM-INF) into their
// child playlists. It returns "" when no media segment can be resolved — either
// because the chain has no media tier, or because a referenced child playlist
// could not be fetched (dead child tier). The depth guard bounds how far we
// follow nested master->master links.
func (s *Server) resolveFirstSegment(playlistURL, text string, depth int) string {
	if depth > 3 {
		return ""
	}
	if strings.Contains(text, "#EXT-X-STREAM-INF") {
		// Master playlist: try each variant's child playlist in turn.
		lines := strings.Split(text, "\n")
		for i := 0; i < len(lines); i++ {
			if !strings.Contains(lines[i], "#EXT-X-STREAM-INF") {
				continue
			}
			for j := i + 1; j < len(lines); j++ {
				cand := strings.TrimSpace(lines[j])
				if cand == "" || strings.HasPrefix(cand, "#") {
					continue
				}
				child := absURL(playlistURL, cand)
				childText, ok := s.fetchPlaylistText(child)
				if !ok {
					break // this variant's child is unreachable; try the next variant
				}
				if seg := s.resolveFirstSegment(child, childText, depth+1); seg != "" {
					return seg
				}
				break // child resolved but had no media segment; try next variant
			}
		}
		return ""
	}
	return firstSegmentIn(playlistURL, text)
}

// firstChildPlaylistURI returns the absolute URL of the first child playlist
// referenced by a master playlist body (the URI following the first
// #EXT-X-STREAM-INF), or ("", false) if the body is not a master or has none.
func firstChildPlaylistURI(masterBody, baseURL string) (string, bool) {
	lines := strings.Split(masterBody, "\n")
	for i := 0; i < len(lines); i++ {
		if !strings.Contains(lines[i], "#EXT-X-STREAM-INF") {
			continue
		}
		for j := i + 1; j < len(lines); j++ {
			cand := strings.TrimSpace(lines[j])
			if cand == "" || strings.HasPrefix(cand, "#") {
				continue
			}
			return absURL(baseURL, cand), true
		}
	}
	return "", false
}

// firstSegmentIn returns the absolute URL of the first media segment line in a
// media (non-master) playlist body, or "" if none is found.
func firstSegmentIn(playlistURL, text string) string {
	for _, line := range strings.Split(text, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if strings.Contains(line, ".ts") || strings.Contains(line, ".m4s") ||
			strings.Contains(line, ".aac") || strings.Contains(line, ".mp4") {
			return absURL(playlistURL, line)
		}
	}
	return ""
}

// absURL resolves a possibly-relative playlist/segment reference against a base
// playlist URL using RFC 3986 resolution (handles absolute, root-relative and
// relative paths).
func absURL(baseURL, ref string) string {
	if strings.HasPrefix(ref, "http://") || strings.HasPrefix(ref, "https://") {
		return ref
	}
	u, err := url.Parse(baseURL)
	if err != nil {
		return ref
	}
	if strings.HasPrefix(ref, "/") {
		return u.Scheme + "://" + u.Host + ref
	}
	dir := path.Dir(u.Path)
	joined := path.Join(dir, ref)
	return u.Scheme + "://" + u.Host + joined
}

// fetchPlaylistText performs an SSRF-safe, time-bounded GET of a playlist URL
// and returns its body if the response looks like a playlist (2xx + non-empty).
func (s *Server) fetchPlaylistText(rawURL string) (string, bool) {
	if !isURLSafeForFetch(rawURL) {
		return "", false
	}
	client := safeHTTPClientWithRedirect(probeMediaTimeout)
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		return "", false
	}
	req.Header.Set("User-Agent", desktopUA)
	req.Header.Set("Referer", getBaseURL(rawURL))
	resp, err := client.Do(req)
	if err != nil {
		return "", false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusPartialContent {
		return "", false
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, availabilityMediaProbeBytes))
	if err != nil {
		return "", false
	}
	return string(body), true
}

// channelsOf normalizes the channels field (it may be []map[string]any in
// memory or []any after JSON round-trips).
func channelsOf(detail map[string]any) []map[string]any {
	out := []map[string]any{}
	switch ch := detail["channels"].(type) {
	case []map[string]any:
		out = append(out, ch...)
	case []any:
		for _, c := range ch {
			if cm, ok := c.(map[string]any); ok {
				out = append(out, cm)
			}
		}
	}
	return out
}

// episodesOf normalizes the episodes field of a channel.
func episodesOf(ch map[string]any) []map[string]any {
	out := []map[string]any{}
	switch eps := ch["episodes"].(type) {
	case []map[string]any:
		out = append(out, eps...)
	case []any:
		for _, e := range eps {
			if em, ok := e.(map[string]any); ok {
				out = append(out, em)
			}
		}
	}
	return out
}

// checkSourceAvailability samples one item's detail and, across the first few
// channels / episodes, resolves a play URL and probes it. A source is
// considered AVAILABLE if it can be played OR downloaded (per the requirement:
// filter out sources that can NEITHER play NOR download). The probe is bounded
// by availabilityCheckTimeout so a slow/dead source is filtered rather than
// blocking the search stream.
func (s *Server) checkSourceAvailability(source *SiteSource, items []map[string]any) (available, playable, downloadable bool, reason string) {
	if len(items) == 0 {
		// Nothing to prove or disprove; don't filter a source with no hits.
		logInfo("avail: source=%q items=0 -> skip (no items)", source.Name)
		return true, true, true, "no items"
	}
	ctx, cancel := context.WithTimeout(context.Background(), availabilityCheckTimeout)
	defer cancel()

	var detailURL string
	for _, it := range items {
		if u := getMapStr(it, "url"); u != "" {
			detailURL = u
			break
		}
	}
	if detailURL == "" {
		logInfo("avail: source=%q no detail url in search results -> UNAVAILABLE", source.Name)
		return false, false, false, "no detail url in search results"
	}

	logInfo("avail: source=%q start sampling detailURL=%s", source.Name, detailURL)
	dStart := time.Now()
	detail, err := s.getDetail(source, detailURL)
	dDur := time.Since(dStart)
	if err != nil {
		logInfo("avail: source=%q detail FAILED dur=%s err=%v -> UNAVAILABLE", source.Name, dDur, err)
		return false, false, false, "detail fetch failed: " + err.Error()
	}
	channels := channelsOf(detail)
	logInfo("avail: source=%q detail dur=%s channels=%d", source.Name, dDur, len(channels))
	if len(channels) == 0 {
		logInfo("avail: source=%q detail returned no channels/episodes -> UNAVAILABLE", source.Name)
		return false, false, false, "detail returned no channels/episodes"
	}

	played := false
	downed := false
	probed := 0
	lastInfo := ""
	for _, ch := range channels {
		if probed >= maxChannelsToCheck {
			break
		}
		chName := getStr(ch, "name")
		eps := episodesOf(ch)
		for _, ep := range eps {
			if probed >= maxChannelsToCheck {
				break
			}
			if probed >= maxEpisodesPerChannelToCheck {
				break
			}
			epURL := getMapStr(ep, "url")
			epTitle := getStr(ep, "title")
			if epURL == "" {
				continue
			}
			if ctx.Err() != nil {
				logInfo("avail: source=%q ctx timeout after %d probes -> %v", source.Name, probed, played || downed)
				reason = "availability check timed out"
				return played || downed, played, downed, reason
			}
			pStart := time.Now()
			pr, perr := s.getPlayUrl(epURL)
			if perr != nil {
				probed++
				lastInfo = "play url resolve failed: " + perr.Error()
				logInfo("avail: source=%q ch=%q ep=%q epURL=%s resolve FAILED dur=%s err=%v",
					source.Name, chName, epTitle, epURL, time.Since(pStart), perr)
				continue
			}
			mediaURL := getMapStr(pr, "url")
			mediaType := getStr(pr, "type")
			probe := s.probeMedia(mediaURL, mediaType)
			probed++
			lastInfo = probe.Info
			logInfo("avail: source=%q ch=%q ep=%q epURL=%s -> media=%s type=%s dur=%s play=%v down=%v info=%q",
				source.Name, chName, epTitle, epURL, mediaURL, mediaType, time.Since(pStart), probe.Playable, probe.Downloadable, probe.Info)
			if probe.Playable {
				played = true
			}
			if probe.Downloadable {
				downed = true
			}
			if played && downed {
				logInfo("avail: source=%q VERDICT available=true (probe %d) play=%v down=%v", source.Name, probed, played, downed)
				return true, true, true, "ok"
			}
			if probed >= maxProbeTotal {
				break
			}
		}
		if played && downed {
			break
		}
		if probed >= maxProbeTotal {
			break
		}
	}

	available = played || downed
	if !available {
		reason = "unplayable & undownloadable: " + lastInfo
		logInfo("avail: source=%q VERDICT available=false play=%v down=%v reason=%q", source.Name, played, downed, reason)
	} else {
		reason = "ok"
		logInfo("avail: source=%q VERDICT available=true (probe %d) play=%v down=%v", source.Name, probed, played, downed)
	}
	return available, played, downed, reason
}

// ---- per-source result cache ----

type availCacheEntry struct {
	available    bool
	playable     bool
	downloadable bool
	reason       string
	expires      time.Time
}

var (
	availCacheMu sync.Mutex
	availCache   = map[string]availCacheEntry{}
)

func init() {
	go func() {
		t := time.NewTicker(30 * time.Minute)
		defer t.Stop()
		for range t.C {
			availCacheMu.Lock()
			now := time.Now()
			for k, e := range availCache {
				if now.After(e.expires) {
					delete(availCache, k)
				}
			}
			availCacheMu.Unlock()
		}
	}()
}

// availCacheKey 是内存缓存键：源名 + 源地址，避免不同源同名误命中。
func availCacheKey(source *SiteSource) string {
	return source.Name + "\x00" + source.BaseURL
}

// loadAvailCache 从磁盘读取持久化的可用性结论（跨重启复用）。
// 返回 (entry, true) 当记录存在且未过期。
func (s *Server) loadAvailCache(key string) (availCacheEntry, bool) {
	parts := strings.SplitN(key, "\x00", 2)
	if len(parts) != 2 {
		return availCacheEntry{}, false
	}
	var (
		available, playable, downloadable int
		reason, expiresAt                 string
	)
	err := s.db.QueryRow(
		`SELECT available, playable, downloadable, reason, expires_at
		 FROM avail_cache WHERE source_name = ? AND base_url = ?`,
		parts[0], parts[1]).Scan(&available, &playable, &downloadable, &reason, &expiresAt)
	if err != nil {
		return availCacheEntry{}, false
	}
	exp, err := time.Parse(time.RFC3339, expiresAt)
	if err != nil || time.Now().After(exp) {
		return availCacheEntry{}, false
	}
	return availCacheEntry{
		available:    available == 1,
		playable:     playable == 1,
		downloadable: downloadable == 1,
		reason:       reason,
		expires:      exp,
	}, true
}

// storeAvailCache 把可用性结论持久化到 SQLite，服务重启后直接复用，
// 避免重启后首次搜索为每个站源重新探测（每个源最多 30s 的串行探测链）。
func (s *Server) storeAvailCache(key string, e availCacheEntry) {
	parts := strings.SplitN(key, "\x00", 2)
	if len(parts) != 2 {
		return
	}
	_, err := s.db.Exec(
		`INSERT INTO avail_cache (source_name, base_url, available, playable, downloadable, reason, expires_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(source_name, base_url) DO UPDATE SET
		   available = excluded.available, playable = excluded.playable,
		   downloadable = excluded.downloadable, reason = excluded.reason,
		   expires_at = excluded.expires_at`,
		parts[0], parts[1], boolToInt(e.available), boolToInt(e.playable),
		boolToInt(e.downloadable), e.reason, e.expires.Format(time.RFC3339))
	if err != nil {
		logWarn("avail: persist cache failed: %v", err)
	}
}

// cachedAvailability returns the (cached) availability verdict for a source,
// probing on a cache miss. Caching by source name means repeated searches
// across different films don't re-validate the same source's link structure,
// which is consistent per source and keeps upstream load and latency low.
func (s *Server) cachedAvailability(source *SiteSource, items []map[string]any) (bool, bool, bool, string) {
	key := availCacheKey(source)
	availCacheMu.Lock()
	if e, ok := availCache[key]; ok && time.Now().Before(e.expires) {
		availCacheMu.Unlock()
		return e.available, e.playable, e.downloadable, e.reason
	}
	availCacheMu.Unlock()

	// 内存未命中：先查磁盘持久化结果（跨重启复用，避免重启后首搜逐个重新探测）
	if e, ok := s.loadAvailCache(key); ok {
		availCacheMu.Lock()
		availCache[key] = e
		availCacheMu.Unlock()
		return e.available, e.playable, e.downloadable, e.reason
	}

	avail, play, down, reason := s.checkSourceAvailability(source, items)
	ttl := availabilitySuccessTTL
	if !avail {
		ttl = availabilityFailureTTL
	}
	entry := availCacheEntry{
		available:    avail,
		playable:     play,
		downloadable: down,
		reason:       reason,
		expires:      time.Now().Add(ttl),
	}
	availCacheMu.Lock()
	availCache[key] = entry
	availCacheMu.Unlock()
	// 写回磁盘，供重启后复用
	s.storeAvailCache(key, entry)
	return avail, play, down, reason
}

// cleanupAvailCacheDB 清理磁盘缓存中已过期的条目（内存缓存由 init 的
// ticker 负责）。由 dbCleanupLoop 周期性调用。
func (s *Server) cleanupAvailCacheDB() {
	cutoff := time.Now().Format(time.RFC3339)
	if _, err := s.db.Exec("DELETE FROM avail_cache WHERE expires_at < ?", cutoff); err != nil {
		logWarn("avail: cleanup cache failed: %v", err)
	}
}
