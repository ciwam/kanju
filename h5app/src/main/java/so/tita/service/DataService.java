package so.tita.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.google.gson.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import so.tita.entity.*;
import so.tita.mapper.*;

import java.time.LocalDateTime;
import java.util.*;

@Service
public class DataService {

    private static final Logger log = LoggerFactory.getLogger(DataService.class);

    private final SiteSourceMapper siteSourceMapper;
    private final HistoryMapper historyMapper;
    private final FavoriteMapper favoriteMapper;
    private final LiveChannelMapper liveChannelMapper;
    private final JdbcTemplate jdbcTemplate;

    public DataService(SiteSourceMapper siteSourceMapper,
                       HistoryMapper historyMapper,
                       FavoriteMapper favoriteMapper,
                       LiveChannelMapper liveChannelMapper,
                       JdbcTemplate jdbcTemplate) {
        this.siteSourceMapper = siteSourceMapper;
        this.historyMapper = historyMapper;
        this.favoriteMapper = favoriteMapper;
        this.liveChannelMapper = liveChannelMapper;
        this.jdbcTemplate = jdbcTemplate;
    }

    // ---- SiteSource ----

    @Transactional
    public void saveSiteSource(String json) {
        var obj = JsonParser.parseString(json).getAsJsonObject();
        SiteSource s = new SiteSource();
        s.setName(getStr(obj, "name"));
        s.setBaseUrl(getStr(obj, "baseUrl"));
        s.setSearchUrl(getStr(obj, "searchUrl"));
        s.setSearchPostData(getStr(obj, "searchPostData"));
        s.setRuleResultList(getStr(obj, "ruleResultList"));
        s.setRuleResultCover(getStr(obj, "ruleResultCover"));
        s.setResultCoverPrefix(getStr(obj, "resultCoverPrefix"));
        s.setRuleResultLink(getStr(obj, "ruleResultLink"));
        s.setResultLinkPrefix(getStr(obj, "resultLinkPrefix"));
        s.setRuleResultTitle(getStr(obj, "ruleResultTitle"));
        s.setRuleDetailCover(getStr(obj, "ruleDetailCover"));
        s.setRuleDetailCoverPrefix(getStr(obj, "ruleDetailCoverPrefix"));
        s.setRuleDetailIntro(getStr(obj, "ruleDetailIntro"));
        s.setRuleChannelGroups(getStr(obj, "ruleChannelGroups"));
        s.setRuleEpList(getStr(obj, "ruleEpListM3u8"));
        s.setRuleEpTitle(getStr(obj, "ruleEpTitle"));
        s.setRuleEpLink(getStr(obj, "ruleEpLink"));
        s.setRuleEpLinkPrefix(getStr(obj, "ruleEpLinkPrefix"));
        s.setRuleIndex1List(getStr(obj, "ruleIndex1List"));
        s.setIndex1Title(getStr(obj, "index1VideoTitle"));
        s.setRuleIndex2List(getStr(obj, "ruleIndex2List"));
        s.setIndex2Title(getStr(obj, "index2VideoTitle"));
        s.setRuleIndex3List(getStr(obj, "ruleIndex3List"));
        s.setIndex3Title(getStr(obj, "index3VideoTitle"));
        s.setRuleIndex4List(getStr(obj, "ruleIndex4List"));
        s.setIndex4Title(getStr(obj, "index4VideoTitle"));
        s.setRuleIndexLink(getStr(obj, "ruleIndexLink"));
        s.setIndexLinkPrefix(getStr(obj, "indexLinkPrefix"));
        s.setRuleIndexTitle(getStr(obj, "ruleIndexTitle"));
        s.setRuleIndexCover(getStr(obj, "ruleIndexCover"));
        s.setIndexCoverPrefix(getStr(obj, "indexCoverPrefix"));
        s.setRuleIndexActor(getStr(obj, "ruleIndexActor"));
        s.setWebIndexUrl(getStr(obj, "webIndexUrl"));
        s.setUserAgent(getStr(obj, "userAgent"));
        s.setReqType(getStrDefault(obj, "reqType", "get"));
        s.setReqCharset(getStrDefault(obj, "reqCharset", "utf-8"));
        s.setHtmlCharset(getStrDefault(obj, "htmlCharset", "utf-8"));
        s.setSerialNumber(getIntDefault(obj, "serialNumber", 1));
        s.setIsDisable(getBool(obj, "isDisable") ? 1 : 0);
        s.setSourceType(getStrDefault(obj, "sourceType", "html"));
        s.setApiDetailUrl(getStr(obj, "apiDetailUrl"));
        s.setRemoteConfigUrl(getStr(obj, "remoteConfigUrl"));
        s.setBackupBaseUrl(getStr(obj, "backupBaseUrl"));

        // INSERT OR REPLACE: delete existing by base_url then insert
        LambdaQueryWrapper<SiteSource> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(SiteSource::getBaseUrl, s.getBaseUrl());
        SiteSource existing = siteSourceMapper.selectOne(wrapper);
        if (existing != null) {
            s.setId(existing.getId());
            siteSourceMapper.updateById(s);
        } else {
            siteSourceMapper.insert(s);
        }
    }

    public List<SiteSource> getAllSiteSources() {
        return siteSourceMapper.selectList(
            new LambdaQueryWrapper<SiteSource>().orderByAsc(SiteSource::getSerialNumber));
    }

    public List<SiteSource> getActiveSiteSources() {
        return siteSourceMapper.selectList(
            new LambdaQueryWrapper<SiteSource>()
                .eq(SiteSource::getIsDisable, 0)
                .orderByAsc(SiteSource::getSerialNumber));
    }

    public void deleteSiteSource(String baseUrl) {
        LambdaQueryWrapper<SiteSource> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(SiteSource::getBaseUrl, baseUrl);
        siteSourceMapper.delete(wrapper);
    }

    @Transactional
    public void toggleSiteSource(String baseUrl) {
        LambdaQueryWrapper<SiteSource> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(SiteSource::getBaseUrl, baseUrl);
        SiteSource s = siteSourceMapper.selectOne(wrapper);
        if (s != null) {
            s.setIsDisable(s.getIsDisable() != null && s.getIsDisable() == 1 ? 0 : 1);
            siteSourceMapper.updateById(s);
        }
    }

    // ---- History ----

    @Transactional
    public void saveHistory(Long userId, String title, String cover, String sourceName,
                            String sourceUrl, String episodeTitle,
                            String playUrl, int position, int duration) {
        // Atomic upsert: delete old + insert in one transaction
        jdbcTemplate.update(
            "DELETE FROM history WHERE user_id IS ? AND source_url = ? AND episode_title = ?",
            userId, sourceUrl, episodeTitle);
        jdbcTemplate.update(
            "INSERT INTO history (user_id, title, cover, source_name, source_url, episode_title, play_url, play_position, duration, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            userId, title, cover, sourceName, sourceUrl, episodeTitle, playUrl,
            position > 0 ? position : 0, duration > 0 ? duration : 0,
            LocalDateTime.now().toString());
    }

    public List<History> getHistory(Long userId) {
        return historyMapper.selectList(
            new LambdaQueryWrapper<History>()
                .eq(userId != null, History::getUserId, userId)
                .isNull(userId == null, History::getUserId)
                .orderByDesc(History::getCreatedAt)
                .last("LIMIT 100"));
    }

    public List<History> getAllHistory() {
        return historyMapper.selectList(
            new LambdaQueryWrapper<History>()
                .orderByDesc(History::getCreatedAt)
                .last("LIMIT 200"));
    }

    // ---- Favorite ----

    @Transactional
    public void saveFavorite(Long userId, String title, String cover, String sourceName, String detailUrl) {
        jdbcTemplate.update(
            "INSERT OR IGNORE INTO favorite (user_id, title, cover, source_name, detail_url, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            userId, title, cover, sourceName, detailUrl, LocalDateTime.now().toString());
    }

    public List<Favorite> getFavorites(Long userId) {
        return favoriteMapper.selectList(
            new LambdaQueryWrapper<Favorite>()
                .eq(userId != null, Favorite::getUserId, userId)
                .isNull(userId == null, Favorite::getUserId)
                .orderByDesc(Favorite::getCreatedAt));
    }

    public List<Favorite> getAllFavorites() {
        return favoriteMapper.selectList(
            new LambdaQueryWrapper<Favorite>()
                .orderByDesc(Favorite::getCreatedAt));
    }

    public void removeFavorite(Long userId, String detailUrl) {
        LambdaQueryWrapper<Favorite> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(Favorite::getDetailUrl, detailUrl);
        if (userId != null) {
            wrapper.eq(Favorite::getUserId, userId);
        }
        favoriteMapper.delete(wrapper);
    }

    // ---- LiveChannel ----

    @Transactional
    public void saveLiveChannels(String json) {
        var arr = JsonParser.parseString(json).getAsJsonArray();
        // Clear existing channels
        liveChannelMapper.delete(new QueryWrapper<>());
        int order = 0;
        for (var item : arr) {
            if (item.getAsJsonObject().has("groupName")) {
                String group = item.getAsJsonObject().get("groupName").getAsString();
                var channels = item.getAsJsonObject().getAsJsonArray("channelList");
                for (var ch : channels) {
                    String name = ch.getAsJsonObject().get("name").getAsString();
                    var urls = ch.getAsJsonObject().getAsJsonArray("urls");
                    for (int i = 0; i < urls.size(); i++) {
                        LiveChannel lc = new LiveChannel();
                        lc.setGroupName(group);
                        lc.setName(name);
                        lc.setUrl(urls.get(i).getAsString());
                        lc.setSortOrder(order++);
                        liveChannelMapper.insert(lc);
                    }
                }
            }
        }
    }

    public List<LiveChannel> getLiveChannels(String group) {
        LambdaQueryWrapper<LiveChannel> wrapper = new LambdaQueryWrapper<>();
        if (group != null && !group.isEmpty()) {
            wrapper.eq(LiveChannel::getGroupName, group);
        }
        wrapper.orderByAsc(LiveChannel::getSortOrder);
        return liveChannelMapper.selectList(wrapper);
    }

    public void updateLiveChannelUrl(Long id, String newUrl) {
        LiveChannel ch = liveChannelMapper.selectById(id);
        if (ch != null) {
            ch.setUrl(newUrl);
            liveChannelMapper.updateById(ch);
        }
    }

    // ---- Source Update Check ----

    public Map<String, Object> checkSourceUpdate(String baseUrl) {
        SiteSource source = siteSourceMapper.selectOne(
            new LambdaQueryWrapper<SiteSource>().eq(SiteSource::getBaseUrl, baseUrl));
        if (source == null) {
            return Map.of("isSuccess", false, "errorMsg", "站源不存在");
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("isSuccess", true);
        result.put("name", source.getName());
        result.put("baseUrl", source.getBaseUrl());
        result.put("backupBaseUrl", source.getBackupBaseUrl() != null ? source.getBackupBaseUrl() : "");

        // Check if the source API is reachable
        String testUrl = buildTestUrl(source);
        boolean apiReachable = isUrlReachable(testUrl);
        result.put("apiReachable", apiReachable);
        result.put("testUrl", testUrl);

        // If main API is not reachable, try backup
        if (!apiReachable && source.getBackupBaseUrl() != null && !source.getBackupBaseUrl().isEmpty()) {
            String backupTestUrl = buildTestUrlForBaseUrl(source.getBackupBaseUrl(), source.getSearchUrl());
            boolean backupReachable = isUrlReachable(backupTestUrl);
            result.put("backupReachable", backupReachable);
            result.put("backupTestUrl", backupTestUrl);
        }

        // Check remote config if available
        String remoteConfigUrl = source.getRemoteConfigUrl();
        if (remoteConfigUrl != null && !remoteConfigUrl.isEmpty()) {
            try {
                String configJson = fetchUrlContent(remoteConfigUrl);
                result.put("hasRemoteConfig", true);
                result.put("remoteConfig", configJson);
            } catch (Exception e) {
                result.put("hasRemoteConfig", false);
                result.put("remoteConfigError", e.getMessage());
            }
        } else {
            result.put("hasRemoteConfig", false);
        }

        return result;
    }

    public Map<String, Object> checkAllSourceUpdates() {
        List<SiteSource> sources = getAllSiteSources();
        List<Map<String, Object>> results = new ArrayList<>();

        for (SiteSource source : sources) {
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("name", source.getName());
            result.put("baseUrl", source.getBaseUrl());
            result.put("backupBaseUrl", source.getBackupBaseUrl() != null ? source.getBackupBaseUrl() : "");
            result.put("enabled", source.getIsDisable() == null || source.getIsDisable() == 0);

            // Quick API check
            String testUrl = buildTestUrl(source);
            boolean reachable = isUrlReachable(testUrl);
            result.put("apiReachable", reachable);
            result.put("testUrl", testUrl);

            // If main API is not reachable, try backup
            if (!reachable && source.getBackupBaseUrl() != null && !source.getBackupBaseUrl().isEmpty()) {
                String backupTestUrl = buildTestUrlForBaseUrl(source.getBackupBaseUrl(), source.getSearchUrl());
                boolean backupReachable = isUrlReachable(backupTestUrl);
                result.put("backupReachable", backupReachable);
                result.put("backupTestUrl", backupTestUrl);
            }

            // Check remote config
            String remoteConfigUrl = source.getRemoteConfigUrl();
            if (remoteConfigUrl != null && !remoteConfigUrl.isEmpty()) {
                try {
                    String configJson = fetchUrlContent(remoteConfigUrl);
                    result.put("hasRemoteConfig", true);
                    result.put("remoteConfigUpdated", true);
                    result.put("remoteConfig", configJson);
                } catch (Exception e) {
                    result.put("hasRemoteConfig", true);
                    result.put("remoteConfigUpdated", false);
                    result.put("remoteConfigError", e.getMessage());
                }
            } else {
                result.put("hasRemoteConfig", false);
                result.put("remoteConfigUpdated", false);
            }

            results.add(result);
        }

        return Map.of("isSuccess", true, "data", results);
    }

    public Map<String, Object> applySourceUpdate(String baseUrl, String remoteConfigJson) {
        try {
            var obj = JsonParser.parseString(remoteConfigJson).getAsJsonObject();
            SiteSource source = siteSourceMapper.selectOne(
                new LambdaQueryWrapper<SiteSource>().eq(SiteSource::getBaseUrl, baseUrl));
            if (source == null) {
                return Map.of("isSuccess", false, "errorMsg", "站源不存在");
            }

            // Update source fields from remote config
            if (obj.has("name") && !obj.get("name").isJsonNull()) {
                source.setName(obj.get("name").getAsString());
            }
            if (obj.has("baseUrl") && !obj.get("baseUrl").isJsonNull()) {
                source.setBaseUrl(obj.get("baseUrl").getAsString());
            }
            if (obj.has("searchUrl") && !obj.get("searchUrl").isJsonNull()) {
                source.setSearchUrl(obj.get("searchUrl").getAsString());
            }
            if (obj.has("apiDetailUrl") && !obj.get("apiDetailUrl").isJsonNull()) {
                source.setApiDetailUrl(obj.get("apiDetailUrl").getAsString());
            }
            if (obj.has("sourceType") && !obj.get("sourceType").isJsonNull()) {
                source.setSourceType(obj.get("sourceType").getAsString());
            }
            if (obj.has("userAgent") && !obj.get("userAgent").isJsonNull()) {
                source.setUserAgent(obj.get("userAgent").getAsString());
            }

            siteSourceMapper.updateById(source);
            return Map.of("isSuccess", true, "msg", "站源已更新");
        } catch (Exception e) {
            return Map.of("isSuccess", false, "errorMsg", "更新失败: " + e.getMessage());
        }
    }

    public Map<String, Object> switchToBackup(String baseUrl) {
        SiteSource source = siteSourceMapper.selectOne(
            new LambdaQueryWrapper<SiteSource>().eq(SiteSource::getBaseUrl, baseUrl));
        if (source == null) {
            return Map.of("isSuccess", false, "errorMsg", "站源不存在");
        }
        if (source.getBackupBaseUrl() == null || source.getBackupBaseUrl().isEmpty()) {
            return Map.of("isSuccess", false, "errorMsg", "该站源没有备用地址");
        }

        String oldBaseUrl = source.getBaseUrl();
        String newBaseUrl = source.getBackupBaseUrl();

        // Update searchUrl to replace old base with new base
        String searchUrl = source.getSearchUrl();
        if (searchUrl != null && !searchUrl.isEmpty()) {
            searchUrl = searchUrl.replace(oldBaseUrl, newBaseUrl);
        }
        source.setBaseUrl(newBaseUrl);
        source.setBackupBaseUrl(oldBaseUrl);
        siteSourceMapper.updateById(source);

        return Map.of("isSuccess", true, "msg", "已切换到备用地址: " + newBaseUrl);
    }

    private String buildTestUrl(SiteSource source) {
        return buildTestUrlForBaseUrl(source.getBaseUrl(), source.getSearchUrl());
    }

    private String buildTestUrlForBaseUrl(String baseUrl, String searchUrl) {
        if (searchUrl != null && !searchUrl.isEmpty()) {
            String testSearchUrl = searchUrl.replace("{search}", "test");
            if (testSearchUrl.startsWith("http")) {
                return testSearchUrl;
            }
            return baseUrl + testSearchUrl;
        }
        return baseUrl;
    }

    private boolean isUrlReachable(String url) {
        java.net.HttpURLConnection conn = null;
        try {
            conn = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setInstanceFollowRedirects(true);
            conn.connect();
            int code = conn.getResponseCode();
            return code == 200 || code == 301 || code == 302;
        } catch (Exception e) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private String fetchUrlContent(String urlStr) throws Exception {
        java.net.HttpURLConnection conn = null;
        try {
            conn = (java.net.HttpURLConnection) new java.net.URL(urlStr).openConnection();
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            conn.setInstanceFollowRedirects(true);
            conn.connect();
            int status = conn.getResponseCode();
            if (status != 200) {
                throw new RuntimeException("HTTP " + status);
            }
            return new String(conn.getInputStream().readAllBytes(), "UTF-8");
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    // ---- JSON helpers ----

    private String getStr(JsonObject obj, String key) {
        return obj.has(key) && !obj.get(key).isJsonNull() && !obj.get(key).getAsString().isEmpty()
            ? obj.get(key).getAsString() : "";
    }

    private String getStrDefault(JsonObject obj, String key, String def) {
        String v = getStr(obj, key);
        return v.isEmpty() ? def : v;
    }

    private int getIntDefault(JsonObject obj, String key, int def) {
        if (!obj.has(key) || obj.get(key).isJsonNull()) return def;
        try { return obj.get(key).getAsInt(); } catch (Exception e) { return def; }
    }

    private boolean getBool(JsonObject obj, String key) {
        if (!obj.has(key) || obj.get(key).isJsonNull()) return false;
        return obj.get(key).getAsBoolean();
    }
}
