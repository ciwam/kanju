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
