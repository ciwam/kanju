package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
)

func dataArray(m map[string]any) []map[string]any {
	v, ok := m["data"]
	if !ok {
		return nil
	}
	if arr, ok := v.([]map[string]any); ok {
		return arr
	}
	if arr, ok := v.([]any); ok {
		out := []map[string]any{}
		for _, it := range arr {
			if mm, ok := it.(map[string]any); ok {
				out = append(out, mm)
			}
		}
		return out
	}
	return nil
}

func isSuccessWithData(resp map[string]any) bool {
	if resp == nil {
		return false
	}
	ok, _ := resp["isSuccess"].(bool)
	if !ok {
		return false
	}
	ch, ok := resp["channels"]
	if !ok {
		return false
	}
	arr, ok := ch.([]any)
	if !ok {
		return false
	}
	return len(arr) > 0
}

func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request) {
	m, err := readJSONMap(r)
	if err != nil {
		writeJSON(w, 200, fail("请求格式错误"))
		return
	}
	keyword := getStr(m, "keyword")
	sourceName := getStrDefault(m, "sourceName", "")
	sources, err := s.getActiveSiteSources()
	if err != nil {
		writeJSON(w, 200, fail("获取站源失败"))
		return
	}
	logInfo("search: keyword=%q sourceName=%q activeSources=%d", keyword, sourceName, len(sources))
	if len(sources) == 0 {
		writeJSON(w, 200, map[string]any{
			"isSuccess": false,
			"msg":       "没有启用的站源，请在「设置 → 站源管理」中启用站源后再搜索",
			"data":      []any{},
		})
		return
	}
	if sourceName == "" {
		all := []map[string]any{}
		for _, source := range sources {
			res, e := s.search(source, keyword)
			if e != nil {
				logWarn("source search failed: %s: %v", source.Name, e)
				continue
			}
			cnt := len(dataArray(res))
			logInfo("search source=%q results=%d", source.Name, cnt)
			for _, item := range dataArray(res) {
				item["sourceName"] = source.Name
				all = append(all, item)
			}
		}
		logInfo("search done: keyword=%q totalResults=%d", keyword, len(all))
		writeJSON(w, 200, map[string]any{"isSuccess": true, "data": all, "activeSourceCount": len(sources)})
		return
	}
	for _, source := range sources {
		if source.Name == sourceName {
			res, e := s.search(source, keyword)
			if e != nil {
				writeJSON(w, 200, fail("搜索失败: "+e.Error()))
				return
			}
			logInfo("search source=%q results=%d", source.Name, len(dataArray(res)))
			writeJSON(w, 200, res)
			return
		}
	}
	writeJSON(w, 200, fail("站源未找到"))
}

func (s *Server) handleDetail(w http.ResponseWriter, r *http.Request) {
	m, err := readJSONMap(r)
	if err != nil {
		writeJSON(w, 200, fail("请求格式错误"))
		return
	}
	detailURL := getStr(m, "url")
	sourceName := getStrDefault(m, "sourceName", "")
	title := getStr(m, "title")
	logInfo("detail: url=%s sourceName=%q title=%q", detailURL, sourceName, title)
	sources, err := s.getActiveSiteSources()
	if err != nil {
		writeJSON(w, 200, fail("获取站源失败"))
		return
	}
	if sourceName != "" {
		for _, source := range sources {
			if source.Name == sourceName {
				res, e := s.getDetail(source, detailURL)
				if e != nil {
					writeJSON(w, 200, fail("获取详情失败: "+e.Error()))
					return
				}
				if isSuccessWithData(res) {
					if ch, ok := res["channels"].([]any); ok {
						for _, c := range ch {
							if cm, ok := c.(map[string]any); ok {
								cm["_sourceName"] = source.Name
							}
						}
					}
				}
				writeJSON(w, 200, res)
				return
			}
		}
	}

	allChannels := []map[string]any{}
	cover := ""
	intro := ""
	anySuccess := false
	for _, source := range sources {
		res, e := s.getDetail(source, detailURL)
		if e != nil {
			logWarn("source detail failed: %s: %v", source.Name, e)
			continue
		}
		if isSuccessWithData(res) {
			if ch, ok := res["channels"].([]any); ok {
				for _, c := range ch {
					if cm, ok := c.(map[string]any); ok {
						cm["_sourceName"] = source.Name
						allChannels = append(allChannels, cm)
					}
				}
			}
			anySuccess = true
			if cover == "" {
				if cv, ok := res["cover"].(string); ok {
					cover = cv
				}
			}
			if intro == "" {
				if it, ok := res["intro"].(string); ok {
					intro = it
				}
			}
		} else if title != "" && source.SourceType == "json_api" {
			sres, se := s.search(source, title)
			if se == nil {
				if arr := dataArray(sres); len(arr) > 0 {
					firstURL := getMapStr(arr[0], "url")
					dres, de := s.getDetail(source, firstURL)
					if de == nil && dres != nil {
						if ch, ok := dres["channels"].([]any); ok {
							for _, c := range ch {
								if cm, ok := c.(map[string]any); ok {
									cm["_sourceName"] = source.Name
									allChannels = append(allChannels, cm)
								}
							}
						}
						anySuccess = true
						if cover == "" {
							if cv, ok := dres["cover"].(string); ok {
								cover = cv
							}
						}
						if intro == "" {
							if it, ok := dres["intro"].(string); ok {
								intro = it
							}
						}
					}
				}
			}
		}
	}
	merged := map[string]any{"isSuccess": anySuccess, "channels": allChannels}
	if cover != "" {
		merged["cover"] = cover
	}
	if intro != "" {
		merged["intro"] = intro
	}
	logInfo("detail done: channels=%d hasCover=%v hasIntro=%v", len(allChannels), cover != "", intro != "")
	writeJSON(w, 200, merged)
}

func (s *Server) handlePlay(w http.ResponseWriter, r *http.Request) {
	m, err := readJSONMap(r)
	if err != nil {
		writeJSON(w, 200, fail("请求格式错误"))
		return
	}
	res, e := s.getPlayUrl(getStr(m, "url"))
	if e != nil {
		logWarn("play failed: url=%s: %v", getStr(m, "url"), e)
		writeJSON(w, 200, fail("获取播放地址失败"))
		return
	}
	writeJSON(w, 200, res)
}

// ---- sources ----

func (s *Server) handleGetSources(w http.ResponseWriter, r *http.Request) {
	sources, err := s.getAllSiteSources()
	if err != nil {
		writeJSON(w, 200, fail("获取站源失败"))
		return
	}
	writeJSON(w, 200, map[string]any{"isSuccess": true, "data": sources})
}

func (s *Server) handleSaveSource(w http.ResponseWriter, r *http.Request) {
	body, err := readJSONRaw(r)
	if err != nil {
		writeJSON(w, 200, fail("请求格式错误"))
		return
	}
	var m map[string]any
	if err := json.Unmarshal(body, &m); err != nil {
		writeJSON(w, 200, fail("请求格式错误"))
		return
	}
	if err := s.saveSiteSource(m); err != nil {
		writeJSON(w, 200, fail("保存站源失败: "+err.Error()))
		return
	}
	writeJSON(w, 200, map[string]any{"isSuccess": true})
}

func (s *Server) handleDeleteSource(w http.ResponseWriter, r *http.Request) {
	m, err := readJSONMap(r)
	if err != nil {
		writeJSON(w, 200, fail("请求格式错误"))
		return
	}
	if err := s.deleteSiteSource(getStr(m, "baseUrl")); err != nil {
		writeJSON(w, 200, fail("删除站源失败"))
		return
	}
	writeJSON(w, 200, map[string]any{"isSuccess": true})
}

func (s *Server) handleToggleSource(w http.ResponseWriter, r *http.Request) {
	m, err := readJSONMap(r)
	if err != nil {
		writeJSON(w, 200, fail("请求格式错误"))
		return
	}
	if err := s.toggleSiteSource(getStr(m, "baseUrl")); err != nil {
		writeJSON(w, 200, fail("切换站源状态失败"))
		return
	}
	writeJSON(w, 200, map[string]any{"isSuccess": true})
}

func (s *Server) handleBatchSaveSources(w http.ResponseWriter, r *http.Request) {
	body, err := readJSONRaw(r)
	if err != nil {
		writeJSON(w, 200, fail("请求格式错误"))
		return
	}
	var arr []map[string]any
	if err := json.Unmarshal(body, &arr); err != nil {
		writeJSON(w, 200, fail("批量导入失败"))
		return
	}
	for _, item := range arr {
		if err := s.saveSiteSource(item); err != nil {
			logWarn("batch save source failed: %v", err)
		}
	}
	writeJSON(w, 200, map[string]any{"isSuccess": true})
}

// ---- history ----

func (s *Server) handleGetHistory(w http.ResponseWriter, r *http.Request) {
	u := s.currentUser(r)
	if u == nil {
		writeJSON(w, 200, map[string]any{"isSuccess": true, "data": []any{}})
		return
	}
	hist, err := s.getHistory(&u.ID)
	if err != nil {
		writeJSON(w, 200, fail("获取历史失败"))
		return
	}
	writeJSON(w, 200, map[string]any{"isSuccess": true, "data": hist})
}

func (s *Server) handleSaveHistory(w http.ResponseWriter, r *http.Request) {
	m, err := readJSONMap(r)
	if err != nil {
		writeJSON(w, 200, fail("请求格式错误"))
		return
	}
	u := s.currentUser(r)
	var uid *int64
	if u != nil {
		uid = &u.ID
	}
	if err := s.saveHistory(uid,
		getStr(m, "title"), getStr(m, "cover"), getStr(m, "sourceName"),
		getStr(m, "sourceUrl"), getStr(m, "episodeTitle"), getStr(m, "playUrl"),
		getInt(m, "position"), getInt(m, "duration")); err != nil {
		writeJSON(w, 200, fail("保存历史记录失败"))
		return
	}
	writeJSON(w, 200, map[string]any{"isSuccess": true})
}

// ---- favorites ----

func (s *Server) handleGetFavorites(w http.ResponseWriter, r *http.Request) {
	u := s.currentUser(r)
	if u == nil {
		writeJSON(w, 200, map[string]any{"isSuccess": true, "data": []any{}})
		return
	}
	favs, err := s.getFavorites(&u.ID)
	if err != nil {
		writeJSON(w, 200, fail("获取收藏失败"))
		return
	}
	writeJSON(w, 200, map[string]any{"isSuccess": true, "data": favs})
}

func (s *Server) handleSaveFavorite(w http.ResponseWriter, r *http.Request) {
	m, err := readJSONMap(r)
	if err != nil {
		writeJSON(w, 200, fail("请求格式错误"))
		return
	}
	u := s.currentUser(r)
	if u == nil {
		writeJSON(w, 200, fail("请先登录"))
		return
	}
	if err := s.saveFavorite(&u.ID, getStr(m, "title"), getStr(m, "cover"),
		getStr(m, "sourceName"), getStr(m, "detailUrl")); err != nil {
		writeJSON(w, 200, fail("收藏失败"))
		return
	}
	writeJSON(w, 200, map[string]any{"isSuccess": true})
}

func (s *Server) handleRemoveFavorite(w http.ResponseWriter, r *http.Request) {
	m, err := readJSONMap(r)
	if err != nil {
		writeJSON(w, 200, fail("请求格式错误"))
		return
	}
	u := s.currentUser(r)
	var uid *int64
	if u != nil {
		uid = &u.ID
	}
	if err := s.removeFavorite(uid, getStr(m, "detailUrl")); err != nil {
		writeJSON(w, 200, fail("取消收藏失败"))
		return
	}
	writeJSON(w, 200, map[string]any{"isSuccess": true})
}

// ---- live ----

func (s *Server) handleGetLiveChannels(w http.ResponseWriter, r *http.Request) {
	group := r.URL.Query().Get("group")
	ch, err := s.getLiveChannels(group)
	if err != nil {
		writeJSON(w, 200, fail("获取直播失败"))
		return
	}
	writeJSON(w, 200, map[string]any{"isSuccess": true, "data": ch})
}

func parseInt64(s string) (int64, error) {
	var v int64
	_, err := fmt.Sscanf(strings.TrimSpace(s), "%d", &v)
	return v, err
}
