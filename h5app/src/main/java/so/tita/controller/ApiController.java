package so.tita.controller;

import com.google.gson.*;
import org.jsoup.Jsoup;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.bind.annotation.*;
import so.tita.service.DataService;
import so.tita.service.SiteSourceService;

import jakarta.servlet.http.HttpServletResponse;
import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api")
@CrossOrigin(origins = "*")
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

    public ApiController(SiteSourceService siteSourceService, DataService dataService) {
        this.siteSourceService = siteSourceService;
        this.dataService = dataService;
    }

    @PostMapping("/search")
    public Map<String, Object> search(@RequestBody Map<String, String> body) {
        try {
            String keyword = body.get("keyword");
            String sourceName = body.getOrDefault("sourceName", "");

            var sources = dataService.getAllSiteSources();
            if (sourceName.isEmpty()) {
                // Search all enabled sources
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
                    } catch (Exception ignored) {}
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
            return Map.of("isSuccess", false, "errorMsg", e.getMessage());
        }
    }

    @PostMapping("/detail")
    public Map<String, Object> detail(@RequestBody Map<String, String> body) {
        try {
            String url = body.get("url");
            String sourceName = body.getOrDefault("sourceName", "");
            String title = body.getOrDefault("title", "");

            var sources = dataService.getAllSiteSources();

            // If sourceName is specified, query only that specific source
            if (!sourceName.isEmpty()) {
                for (var source : sources) {
                    if (sourceName.equals(source.getName())) {
                        String json = gson.toJson(source);
                        String result = siteSourceService.getDetail(json, url);
                        return gson.fromJson(result, Map.class);
                    }
                }
                return Map.of("isSuccess", false, "errorMsg", "站源未找到");
            }

            // Aggregate channels from ALL sources
            List<Map<String, Object>> allChannels = new ArrayList<>();
            String cover = "";
            String intro = "";
            boolean anySuccess = false;

            for (var source : sources) {
                try {
                    String sourceJson = gson.toJson(source);
                    // Try the URL directly first (covers the source that produced this URL)
                    String detailResult = siteSourceService.getDetail(sourceJson, url);
                    var detailResp = gson.fromJson(detailResult, Map.class);

                    if (isSuccessWithData(detailResp)) {
                        if (detailResp.containsKey("channels")) {
                            @SuppressWarnings("unchecked")
                            List<Map<String, Object>> channels = (List<Map<String, Object>>) detailResp.get("channels");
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
                        // For json_api sources that didn't match the URL,
                        // search by title to find this source's vod_id
                        String searchResult = siteSourceService.search(sourceJson, title);
                        var searchResp = JsonParser.parseString(searchResult).getAsJsonObject();
                        if (searchResp.has("data") && !searchResp.getAsJsonArray("data").isEmpty()) {
                            String firstUrl = searchResp.getAsJsonArray("data").get(0).getAsJsonObject().get("url").getAsString();
                            String srcDetail = siteSourceService.getDetail(sourceJson, firstUrl);
                            var srcResp = gson.fromJson(srcDetail, Map.class);
                            if (srcResp.containsKey("channels")) {
                                @SuppressWarnings("unchecked")
                                List<Map<String, Object>> channels = (List<Map<String, Object>>) srcResp.get("channels");
                                // Tag each channel with the source name for display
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
                } catch (Exception ignored) {
                    // Source failed, skip
                }
            }

            Map<String, Object> merged = new LinkedHashMap<>();
            merged.put("isSuccess", anySuccess);
            if (!cover.isEmpty()) merged.put("cover", cover);
            if (!intro.isEmpty()) merged.put("intro", intro);
            merged.put("channels", allChannels);
            return merged;
        } catch (Exception e) {
            return Map.of("isSuccess", false, "errorMsg", e.getMessage());
        }
    }

    @PostMapping("/play")
    public Map<String, Object> play(@RequestBody Map<String, String> body) {
        try {
            String url = body.get("url");
            String result = siteSourceService.getPlayUrl(url);
            return gson.fromJson(result, Map.class);
        } catch (Exception e) {
            return Map.of("isSuccess", false, "errorMsg", e.getMessage());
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
            return Map.of("isSuccess", false, "errorMsg", e.getMessage());
        }
    }

    @PostMapping("/sources/delete")
    public Map<String, Object> deleteSource(@RequestBody Map<String, String> body) {
        try {
            dataService.deleteSiteSource(body.get("baseUrl"));
            return Map.of("isSuccess", true);
        } catch (Exception e) {
            return Map.of("isSuccess", false, "errorMsg", e.getMessage());
        }
    }

    @PostMapping("/sources/toggle")
    public Map<String, Object> toggleSource(@RequestBody Map<String, String> body) {
        try {
            dataService.toggleSiteSource(body.get("baseUrl"));
            return Map.of("isSuccess", true);
        } catch (Exception e) {
            return Map.of("isSuccess", false, "errorMsg", e.getMessage());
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
            return Map.of("isSuccess", false, "errorMsg", e.getMessage());
        }
    }

    @GetMapping("/history")
    public Map<String, Object> getHistory() {
        var history = dataService.getHistory();
        return Map.of("isSuccess", true, "data", history);
    }

    @PostMapping("/history")
    public Map<String, Object> saveHistory(@RequestBody Map<String, Object> body) {
        try {
            dataService.saveHistory(
                (String) body.getOrDefault("title", ""),
                (String) body.getOrDefault("cover", ""),
                (String) body.getOrDefault("sourceName", ""),
                (String) body.getOrDefault("sourceUrl", ""),
                (String) body.getOrDefault("episodeTitle", ""),
                (String) body.getOrDefault("playUrl", ""),
                body.containsKey("position") ? (int) body.get("position") : 0,
                body.containsKey("duration") ? (int) body.get("duration") : 0
            );
            return Map.of("isSuccess", true);
        } catch (Exception e) {
            return Map.of("isSuccess", false, "errorMsg", e.getMessage());
        }
    }

    @GetMapping("/favorites")
    public Map<String, Object> getFavorites() {
        var favs = dataService.getFavorites();
        return Map.of("isSuccess", true, "data", favs);
    }

    @PostMapping("/favorites")
    public Map<String, Object> saveFavorite(@RequestBody Map<String, String> body) {
        try {
            dataService.saveFavorite(
                body.getOrDefault("title", ""),
                body.getOrDefault("cover", ""),
                body.getOrDefault("sourceName", ""),
                body.get("detailUrl")
            );
            return Map.of("isSuccess", true);
        } catch (Exception e) {
            return Map.of("isSuccess", false, "errorMsg", e.getMessage());
        }
    }

    @PostMapping("/favorites/delete")
    public Map<String, Object> removeFavorite(@RequestBody Map<String, String> body) {
        try {
            dataService.removeFavorite(body.get("detailUrl"));
            return Map.of("isSuccess", true);
        } catch (Exception e) {
            return Map.of("isSuccess", false, "errorMsg", e.getMessage());
        }
    }

    @GetMapping("/live")
    public Map<String, Object> getLiveChannels(@RequestParam(required = false) String group) {
        var channels = dataService.getLiveChannels(group);
        return Map.of("isSuccess", true, "data", channels);
    }

    @GetMapping("/douban")
    public Map<String, Object> douban(@RequestParam String type, @RequestParam String tag,
                                      @RequestParam(defaultValue = "20") int limit,
                                      @RequestParam(defaultValue = "0") int start) {
        try {
            String url = "https://movie.douban.com/j/search_subjects?type=" + type
                + "&tag=" + java.net.URLEncoder.encode(tag, "UTF-8")
                + "&page_limit=" + limit + "&page_start=" + start;
            var conn = new java.net.URL(url).openConnection();
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36");
            conn.setRequestProperty("Referer", "https://movie.douban.com/");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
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
                list.add(m);
            }
            return Map.of("isSuccess", true, "data", list);
        } catch (Exception e) {
            return Map.of("isSuccess", false, "errorMsg", e.getMessage());
        }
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
        try {
            // Use Douban's subject_abstract JSON API (no anti-scraping)
            String apiUrl = "https://movie.douban.com/j/subject_abstract?subject_id=" + id;
            var conn = new java.net.URL(apiUrl).openConnection();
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

            // Cover — from param or empty (frontend can provide via query)
            data.put("cover", cover != null ? cover : "");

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
            data.put("subtype", getStr(subject, "subtype"));

            // Intro: try from API response first, then fall back to scraping + constructed fallback
            String intro = getStr(subject, "intro");
            if (intro.isEmpty()) intro = getStr(subject, "description");
            if (intro.isEmpty()) intro = getStr(subject, "card_subtitle");
            try {
                String pageUrl = "https://movie.douban.com/subject/" + id + "/";
                var doc = Jsoup.connect(pageUrl)
                    .userAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
                    .referrer("https://movie.douban.com/")
                    .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
                    .header("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
                    .timeout(8000)
                    .followRedirects(true)
                    .get();
                String html = doc.html();
                // Try <span property="v:summary"> first
                java.util.regex.Pattern p = java.util.regex.Pattern.compile(
                    "<span[^>]+property=\"v:summary\"[^>]*>([\\s\\S]*?)</span>",
                    java.util.regex.Pattern.CASE_INSENSITIVE
                );
                var m = p.matcher(html);
                if (m.find()) {
                    intro = m.group(1).replaceAll("<[^>]+>", "").trim();
                }
                if (intro.isEmpty()) {
                    // Fallback: meta[property="og:description"]
                    p = java.util.regex.Pattern.compile(
                        "<meta[^>]+property=\"og:description\"[^>]+content=\"([^\"]+)\"",
                        java.util.regex.Pattern.CASE_INSENSITIVE
                    );
                    m = p.matcher(html);
                    if (m.find()) intro = m.group(1).trim();
                }
                if (intro.isEmpty()) {
                    // Fallback: JSON-LD description
                    p = java.util.regex.Pattern.compile(
                        "\"description\"\\s*:\\s*\"([^\"]+)\"",
                        java.util.regex.Pattern.CASE_INSENSITIVE
                    );
                    m = p.matcher(html);
                    if (m.find()) intro = m.group(1).trim();
                }
                // Clean up whitespace
                intro = intro.replaceAll("\\s+", " ").trim();
                if (!intro.isEmpty()) {
                    log.info("Douban intro fetched for subject {}", id);
                }
            } catch (Exception ignored) {
                // Intro fetching is best-effort
            }
            // Build fallback intro from available data if still empty
            if (intro.isEmpty()) {
                StringBuilder sb = new StringBuilder();
                if (dirs != null && !dirs.isEmpty()) {
                    sb.append("导演: ");
                    var dirNames = new ArrayList<String>();
                    for (var d : dirs) {
                        if (d.isJsonObject()) {
                            dirNames.add(d.getAsJsonObject().get("name").getAsString());
                        } else {
                            dirNames.add(d.getAsString());
                        }
                    }
                    sb.append(String.join(" / ", dirNames)).append("。");
                }
                if (actors != null && !actors.isEmpty()) {
                    if (sb.length() > 0) sb.append(" ");
                    sb.append("主演: ");
                    var actNames = new ArrayList<String>();
                    for (int i = 0; i < Math.min(3, actors.size()); i++) {
                        var a = actors.get(i);
                        if (a.isJsonObject()) {
                            actNames.add(a.getAsJsonObject().get("name").getAsString());
                        } else {
                            actNames.add(a.getAsString());
                        }
                    }
                    sb.append(String.join(" / ", actNames)).append("。");
                }
                if (types != null && !types.isEmpty()) {
                    if (sb.length() > 0) sb.append(" ");
                    sb.append("类型: ");
                    var typeNames = new ArrayList<String>();
                    for (var t : types) {
                        typeNames.add(t.getAsString());
                    }
                    sb.append(String.join(" / ", typeNames)).append("。");
                }
                intro = sb.toString();
            }
            data.put("intro", intro);

            return Map.of("isSuccess", true, "data", data);
        } catch (Exception e) {
            return Map.of("isSuccess", false, "errorMsg", e.getMessage());
        }
    }

    @GetMapping("/proxy/image")
    public void proxyImage(@RequestParam String url, HttpServletResponse response) {
        try {
            var conn = new java.net.URL(url).openConnection();
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36");
            conn.setRequestProperty("Referer", "https://movie.douban.com/");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            response.setContentType(conn.getContentType());
            response.setHeader("Cache-Control", "public, max-age=86400");
            try (var in = conn.getInputStream(); var out = response.getOutputStream()) {
                in.transferTo(out);
            }
        } catch (Exception e) {
            response.setStatus(404);
        }
    }
}
