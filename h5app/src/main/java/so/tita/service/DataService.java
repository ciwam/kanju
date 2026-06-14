package so.tita.service;

import com.google.gson.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.*;

@Service
public class DataService {

    private static final Logger log = LoggerFactory.getLogger(DataService.class);

    private final JdbcTemplate jdbcTemplate;

    public DataService(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public void saveSiteSource(String json) {
        var obj = JsonParser.parseString(json).getAsJsonObject();
        String sql = """
            INSERT OR REPLACE INTO site_source (name, base_url, search_url, search_post_data,
                rule_result_list, rule_result_cover, result_cover_prefix, rule_result_link,
                result_link_prefix, rule_result_title, rule_detail_cover, rule_detail_cover_prefix,
                rule_detail_intro, rule_channel_groups, rule_ep_list, rule_ep_title,
                rule_ep_link, rule_ep_link_prefix, rule_index1_list, index1_title,
                rule_index2_list, index2_title, rule_index3_list, index3_title,
                rule_index4_list, index4_title, rule_index_link, index_link_prefix,
                rule_index_title, rule_index_cover, index_cover_prefix, rule_index_actor,
                web_index_url, user_agent, req_type, req_charset, html_charset,
                serial_number, is_disable)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        """;
        jdbcTemplate.update(sql,
            getStr(obj, "name"), getStr(obj, "baseUrl"), getStr(obj, "searchUrl"),
            getStr(obj, "searchPostData"), getStr(obj, "ruleResultList"),
            getStr(obj, "ruleResultCover"), getStr(obj, "resultCoverPrefix"),
            getStr(obj, "ruleResultLink"), getStr(obj, "resultLinkPrefix"),
            getStr(obj, "ruleResultTitle"), getStr(obj, "ruleDetailCover"),
            getStr(obj, "ruleDetailCoverPrefix"), getStr(obj, "ruleDetailIntro"),
            getStr(obj, "ruleChannelGroups"), getStr(obj, "ruleEpListM3u8"),
            getStr(obj, "ruleEpTitle"), getStr(obj, "ruleEpLink"),
            getStr(obj, "ruleEpLinkPrefix"), getStr(obj, "ruleIndex1List"),
            getStr(obj, "index1VideoTitle"), getStr(obj, "ruleIndex2List"),
            getStr(obj, "index2VideoTitle"), getStr(obj, "ruleIndex3List"),
            getStr(obj, "index3VideoTitle"), getStr(obj, "ruleIndex4List"),
            getStr(obj, "index4VideoTitle"), getStr(obj, "ruleIndexLink"),
            getStr(obj, "indexLinkPrefix"), getStr(obj, "ruleIndexTitle"),
            getStr(obj, "ruleIndexCover"), getStr(obj, "indexCoverPrefix"),
            getStr(obj, "ruleIndexActor"), getStr(obj, "webIndexUrl"),
            getStr(obj, "userAgent"), getStrDefault(obj, "reqType", "get"),
            getStrDefault(obj, "reqCharset", "utf-8"),
            getStrDefault(obj, "htmlCharset", "utf-8"),
            getIntDefault(obj, "serialNumber", 1),
            getBool(obj, "isDisable") ? 1 : 0
        );
    }

    public List<Map<String, Object>> getAllSiteSources() {
        return jdbcTemplate.queryForList("SELECT * FROM site_source ORDER BY serial_number");
    }

    public void deleteSiteSource(String baseUrl) {
        jdbcTemplate.update("DELETE FROM site_source WHERE base_url = ?", baseUrl);
    }

    public void saveHistory(String title, String cover, String sourceName,
                            String sourceUrl, String episodeTitle,
                            String playUrl, int position, int duration) {
        jdbcTemplate.update("""
            INSERT INTO history (title, cover, source_name, source_url, episode_title, play_url, play_position, duration)
            VALUES (?,?,?,?,?,?,?,?)
        """, title, cover, sourceName, sourceUrl, episodeTitle, playUrl, position, duration);
    }

    public List<Map<String, Object>> getHistory() {
        return jdbcTemplate.queryForList("SELECT * FROM history ORDER BY created_at DESC LIMIT 100");
    }

    public void saveFavorite(String title, String cover, String sourceName, String detailUrl) {
        jdbcTemplate.update("""
            INSERT OR IGNORE INTO favorite (title, cover, source_name, detail_url) VALUES (?,?,?,?)
        """, title, cover, sourceName, detailUrl);
    }

    public List<Map<String, Object>> getFavorites() {
        return jdbcTemplate.queryForList("SELECT * FROM favorite ORDER BY created_at DESC");
    }

    public void removeFavorite(String detailUrl) {
        jdbcTemplate.update("DELETE FROM favorite WHERE detail_url = ?", detailUrl);
    }

    public void saveLiveChannels(String json) {
        var arr = JsonParser.parseString(json).getAsJsonArray();
        jdbcTemplate.update("DELETE FROM live_channel");
        int order = 0;
        for (var item : arr) {
            if (item.getAsJsonObject().has("groupName")) {
                String group = item.getAsJsonObject().get("groupName").getAsString();
                var channels = item.getAsJsonObject().getAsJsonArray("channelList");
                for (var ch : channels) {
                    String name = ch.getAsJsonObject().get("name").getAsString();
                    var urls = ch.getAsJsonObject().getAsJsonArray("urls");
                    for (int i = 0; i < urls.size(); i++) {
                        jdbcTemplate.update(
                            "INSERT INTO live_channel (group_name, name, url, sort_order) VALUES (?,?,?,?)",
                            group, name, urls.get(i).getAsString(), order++
                        );
                    }
                }
            }
        }
    }

    public List<Map<String, Object>> getLiveChannels(String group) {
        if (group != null && !group.isEmpty()) {
            return jdbcTemplate.queryForList(
                "SELECT * FROM live_channel WHERE group_name = ? ORDER BY sort_order", group);
        }
        return jdbcTemplate.queryForList("SELECT * FROM live_channel ORDER BY sort_order");
    }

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
