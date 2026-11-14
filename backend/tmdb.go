package backend

// tmdb.go — TMDB（The Movie Database）第二数据源。
//
// 定位：豆瓣被域名级风控（j/search_subjects 与 rexxar 同时不可用）时的
// 最终兜底。数据与豆瓣评分体系不同（TMDB 10 分制），响应带 source=tmdb
// 标记，客户端弹窗提示用户。
//
// key 配置：环境变量 TMDB_API_KEY > 启动参数 -tmdb-key。未配置则本通道
// 禁用（fallback 链跳过）。
// 域名：api.tmdb.org（国内直连可用；api.themoviedb.org 常被墙）。

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

var (
	tmdbAPIKey     string // 启动时注入（环境变量/参数），空则 TMDB 通道禁用
	tmdbAPIKeyOnce sync.Once
)

// SetTMDBKey 由 cmd/kanju 的启动参数或环境变量调用。
func SetTMDBKey(key string) {
	tmdbAPIKey = strings.TrimSpace(key)
}

// tmdbEnabled 报告 TMDB 通道是否可用。
func tmdbEnabled() bool { return tmdbAPIKey != "" }

// tmdbCollection 映射豆瓣 tag → TMDB discover 参数。
// TMDB 用 discover 接口按条件检索，比 j/search_subjects 的 tag 更灵活。
func tmdbDiscover(dType, tag string) (path string, query url.Values) {
	isTV := dType == "tv"
	path = "/3/discover/tv"
	if !isTV {
		path = "/3/discover/movie"
	}
	q := url.Values{}
	q.Set("language", "zh-CN")
	q.Set("sort_by", "popularity.desc")
	q.Set("include_adult", "false")

	switch tag {
	case "国产剧", "华语":
		q.Set("with_origin_country", "CN")
	case "美剧", "欧美":
		q.Set("with_origin_country", "US")
	case "日剧", "日本":
		q.Set("with_origin_country", "JP")
	case "韩剧", "韩国":
		q.Set("with_origin_country", "KR")
	case "动画", "日本动画", "动漫":
		// 动画：TV 用 genre 16（Animation），电影同样。
		q.Set("with_genres", "16")
		if !isTV {
			q.Set("with_origin_country", "JP")
		}
	case "纪录片":
		q.Set("with_genres", "99")
	case "综艺":
		q.Set("with_genres", "10767") // Talk + Reality 组合近似
	case "最新":
		// 最新：按日期倒排。
		q.Set("sort_by", "primary_release_date.desc")
		if isTV {
			q.Set("sort_by", "first_air_date.desc")
		}
	case "豆瓣高分", "经典", "冷门佳片":
		// 高分：按评分倒排 + 最低票数（TMDB 无豆瓣评分体系）。
		q.Set("sort_by", "vote_average.desc")
		q.Set("vote_count.gte", "100")
	}
	return path, q
}

// tmdbList 从 TMDB 拉取榜单，字段与豆瓣卡片对齐
// （title/cover/url/rate/episodesInfo）。ok=false 表示未配置 key 或请求失败。
func tmdbList(dType, tag, limit, start string) ([]map[string]any, bool) {
	if !tmdbEnabled() {
		return nil, false
	}
	// 热门 tag 走 trending 接口（全局趋势）。
	trendPath := ""
	if tag == "tvtrend" {
		trendPath = "/3/trending/tv/week"
	} else if tag == "movietrend" {
		trendPath = "/3/trending/movie/week"
	}
	if trendPath != "" {
		return tmdbTrending(trendPath, dType, limit, start)
	}
	path, q := tmdbDiscover(dType, tag)
	page := 1
	if s, err := strconv.Atoi(start); err == nil && s > 0 {
		// start 是条数偏移；TMDB 按页（每页 20）。
		page = s/20 + 1
	}
	q.Set("page", strconv.Itoa(page))
	n, _ := strconv.Atoi(limit)
	if n <= 0 || n > 20 {
		n = 20
	}

	u := "https://api.tmdb.org" + path + "?api_key=" + tmdbAPIKey + "&" + q.Encode()
	req, _ := http.NewRequest(http.MethodGet, u, nil)
	req.Header.Set("Accept", "application/json")
	resp, err := safeHTTPClient(8 * time.Second).Do(req)
	if err != nil {
		logPrint("tmdb list: %v", err)
		return nil, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		logPrint("tmdb list: status %d", resp.StatusCode)
		return nil, false
	}
	b, _ := io.ReadAll(io.LimitReader(resp.Body, maxFetchBodyBytes))
	var obj struct {
		Results []struct {
			ID           int     `json:"id"`
			Title        string  `json:"title"`
			Name         string  `json:"name"`
			PosterPath   string  `json:"poster_path"`
			VoteAverage  float64 `json:"vote_average"`
			FirstAirDate string  `json:"first_air_date"`
			ReleaseDate  string  `json:"release_date"`
		} `json:"results"`
	}
	if err := json.Unmarshal(b, &obj); err != nil {
		logPrint("tmdb list: 解析失败 %v", err)
		return nil, false
	}
	mediaType := "tv"
	if dType != "tv" {
		mediaType = "movie"
	}
	list := []map[string]any{}
	for _, v := range obj.Results {
		title := v.Title
		if title == "" {
			title = v.Name
		}
		if title == "" || v.PosterPath == "" {
			continue
		}
		year := v.FirstAirDate
		if year == "" {
			year = v.ReleaseDate
		}
		_ = year
		list = append(list, map[string]any{
			"title": title,
			"cover": "https://image.tmdb.org/t/p/w300" + v.PosterPath,
			"url":   fmt.Sprintf("https://www.themoviedb.org/%s/%d", mediaType, v.ID),
			"rate":  strconv.FormatFloat(v.VoteAverage, 'f', 1, 64),
		})
		if len(list) >= n {
			break
		}
	}
	logPrint("tmdb list: tag=%q %d items", tag, len(list))
	return list, len(list) > 0
}

// tmdbTrending 拉取 TMDB 周趋势榜单（tvtrend/movietrend tag）。
func tmdbTrending(path, dType, limit, start string) ([]map[string]any, bool) {
	s, _ := strconv.Atoi(start)
	page := s/20 + 1
	if page < 1 {
		page = 1
	}
	u := "https://api.tmdb.org" + path + "?api_key=" + tmdbAPIKey + "&language=zh-CN&page=" + strconv.Itoa(page)
	req, _ := http.NewRequest(http.MethodGet, u, nil)
	req.Header.Set("Accept", "application/json")
	resp, err := safeHTTPClient(8 * time.Second).Do(req)
	if err != nil {
		logPrint("tmdb trending: %v", err)
		return nil, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		logPrint("tmdb trending: status %d", resp.StatusCode)
		return nil, false
	}
	b, _ := io.ReadAll(io.LimitReader(resp.Body, maxFetchBodyBytes))
	var obj struct {
		Results []struct {
			ID           int    `json:"id"`
			Title        string `json:"title"`
			Name         string `json:"name"`
			PosterPath   string `json:"poster_path"`
			VoteAverage  float64 `json:"vote_average"`
		} `json:"results"`
	}
	if err := json.Unmarshal(b, &obj); err != nil {
		return nil, false
	}
	mediaType := "tv"
	if dType != "tv" {
		mediaType = "movie"
	}
	list := []map[string]any{}
	for _, v := range obj.Results {
		title := v.Title
		if title == "" {
			title = v.Name
		}
		if title == "" || v.PosterPath == "" {
			continue
		}
		rate := ""
		if v.VoteAverage > 0 {
			rate = strconv.FormatFloat(v.VoteAverage, 'f', 1, 64)
		}
		list = append(list, map[string]any{
			"title": title,
			"cover": "https://image.tmdb.org/t/p/w300" + v.PosterPath,
			"url":   fmt.Sprintf("https://www.themoviedb.org/%s/%d", mediaType, v.ID),
			"rate":  rate,
		})
		if len(list) >= 20 {
			break
		}
	}
	logPrint("tmdb trending: %s %d items", path, len(list))
	return list, len(list) > 0
}
