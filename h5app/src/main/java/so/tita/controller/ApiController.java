package so.tita.controller;

import com.google.gson.*;
import org.jsoup.Jsoup;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.bind.annotation.*;
import so.tita.service.DataService;
import so.tita.service.SiteSourceService;
import so.tita.service.UserService;
import so.tita.entity.User;

import jakarta.servlet.http.HttpServletResponse;
import java.net.InetAddress;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.*;

@RestController
@RequestMapping("/api")
@CrossOrigin(origins = {"http://localhost:3000", "http://localhost:5173", "http://127.0.0.1:3000", "http://127.0.0.1:5173"})
public class ApiController {

    private static final Logger log = LoggerFactory.getLogger(ApiController.class);

    private static final Gson gson = new GsonBuilder()
        .registerTypeAdapter(LocalDateTime.class, (JsonSerializer<LocalDateTime>) (src, type, ctx) ->
            src == null ? JsonNull.INSTANCE : new JsonPrimitive(src.toString()))
        .registerTypeAdapter(LocalDateTime.class, (JsonDeserializer<LocalDateTime>) (json, type, ctx) ->
            json == null || json.isJsonNull() ? null : LocalDateTime.parse(json.getAsString()))
        .create();

    private final SiteSourceService siteSourceService;
    private final DataService dataService;
    private final UserService userService;

    public ApiController(SiteSourceService siteSourceService, DataService dataService, UserService userService) {
        this.siteSourceService = siteSourceService;
        this.dataService = dataService;
        this.userService = userService;
    }

    private Long getUserId(jakarta.servlet.http.HttpServletRequest request) {
        String token = request.getHeader("Authorization");
        if (token != null && token.startsWith("Bearer ")) {
            token = token.substring(7);
        }
        User user = userService.validateToken(token);
        return user != null ? user.getId() : null;
    }

    @PostMapping("/auth/register")
    public Map<String, Object> register(@RequestBody Map<String, String> body,
                                        jakarta.servlet.http.HttpServletRequest request) {
        String ip = request.getRemoteAddr();
        if (isRateLimited("register:" + ip, 5, 300)) {
            return Map.of("isSuccess", false, "errorMsg", "注册尝试过于频繁，请5分钟后再试");
        }
        try {
            String username = body.get("username");
            String password = body.get("password");
            User user = userService.register(username, password);
            return Map.of("isSuccess", true, "data", Map.of(
                "id", user.getId(), "username", user.getUsername(),
                "role", user.getRole(), "token", user.getToken()));
        } catch (Exception e) {
            return Map.of("isSuccess", false, "errorMsg", e.getMessage());
        }
    }

    @PostMapping("/auth/login")
    public Map<String, Object> login(@RequestBody Map<String, String> body,
                                     jakarta.servlet.http.HttpServletRequest request) {
        String ip = request.getRemoteAddr();
        if (isRateLimited("login:" + ip, 10, 300)) {
            return Map.of("isSuccess", false, "errorMsg", "登录尝试过于频繁，请5分钟后再试");
        }
        try {
            String username = body.get("username");
            String password = body.get("password");
            User user = userService.login(username, password);
            return Map.of("isSuccess", true, "data", Map.of(
                "id", user.getId(), "username", user.getUsername(),
                "role", user.getRole(), "token", user.getToken()));
        } catch (Exception e) {
            return Map.of("isSuccess", false, "errorMsg", e.getMessage());
        }
    }

    @PostMapping("/auth/logout")
    public Map<String, Object> logout(jakarta.servlet.http.HttpServletRequest request) {
        String token = request.getHeader("Authorization");
        if (token != null && token.startsWith("Bearer ")) token = token.substring(7);
        userService.logout(token);
        return Map.of("isSuccess", true);
    }

    @GetMapping("/auth/me")
    public Map<String, Object> me(jakarta.servlet.http.HttpServletRequest request) {
        Long userId = getUserId(request);
        if (userId == null) return Map.of("isSuccess", false, "errorMsg", "未登录");
        User user = userService.getUserById(userId);
        if (user == null) return Map.of("isSuccess", false, "errorMsg", "用户不存在");
        return Map.of("isSuccess", true, "data", Map.of(
            "id", user.getId(), "username", user.getUsername(), "role", user.getRole()));
    }

    @GetMapping("/admin/users")
    public Map<String, Object> adminGetAllUsers(jakarta.servlet.http.HttpServletRequest request) {
        Long userId = getUserId(request);
        if (userId == null) return Map.of("isSuccess", false, "errorMsg", "未登录");
        User user = userService.getUserById(userId);
        if (user == null || !"admin".equals(user.getRole())) {
            return Map.of("isSuccess", false, "errorMsg", "无权限");
        }
        return Map.of("isSuccess", true, "data", userService.getAllUsers());
    }

    @GetMapping("/admin/history")
    public Map<String, Object> adminGetAllHistory(
            @RequestParam(required = false) Long userId,
            jakarta.servlet.http.HttpServletRequest request) {
        Long adminId = getUserId(request);
        if (adminId == null) return Map.of("isSuccess", false, "errorMsg", "未登录");
        User admin = userService.getUserById(adminId);
        if (admin == null || !"admin".equals(admin.getRole())) {
            return Map.of("isSuccess", false, "errorMsg", "无权限");
        }
        var history = userId != null ? dataService.getHistory(userId) : dataService.getAllHistory();
        return Map.of("isSuccess", true, "data", history);
    }

    @GetMapping("/admin/favorites")
    public Map<String, Object> adminGetAllFavorites(
            @RequestParam(required = false) Long userId,
            jakarta.servlet.http.HttpServletRequest request) {
        Long adminId = getUserId(request);
        if (adminId == null) return Map.of("isSuccess", false, "errorMsg", "未登录");
        User admin = userService.getUserById(adminId);
        if (admin == null || !"admin".equals(admin.getRole())) {
            return Map.of("isSuccess", false, "errorMsg", "无权限");
        }
        var favs = userId != null ? dataService.getFavorites(userId) : dataService.getAllFavorites();
        return Map.of("isSuccess", true, "data", favs);
    }

    @PostMapping("/search")
    public Map<String, Object> search(@RequestBody Map<String, String> body) {
        try {
            String keyword = body.get("keyword");
            String sourceName = body.getOrDefault("sourceName", "");

            var sources = dataService.getActiveSiteSources();
            if (sourceName.isEmpty()) {
                var allResults = new ArrayList<Map<String, Object>>();
                for (var source : sources) {
                    try {
                        String json = gson.toJson(source);
                        String result = siteSourceService.search(json, keyword);
                        var r = JsonParser.parseString(result).getAsJsonObject();
                        if (r.has("data")) {
                            for (var item : r.getAsJsonArray("data")) {
                                var obj = item.getAsJsonObject();
                                Map<String, Object> map = new HashMap<>();
                                for (var key : obj.keySet()) {
                                    var val = obj.get(key);
                                    if (val.isJsonPrimitive()) {
                                        var prim = val.getAsJsonPrimitive();
                                        if (prim.isString()) map.put(key, prim.getAsString());
                                        else if (prim.isNumber()) map.put(key, prim.getAsNumber());
                                        else if (prim.isBoolean()) map.put(key, prim.getAsBoolean());
                                    }
                                }
                                map.put("sourceName", source.getName());
                                allResults.add(map);
                            }
                        }
                    } catch (Exception e) {
                        log.warn("Source search failed: {}", source.getName(), e);
                    }
                }
                return Map.of("isSuccess", true, "data", allResults);
            }

            // Search specific source
            for (var source : sources) {
                if (sourceName.equals(source.getName())) {
                    String json = gson.toJson(source);
                    String result = siteSourceService.search(json, keyword);
                    return gson.fromJson(result, Map.class);
                }
            }
            return Map.of("isSuccess", false, "errorMsg", "站源未找到");
        } catch (Exception e) {
            log.error("Search failed", e);
            return Map.of("isSuccess", false, "errorMsg", "搜索失败，请稍后重试");
        }
    }

    @PostMapping("/detail")
    public Map<String, Object> detail(@RequestBody Map<String, String> body) {
        try {
            String url = body.get("url");
            String sourceName = body.getOrDefault("sourceName", "");
            String title = body.getOrDefault("title", "");

            var sources = dataService.getActiveSiteSources();

            // If sourceName is specified, try that source first; fall back to all if no channels
            if (!sourceName.isEmpty()) {
                for (var source : sources) {
                    if (sourceName.equals(source.getName())) {
                        String json = gson.toJson(source);
                        String result = siteSourceService.getDetail(json, url);
                        var resp = gson.fromJson(result, Map.class);
                        if (isSuccessWithData(resp)) {
                            if (resp.containsKey("channels")) {
                                @SuppressWarnings("unchecked")
                                List<Map<String, Object>> channels = (List<Map<String, Object>>) resp.get("channels");
                                for (var ch : channels) {
                                    ch.put("_sourceName", source.getName());
                                }
                                resp.put("channels", channels);
                            }
                            return resp;
                        }
                        break;
                    }
                }
            }

            // Aggregate channels from ALL sources
            List<Map<String, Object>> allChannels = new ArrayList<>();
            String cover = "";
            String intro = "";
            boolean anySuccess = false;

            for (var source : sources) {
                try {
                    String sourceJson = gson.toJson(source);
                    String detailResult = siteSourceService.getDetail(sourceJson, url);
                    var detailResp = gson.fromJson(detailResult, Map.class);

                    if (isSuccessWithData(detailResp)) {
                        if (detailResp.containsKey("channels")) {
                            @SuppressWarnings("unchecked")
                            List<Map<String, Object>> channels = (List<Map<String, Object>>) detailResp.get("channels");
                            for (var ch : channels) {
                                ch.put("_sourceName", source.getName());
                            }
                            allChannels.addAll(channels);
                            anySuccess = true;
                        }
                        if (cover.isEmpty() && detailResp.containsKey("cover")) {
                            cover = String.valueOf(detailResp.get("cover"));
                        }
                        if (intro.isEmpty() && detailResp.containsKey("intro")) {
                            intro = String.valueOf(detailResp.get("intro"));
                        }
                    } else if (!title.isEmpty() && "json_api".equals(source.getSourceType())) {
                        String searchResult = siteSourceService.search(sourceJson, title);
                        var searchResp = JsonParser.parseString(searchResult).getAsJsonObject();
                        if (searchResp.has("data") && !searchResp.getAsJsonArray("data").isEmpty()) {
                            String firstUrl = searchResp.getAsJsonArray("data").get(0).getAsJsonObject().get("url").getAsString();
                            String srcDetail = siteSourceService.getDetail(sourceJson, firstUrl);
                            var srcResp = gson.fromJson(srcDetail, Map.class);
                            if (srcResp.containsKey("channels")) {
                                @SuppressWarnings("unchecked")
                                List<Map<String, Object>> channels = (List<Map<String, Object>>) srcResp.get("channels");
                                for (var ch : channels) {
                                    ch.put("_sourceName", source.getName());
                                }
                                allChannels.addAll(channels);
                                anySuccess = true;
                            }
                            if (cover.isEmpty() && srcResp.containsKey("cover")) {
                                cover = String.valueOf(srcResp.get("cover"));
                            }
                            if (intro.isEmpty() && srcResp.containsKey("intro")) {
                                intro = String.valueOf(srcResp.get("intro"));
                            }
                        }
                    }
                } catch (Exception e) {
                    log.warn("Source detail query failed: {}", source.getName(), e);
                }
            }

            Map<String, Object> merged = new LinkedHashMap<>();
            merged.put("isSuccess", anySuccess);
            if (!cover.isEmpty()) merged.put("cover", cover);
            if (!intro.isEmpty()) merged.put("intro", intro);
            merged.put("channels", allChannels);
            return merged;
        } catch (Exception e) {
            log.error("Detail query failed", e);
            return Map.of("isSuccess", false, "errorMsg", "获取详情失败，请稍后重试");
        }
    }

    @PostMapping("/play")
    public Map<String, Object> play(@RequestBody Map<String, String> body) {
        try {
            String url = body.get("url");
            String result = siteSourceService.getPlayUrl(url);
            return gson.fromJson(result, Map.class);
        } catch (Exception e) {
            log.error("Get play URL failed", e);
            return Map.of("isSuccess", false, "errorMsg", "获取播放地址失败");
        }
    }

    @GetMapping("/sources")
    public Map<String, Object> getSources() {
        var sources = dataService.getAllSiteSources();
        return Map.of("isSuccess", true, "data", sources);
    }

    @PostMapping("/sources")
    public Map<String, Object> saveSource(@RequestBody String body) {
        try {
            dataService.saveSiteSource(body);
            return Map.of("isSuccess", true);
        } catch (Exception e) {
            log.error("Save source failed", e);
            return Map.of("isSuccess", false, "errorMsg", "保存站源失败");
        }
    }

    @PostMapping("/sources/delete")
    public Map<String, Object> deleteSource(@RequestBody Map<String, String> body) {
        try {
            dataService.deleteSiteSource(body.get("baseUrl"));
            return Map.of("isSuccess", true);
        } catch (Exception e) {
            log.error("Delete source failed", e);
            return Map.of("isSuccess", false, "errorMsg", "删除站源失败");
        }
    }

    @PostMapping("/sources/toggle")
    public Map<String, Object> toggleSource(@RequestBody Map<String, String> body) {
        try {
            dataService.toggleSiteSource(body.get("baseUrl"));
            return Map.of("isSuccess", true);
        } catch (Exception e) {
            log.error("Toggle source failed", e);
            return Map.of("isSuccess", false, "errorMsg", "切换站源状态失败");
        }
    }

    @PostMapping("/sources/batch")
    public Map<String, Object> batchSaveSources(@RequestBody String body) {
        try {
            var arr = JsonParser.parseString(body).getAsJsonArray();
            for (var item : arr) {
                dataService.saveSiteSource(item.toString());
            }
            return Map.of("isSuccess", true);
        } catch (Exception e) {
            log.error("Batch save sources failed", e);
            return Map.of("isSuccess", false, "errorMsg", "批量导入失败");
        }
    }

    @PostMapping("/sources/check-update")
    public Map<String, Object> checkSourceUpdate(@RequestBody(required = false) Map<String, String> body) {
        try {
            if (body != null && body.containsKey("baseUrl")) {
                return dataService.checkSourceUpdate(body.get("baseUrl"));
            }
            return dataService.checkAllSourceUpdates();
        } catch (Exception e) {
            log.error("Check source update failed", e);
            return Map.of("isSuccess", false, "errorMsg", "检查更新失败");
        }
    }

    @PostMapping("/sources/apply-update")
    public Map<String, Object> applySourceUpdate(@RequestBody Map<String, String> body) {
        try {
            String baseUrl = body.get("baseUrl");
            String remoteConfig = body.get("remoteConfig");
            if (baseUrl == null || remoteConfig == null) {
                return Map.of("isSuccess", false, "errorMsg", "参数不完整");
            }
            return dataService.applySourceUpdate(baseUrl, remoteConfig);
        } catch (Exception e) {
            log.error("Apply source update failed", e);
            return Map.of("isSuccess", false, "errorMsg", "应用更新失败");
        }
    }

    @PostMapping("/sources/switch-backup")
    public Map<String, Object> switchToBackup(@RequestBody Map<String, String> body) {
        try {
            String baseUrl = body.get("baseUrl");
            if (baseUrl == null) {
                return Map.of("isSuccess", false, "errorMsg", "参数不完整");
            }
            return dataService.switchToBackup(baseUrl);
        } catch (Exception e) {
            log.error("Switch to backup failed", e);
            return Map.of("isSuccess", false, "errorMsg", "切换备用地址失败");
        }
    }

    @GetMapping("/history")
    public Map<String, Object> getHistory(jakarta.servlet.http.HttpServletRequest request) {
        Long userId = getUserId(request);
        if (userId == null) return Map.of("isSuccess", true, "data", List.of());
        var history = dataService.getHistory(userId);
        return Map.of("isSuccess", true, "data", history);
    }

    @PostMapping("/history")
    public Map<String, Object> saveHistory(@RequestBody Map<String, Object> body,
                                           jakarta.servlet.http.HttpServletRequest request) {
        try {
            Long userId = getUserId(request);
            dataService.saveHistory(userId,
                (String) body.getOrDefault("title", ""),
                (String) body.getOrDefault("cover", ""),
                (String) body.getOrDefault("sourceName", ""),
                (String) body.getOrDefault("sourceUrl", ""),
                (String) body.getOrDefault("episodeTitle", ""),
                (String) body.getOrDefault("playUrl", ""),
                body.containsKey("position") ? toInt(body.get("position")) : 0,
                body.containsKey("duration") ? toInt(body.get("duration")) : 0
            );
            return Map.of("isSuccess", true);
        } catch (Exception e) {
            log.error("Save history failed", e);
            return Map.of("isSuccess", false, "errorMsg", "保存历史记录失败");
        }
    }

    @GetMapping("/favorites")
    public Map<String, Object> getFavorites(jakarta.servlet.http.HttpServletRequest request) {
        Long userId = getUserId(request);
        if (userId == null) return Map.of("isSuccess", true, "data", List.of());
        var favs = dataService.getFavorites(userId);
        return Map.of("isSuccess", true, "data", favs);
    }

    @PostMapping("/favorites")
    public Map<String, Object> saveFavorite(@RequestBody Map<String, String> body,
                                            jakarta.servlet.http.HttpServletRequest request) {
        try {
            Long userId = getUserId(request);
            if (userId == null) return Map.of("isSuccess", false, "errorMsg", "请先登录");
            dataService.saveFavorite(userId,
                body.getOrDefault("title", ""),
                body.getOrDefault("cover", ""),
                body.getOrDefault("sourceName", ""),
                body.get("detailUrl")
            );
            return Map.of("isSuccess", true);
        } catch (Exception e) {
            log.error("Save favorite failed", e);
            return Map.of("isSuccess", false, "errorMsg", "收藏失败");
        }
    }

    @PostMapping("/favorites/delete")
    public Map<String, Object> removeFavorite(@RequestBody Map<String, String> body,
                                              jakarta.servlet.http.HttpServletRequest request) {
        try {
            Long userId = getUserId(request);
            dataService.removeFavorite(userId, body.get("detailUrl"));
            return Map.of("isSuccess", true);
        } catch (Exception e) {
            log.error("Remove favorite failed", e);
            return Map.of("isSuccess", false, "errorMsg", "取消收藏失败");
        }
    }

    @GetMapping("/live")
    public Map<String, Object> getLiveChannels(@RequestParam(required = false) String group) {
        var channels = dataService.getLiveChannels(group);
        return Map.of("isSuccess", true, "data", channels);
    }

    // Simple in-memory rate limiter: max attempts per window per IP
    private static final ConcurrentHashMap<String, int[]> rateLimiter = new ConcurrentHashMap<>();
    private static boolean isRateLimited(String key, int maxAttempts, int windowSeconds) {
        long now = System.currentTimeMillis();
        int[] entry = rateLimiter.compute(key, (k, v) -> {
            if (v == null || (now - v[1]) > windowSeconds * 1000L) {
                return new int[]{1, (int)(now / 1000)};
            }
            v[0]++;
            return v;
        });
        return entry != null && entry[0] > maxAttempts;
    }

    private static final Map<String, String[]> CCTV_BACKUP_URLS = Map.ofEntries(
        Map.entry("CCTV1", new String[]{
            "http://69.30.245.50/live/cctv1.m3u8",
            "http://74.91.26.218:82/live/cctv1hd.m3u8"
        }),
        Map.entry("CCTV2", new String[]{
            "http://69.30.245.50/live/cctv2.m3u8",
            "http://74.91.26.218:82/live/cctv2hd.m3u8"
        }),
        Map.entry("CCTV3", new String[]{
            "http://69.30.245.50/live/cctv3.m3u8",
            "http://74.91.26.218:82/live/cctv3hd.m3u8"
        }),
        Map.entry("CCTV4", new String[]{
            "http://69.30.245.50/live/cctv4.m3u8",
            "http://74.91.26.218:82/live/cctv4hd.m3u8"
        }),
        Map.entry("CCTV5", new String[]{
            "http://69.30.245.50/live/cctv5.m3u8",
            "http://74.91.26.218:82/live/cctv5hd.m3u8"
        }),
        Map.entry("CCTV5+", new String[]{
            "http://74.91.26.218:82/live/cctv5plus.m3u8"
        }),
        Map.entry("CCTV6", new String[]{
            "http://69.30.245.50/live/cctv6.m3u8",
            "http://74.91.26.218:82/live/cctv6hd.m3u8"
        }),
        Map.entry("CCTV7", new String[]{
            "http://69.30.245.50/live/cctv7.m3u8",
            "http://74.91.26.218:82/live/cctv7hd.m3u8"
        }),
        Map.entry("CCTV8", new String[]{
            "http://69.30.245.50/live/cctv8.m3u8",
            "http://74.91.26.218:82/live/cctv8hd.m3u8"
        }),
        Map.entry("CCTV9", new String[]{
            "http://69.30.245.50/live/cctv9.m3u8",
            "http://74.91.26.218:82/live/cctv9hd.m3u8"
        }),
        Map.entry("CCTV10", new String[]{
            "http://69.30.245.50/live/cctv10.m3u8",
            "http://74.91.26.218:82/live/cctv10hd.m3u8"
        }),
        Map.entry("CCTV11", new String[]{
            "http://74.91.26.218:82/live/cctv11hd.m3u8"
        }),
        Map.entry("CCTV12", new String[]{
            "http://74.91.26.218:82/live/cctv12hd.m3u8"
        }),
        Map.entry("CCTV13", new String[]{
            "http://74.91.26.218:82/live/cctv13hd.m3u8"
        }),
        Map.entry("CCTV14", new String[]{
            "http://74.91.26.218:82/live/cctv14hd.m3u8"
        }),
        Map.entry("CCTV15", new String[]{
            "http://74.91.26.218:82/live/cctv15hd.m3u8"
        }),
        Map.entry("CCTV16", new String[]{
            "http://74.91.26.218:82/live/cctv16hd.m3u8"
        }),
        Map.entry("CCTV17", new String[]{
            "http://74.91.26.218:82/live/cctv17hd.m3u8"
        })
    );

    @PostMapping("/live/check")
    public Map<String, Object> checkLiveChannels() {
        var channels = dataService.getLiveChannels("央视");
        List<String> updated = new ArrayList<>();
        for (var ch : channels) {
            String name = ch.getName();
            String currentUrl = ch.getUrl();
            boolean ok = isUrlReachable(currentUrl);
            if (ok) continue;
            String[] backups = CCTV_BACKUP_URLS.get(name);
            if (backups == null) continue;
            for (String backup : backups) {
                if (backup.equals(currentUrl)) continue;
                if (isUrlReachable(backup)) {
                    dataService.updateLiveChannelUrl(ch.getId(), backup);
                    updated.add(name);
                    break;
                }
            }
        }
        return Map.of("isSuccess", true, "updated", updated);
    }

    private boolean isUrlReachable(String url) {
        java.net.HttpURLConnection conn = null;
        try {
            conn = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
            conn.setRequestProperty("User-Agent", "Mozilla/5.0");
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(5000);
            conn.setInstanceFollowRedirects(true);
            conn.connect();
            return conn.getResponseCode() == 200;
        } catch (Exception e) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @GetMapping("/douban")
    public Map<String, Object> douban(@RequestParam String type, @RequestParam String tag,
                                      @RequestParam(defaultValue = "20") int limit,
                                      @RequestParam(defaultValue = "0") int start,
                                      @RequestParam(defaultValue = "") String sort) {
        java.net.HttpURLConnection conn = null;
        try {
            String url = "https://movie.douban.com/j/search_subjects?type=" + type
                + "&tag=" + java.net.URLEncoder.encode(tag, "UTF-8")
                + "&page_limit=" + limit + "&page_start=" + start;
            if (sort != null && !sort.isEmpty()) {
                url += "&sort=" + java.net.URLEncoder.encode(sort, "UTF-8");
            }
            conn = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36");
            conn.setRequestProperty("Referer", "https://movie.douban.com/");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            conn.setInstanceFollowRedirects(false);
            int status = conn.getResponseCode();
            if (status != 200) {
                return Map.of("isSuccess", false, "errorMsg", "豆瓣接口返回异常，状态码: " + status);
            }
            String json = new String(conn.getInputStream().readAllBytes(), "UTF-8");
            var obj = JsonParser.parseString(json).getAsJsonObject();
            var arr = obj.getAsJsonArray("subjects");
            List<Map<String, Object>> list = new ArrayList<>();
            for (var item : arr) {
                var v = item.getAsJsonObject();
                Map<String, Object> m = new HashMap<>();
                m.put("title", getStr(v, "title"));
                m.put("cover", getStr(v, "cover"));
                m.put("url", getStr(v, "url"));
                m.put("rate", getStr(v, "rate"));
                m.put("episodesInfo", getStr(v, "episodes_info"));
                list.add(m);
            }
            return Map.of("isSuccess", true, "data", list);
        } catch (Exception e) {
            log.error("Douban query failed", e);
            return Map.of("isSuccess", false, "errorMsg", "查询豆瓣失败，请稍后重试");
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private int toInt(Object value) {
        if (value instanceof Number n) return n.intValue();
        if (value instanceof String s) return Integer.parseInt(s);
        return 0;
    }

    private String getStr(JsonObject obj, String key) {
        return obj.has(key) && !obj.get(key).isJsonNull() ? obj.get(key).getAsString() : "";
    }

    private boolean isSuccessWithData(Map<String, Object> resp) {
        return resp != null && Boolean.TRUE.equals(resp.get("isSuccess"))
            && resp.containsKey("channels") && resp.get("channels") instanceof List
            && !((List<?>) resp.get("channels")).isEmpty();
    }

    @GetMapping("/douban/subject")
    public Map<String, Object> doubanSubject(@RequestParam String id,
                                              @RequestParam(required = false) String cover) {
        java.net.HttpURLConnection conn = null;
        try {
            // Use Douban's subject_abstract JSON API (no anti-scraping)
            String apiUrl = "https://movie.douban.com/j/subject_abstract?subject_id=" + id;
            conn = (java.net.HttpURLConnection) new java.net.URL(apiUrl).openConnection();
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36");
            conn.setRequestProperty("Referer", "https://movie.douban.com/");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            String json = new String(conn.getInputStream().readAllBytes(), "UTF-8");
            var obj = JsonParser.parseString(json).getAsJsonObject();

            if (obj.get("r").getAsInt() != 0) {
                return Map.of("isSuccess", false, "errorMsg", "获取详情失败");
            }

            var subject = obj.getAsJsonObject("subject");

            Map<String, Object> data = new LinkedHashMap<>();
            data.put("id", id);
            data.put("url", "https://movie.douban.com/subject/" + id + "/");

            // Title — parse out year suffix like " (2023)"
            String rawTitle = getStr(subject, "title");
            data.put("title", rawTitle.replaceAll("\\s*\\(\\d{4}\\)$", "").trim());
            data.put("year", rawTitle.replaceAll(".*\\((\\d{4})\\)$", "$1"));
            if (data.get("year").equals(rawTitle)) data.put("year", getStr(subject, "release_year"));

            // Cover — from param or fetch from Douban mobile page
            String coverUrl = cover != null ? cover : "";
            if (coverUrl.isEmpty()) {
                try {
                    String subjectType = getStr(subject, "subject_type");
                    String mobileUrl = "movie".equals(subjectType)
                        ? "https://m.douban.com/movie/subject/" + id + "/"
                        : "https://m.douban.com/tv/subject/" + id + "/";
                    var doc = Jsoup.connect(mobileUrl)
                        .userAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148")
                        .referrer("https://m.douban.com/")
                        .timeout(8000)
                        .followRedirects(true)
                        .get();
                    var ogImage = doc.select("meta[property=og:image]");
                    if (!ogImage.isEmpty()) {
                        coverUrl = ogImage.attr("content").trim();
                    }
                } catch (Exception e) {
                    log.debug("Cover fetch failed for subject {}", id, e);
                }
            }
            data.put("cover", coverUrl);

            // Rating
            data.put("rating", getStr(subject, "rate"));
            // star field is 1..5 scale; rating count not available here

            // Directors, actors
            var dirs = subject.getAsJsonArray("directors");
            data.put("directors", dirs != null ? gson.fromJson(dirs, List.class) : List.of());
            var actors = subject.getAsJsonArray("actors");
            data.put("actors", actors != null ? gson.fromJson(actors, List.class) : List.of());

            // Types (genres)
            var types = subject.getAsJsonArray("types");
            data.put("genres", types != null ? gson.fromJson(types, List.class) : List.of());

            // Region
            data.put("region", getStr(subject, "region"));

            // Episodes count
            data.put("episodes", getStr(subject, "episodes_count"));

            // Duration
            data.put("duration", getStr(subject, "duration"));

            // Subtype (movie/tv)
            data.put("subtype", getStr(subject, "subject_type"));

            // Intro: try from API response first, then fall back to mobile page scraping
            String intro = getStr(subject, "intro");
            if (intro.isEmpty()) intro = getStr(subject, "description");
            if (intro.isEmpty()) intro = getStr(subject, "card_subtitle");
            if (intro.isEmpty()) {
                try {
                    // Use mobile Douban page (desktop page now returns anti-bot verification)
                    String subjectType = getStr(subject, "subject_type");
                    String mobileUrl = "movie".equals(subjectType)
                        ? "https://m.douban.com/movie/subject/" + id + "/"
                        : "https://m.douban.com/tv/subject/" + id + "/";
                    var doc = Jsoup.connect(mobileUrl)
                        .userAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148")
                        .referrer("https://m.douban.com/")
                        .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
                        .header("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
                        .timeout(8000)
                        .followRedirects(true)
                        .get();
                    String html = doc.html();

                    // Extract from <meta name="description" content="...">
                    // Format: "{title}豆瓣评分：{rating} 简介：{intro_text}"
                    java.util.regex.Pattern p = java.util.regex.Pattern.compile(
                        "<meta[^>]+name=\"description\"[^>]+content=\"([^\"]+)\"",
                        java.util.regex.Pattern.CASE_INSENSITIVE
                    );
                    var m = p.matcher(html);
                    if (m.find()) {
                        String desc = m.group(1).trim();
                        // Strip the leading "title + 豆瓣评分：X.X 简介：" prefix
                        int idx = desc.indexOf("简介：");
                        if (idx >= 0) {
                            intro = desc.substring(idx + 3).trim();
                        } else {
                            intro = desc;
                        }
                    }

                    // Clean up whitespace
                    intro = intro.replaceAll("\\s+", " ").trim();
                    if (!intro.isEmpty()) {
                        log.info("Douban intro fetched for subject {}", id);
                    }
                } catch (Exception e) {
                    log.debug("Intro fetching failed for subject {}", id, e);
                }
            }
            data.put("intro", intro);

            return Map.of("isSuccess", true, "data", data);
        } catch (Exception e) {
            log.error("Douban subject query failed", e);
            return Map.of("isSuccess", false, "errorMsg", "获取影片详情失败");
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @GetMapping("/proxy/page")
    public void proxyPage(@RequestParam String url, HttpServletResponse response) {
        SafeUrl safe = isUrlSafe(url);
        if (safe == null) {
            response.setStatus(403);
            return;
        }
        java.net.HttpURLConnection conn = null;
        try {
            conn = (java.net.HttpURLConnection) safe.url.openConnection();
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(15000);
            conn.setInstanceFollowRedirects(true);
            conn.connect();
            response.setContentType("text/html; charset=utf-8");
            response.setHeader("Cache-Control", "no-cache");
            try (var in = conn.getInputStream(); var out = response.getOutputStream()) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                }
            }
        } catch (Exception e) {
            response.setStatus(404);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @GetMapping("/proxy/image")
    public void proxyImage(@RequestParam String url, HttpServletResponse response) {
        SafeUrl safe = isUrlSafe(url);
        if (safe == null) {
            response.setStatus(403);
            return;
        }
        java.net.HttpURLConnection conn = null;
        try {
            conn = (java.net.HttpURLConnection) safe.url.openConnection();
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36");
            conn.setRequestProperty("Referer", "https://movie.douban.com/");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            response.setContentType(conn.getContentType());
            response.setHeader("Cache-Control", "public, max-age=86400");
            try (var in = conn.getInputStream(); var out = response.getOutputStream()) {
                long maxBytes = 10 * 1024 * 1024;
                long transferred = 0;
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) {
                    transferred += n;
                    if (transferred > maxBytes) {
                        response.setStatus(413);
                        return;
                    }
                    out.write(buf, 0, n);
                }
            }
        } catch (Exception e) {
            response.setStatus(404);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private record SafeUrl(java.net.URL url, InetAddress address) {}

    private SafeUrl isUrlSafe(String urlStr) {
        try {
            var url = new java.net.URL(urlStr);
            String protocol = url.getProtocol();
            if (!"http".equals(protocol) && !"https".equals(protocol)) {
                return null;
            }
            String host = url.getHost();
            if (host == null || host.isEmpty()) {
                return null;
            }
            InetAddress addr = InetAddress.getByName(host);
            if (addr.isLoopbackAddress() || addr.isAnyLocalAddress() || addr.isSiteLocalAddress()
                || addr.isLinkLocalAddress() || addr.isMulticastAddress()) {
                return null;
            }
            if (host.equals("169.254.169.254") || host.startsWith("10.") || host.startsWith("192.168.")) {
                return null;
            }
            if (host.startsWith("172.")) {
                String[] parts = host.split("\\.");
                if (parts.length >= 2) {
                    int secondOctet = Integer.parseInt(parts[1]);
                    if (secondOctet >= 16 && secondOctet <= 31) return null;
                }
            }
            return new SafeUrl(url, addr);
        } catch (Exception e) {
            return null;
        }
    }
}
