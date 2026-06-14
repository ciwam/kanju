package so.tita.controller;

import com.google.gson.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.bind.annotation.*;
import so.tita.service.DataService;
import so.tita.service.SiteSourceService;

import jakarta.servlet.http.HttpServletResponse;
import java.time.LocalDateTime;
import java.util.*;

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

            var sources = dataService.getAllSiteSources();
            for (var source : sources) {
                if (sourceName.isEmpty() || sourceName.equals(source.getName())) {
                    String json = gson.toJson(source);
                    String result = siteSourceService.getDetail(json, url);
                    return gson.fromJson(result, Map.class);
                }
            }
            return Map.of("isSuccess", false, "errorMsg", "站源未找到");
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
