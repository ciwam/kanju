package so.tita.service;

import com.google.gson.*;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.select.Elements;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.Charset;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class SiteSourceService {

    private static final Logger log = LoggerFactory.getLogger(SiteSourceService.class);

    private static final String DEFAULT_UA =
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15";

    private static final String DESKTOP_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36";

    public String search(String siteSourceJson, String keyword) throws Exception {
        var obj = JsonParser.parseString(siteSourceJson).getAsJsonObject();
        String sourceType = getStrDefault(obj, "sourceType", "html");
        if ("json_api".equals(sourceType)) {
            return searchViaJsonApi(obj, keyword);
        }
        return searchViaHtml(obj, keyword);
    }

    private String searchViaHtml(JsonObject obj, String keyword) throws Exception {
        String searchUrl = getStr(obj, "searchUrl");
        if (searchUrl.isEmpty()) return "{\"isSuccess\":false,\"errorMsg\":\"未配置搜索地址\"}";

        String url = searchUrl.replace("{search}", URLEncoder.encode(keyword, "UTF-8"));
        String ua = getStr(obj, "userAgent");
        String charset = getStrDefault(obj, "reqCharset", "utf-8");
        String htmlCharset = getStrDefault(obj, "htmlCharset", "utf-8");

        String html = fetchPage(url, ua, charset);
        if (!htmlCharset.equals(charset)) {
            html = new String(html.getBytes(charset), Charset.forName(htmlCharset));
        }
        Document doc = Jsoup.parse(html);

        String ruleList = getStr(obj, "ruleResultList");
        String ruleCover = getStr(obj, "ruleResultCover");
        String coverPrefix = getStr(obj, "resultCoverPrefix");
        String ruleLink = getStr(obj, "ruleResultLink");
        String linkPrefix = getStr(obj, "resultLinkPrefix");
        String ruleTitle = getStr(obj, "ruleResultTitle");

        var results = new JsonArray();
        Elements items = selectElements(doc, ruleList);

        for (Element item : items) {
            var video = new JsonObject();
            video.addProperty("title", extractText(item, ruleTitle));
            String cover = extractAttr(item, ruleCover, "src");
            if (cover.isEmpty()) cover = extractText(item, ruleCover);
            if (!cover.isEmpty() && !cover.startsWith("http")) {
                cover = resolveUrl(url, coverPrefix.isEmpty() ? getBaseUrl(url) : coverPrefix, cover);
            }
            video.addProperty("cover", cover);
            String link = extractAttr(item, ruleLink, "href");
            if (link.isEmpty()) link = extractText(item, ruleLink);
            if (!link.isEmpty() && !link.startsWith("http")) {
                link = resolveUrl(url, linkPrefix.isEmpty() ? getBaseUrl(url) : linkPrefix, link);
            }
            video.addProperty("url", link);
            results.add(video);
        }

        var resp = new JsonObject();
        resp.addProperty("isSuccess", true);
        resp.add("data", results);
        return resp.toString();
    }

    public String getDetail(String siteSourceJson, String detailUrl) throws Exception {
        var obj = JsonParser.parseString(siteSourceJson).getAsJsonObject();

        // Check if this is a JSON API detail URL (from search results)
        if (detailUrl != null && detailUrl.startsWith("json_api://vod/")) {
            String vodId = detailUrl.substring("json_api://vod/".length());
            return getDetailViaJsonApi(obj, vodId);
        }

        String sourceType = getStrDefault(obj, "sourceType", "html");
        if ("json_api".equals(sourceType)) {
            String vodId = detailUrl;
            // Try to extract vod_id from URL — it may be a numeric ID directly or embedded in a URL
            if (detailUrl != null && detailUrl.matches("\\d+")) {
                vodId = detailUrl;
            }
            return getDetailViaJsonApi(obj, vodId);
        }

        return getDetailViaHtml(obj, detailUrl);
    }

    private String getDetailViaHtml(JsonObject obj, String detailUrl) throws Exception {
        String ua = getStr(obj, "userAgent");
        String charset = getStrDefault(obj, "reqCharset", "utf-8");
        String htmlCharset = getStrDefault(obj, "htmlCharset", "utf-8");

        String html = fetchPage(detailUrl, ua, charset);
        if (!htmlCharset.equals(charset)) {
            html = new String(html.getBytes(charset), Charset.forName(htmlCharset));
        }
        Document doc = Jsoup.parse(html);

        var result = new JsonObject();
        result.addProperty("isSuccess", true);

        String ruleCover = getStr(obj, "ruleDetailCover");
        String coverPrefix = getStr(obj, "ruleDetailCoverPrefix");
        if (!ruleCover.isEmpty()) {
            String cover = extractAttr(doc, ruleCover, "src");
            if (cover.isEmpty()) cover = extractText(doc, ruleCover);
            if (!cover.isEmpty() && !cover.startsWith("http")) {
                cover = resolveUrl(detailUrl, coverPrefix.isEmpty() ? getBaseUrl(detailUrl) : coverPrefix, cover);
            }
            result.addProperty("cover", cover);
        }

        String ruleIntro = getStr(obj, "ruleDetailIntro");
        if (!ruleIntro.isEmpty()) {
            result.addProperty("intro", extractText(doc, ruleIntro));
        }

        String ruleChannels = getStr(obj, "ruleChannelGroups");
        String ruleEpList = getStr(obj, "ruleEpListM3u8");
        String ruleEpTitle = getStr(obj, "ruleEpTitle");
        String ruleEpLink = getStr(obj, "ruleEpLink");
        String epLinkPrefix = getStr(obj, "ruleEpLinkPrefix");

        var channels = new JsonArray();
        if (!ruleChannels.isEmpty() && !ruleEpList.isEmpty()) {
            Elements channelEls = selectElements(doc, ruleChannels);
            for (Element ch : channelEls) {
                var channel = new JsonObject();
                channel.addProperty("name", ch.text());
                var episodes = new JsonArray();
                Elements epEls = selectElements(ch, ruleEpList);
                for (Element ep : epEls) {
                    var episode = new JsonObject();
                    episode.addProperty("title", extractText(ep, ruleEpTitle));
                    String link = extractAttr(ep, ruleEpLink, "href");
                    if (link.isEmpty()) link = extractText(ep, ruleEpLink);
                    if (!link.isEmpty() && !link.startsWith("http")) {
                        link = resolveUrl(detailUrl, epLinkPrefix.isEmpty() ? getBaseUrl(detailUrl) : epLinkPrefix, link);
                    }
                    episode.addProperty("url", link);
                    episodes.add(episode);
                }
                channel.add("episodes", episodes);
                channels.add(channel);
            }
        } else if (!ruleEpList.isEmpty()) {
            var channel = new JsonObject();
            channel.addProperty("name", "默认线路");
            var episodes = new JsonArray();
            Elements epEls = selectElements(doc, ruleEpList);
            for (Element ep : epEls) {
                var episode = new JsonObject();
                episode.addProperty("title", extractText(ep, ruleEpTitle));
                String link = extractAttr(ep, ruleEpLink, "href");
                if (link.isEmpty()) link = extractText(ep, ruleEpLink);
                if (!link.isEmpty() && !link.startsWith("http")) {
                    link = resolveUrl(detailUrl, epLinkPrefix.isEmpty() ? getBaseUrl(detailUrl) : epLinkPrefix, link);
                }
                episode.addProperty("url", link);
                episodes.add(episode);
            }
            channel.add("episodes", episodes);
            channels.add(channel);
        }
        result.add("channels", channels);
        return result.toString();
    }

    public String getPlayUrl(String playUrl) throws Exception {
        if (playUrl.contains(".m3u8") || playUrl.contains(".mp4") || playUrl.contains(".flv")) {
            var resp = new JsonObject();
            resp.addProperty("isSuccess", true);
            resp.addProperty("url", playUrl);
            resp.addProperty("type", playUrl.contains(".m3u8") ? "m3u8" : playUrl.contains(".mp4") ? "mp4" : "flv");
            return resp.toString();
        }

        String html = fetchPage(playUrl, DESKTOP_UA, "utf-8");
        String baseUrl = getBaseUrl(playUrl);

        Pattern[] patterns = {
            Pattern.compile("[\"']([^\"']*\\.m3u8[^\"']*)[\"']"),
            Pattern.compile("[\"']([^\"']*\\.mp4[^\"']*)[\"']"),
            Pattern.compile("[\"']([^\"']*\\.flv[^\"']*)[\"']"),
            Pattern.compile("[\"']([^\"']*\\.mpd[^\"']*)[\"']"),
            Pattern.compile("src[\"']?\\s*[=:]\\s*[\"']([^\"']+)[\"']"),
            Pattern.compile("(?:url|file|path|video_url|play_url|source)[\"']?\\s*[=:]\\s*[\"']([^\"']*(?:\\.m3u8|\\.mp4|\\.flv)[^\"']*)[\"']"),
            Pattern.compile("https?://[^\"'\\s]+\\.m3u8[^\"'\\s]*"),
            Pattern.compile("https?://[^\"'\\s]+\\.mp4[^\"'\\s]*"),
            Pattern.compile("https?://[^\"'\\s]+\\.flv[^\"'\\s]*")
        };

        for (Pattern p : patterns) {
            Matcher m = p.matcher(html);
            while (m.find()) {
                String url = m.groupCount() > 0 ? m.group(1) : m.group(0);
                if (url == null || url.isEmpty()) continue;
                if (url.startsWith("data:") || url.startsWith("javascript:") || url.equals("about:blank")) continue;
                if (!url.startsWith("http")) {
                    url = resolveUrl(playUrl, baseUrl, url);
                }
                String type = url.contains(".m3u8") ? "m3u8" : url.contains(".mp4") ? "mp4" : url.contains(".flv") ? "flv" : url.contains(".mpd") ? "mpd" : "iframe";
                var resp = new JsonObject();
                resp.addProperty("isSuccess", true);
                resp.addProperty("url", url);
                resp.addProperty("type", type);
                return resp.toString();
            }
        }

        var resp = new JsonObject();
        resp.addProperty("isSuccess", true);
        resp.addProperty("url", playUrl);
        resp.addProperty("type", "iframe");
        return resp.toString();
    }

    // ---- JSON API (MacCMS) handlers ----

    private String searchViaJsonApi(JsonObject obj, String keyword) throws Exception {
        String baseUrl = getStr(obj, "baseUrl");
        String searchUrl = getStr(obj, "searchUrl");
        if (searchUrl.isEmpty()) return "{\"isSuccess\":false,\"errorMsg\":\"未配置搜索地址\"}";

        String url = baseUrl + searchUrl.replace("{search}", URLEncoder.encode(keyword, "UTF-8"));
        String ua = getStr(obj, "userAgent");
        String charset = getStrDefault(obj, "reqCharset", "utf-8");

        String jsonText = fetchPage(url, ua, charset);
        JsonObject apiResp = JsonParser.parseString(jsonText).getAsJsonObject();

        int code = apiResp.get("code").getAsInt();
        if (code != 1) return "{\"isSuccess\":false,\"errorMsg\":\"API返回错误\"}";

        JsonArray list = apiResp.getAsJsonArray("list");
        var results = new JsonArray();
        if (list != null) {
            for (var item : list) {
                JsonObject vod = item.getAsJsonObject();
                var video = new JsonObject();
                video.addProperty("title", getStr(vod, "vod_name"));
                video.addProperty("cover", getStr(vod, "vod_pic"));
                String vodId = getStr(vod, "vod_id");
                video.addProperty("url", "json_api://vod/" + vodId);
                results.add(video);
            }
        }

        var resp = new JsonObject();
        resp.addProperty("isSuccess", true);
        resp.add("data", results);
        return resp.toString();
    }

    private String getDetailViaJsonApi(JsonObject obj, String vodId) throws Exception {
        String baseUrl = getStr(obj, "baseUrl");
        String detailUrl = getStr(obj, "apiDetailUrl");
        if (detailUrl.isEmpty()) {
            // Fallback: derive from searchUrl
            detailUrl = getStr(obj, "searchUrl").replace("ac=list&wd={search}", "ac=detail&ids={id}");
        }
        if (detailUrl.isEmpty()) return "{\"isSuccess\":false,\"errorMsg\":\"未配置详情地址\"}";

        String url = baseUrl + detailUrl.replace("{id}", vodId);
        String ua = getStr(obj, "userAgent");
        String charset = getStrDefault(obj, "reqCharset", "utf-8");

        String jsonText = fetchPage(url, ua, charset);
        JsonObject apiResp = JsonParser.parseString(jsonText).getAsJsonObject();

        JsonArray list = apiResp.getAsJsonArray("list");
        if (list == null || list.isEmpty()) {
            return "{\"isSuccess\":false,\"errorMsg\":\"详情获取失败\"}";
        }

        JsonObject vod = list.get(0).getAsJsonObject();

        var result = new JsonObject();
        result.addProperty("isSuccess", true);
        result.addProperty("cover", getStr(vod, "vod_pic"));

        // Strip HTML tags from content
        String content = getStr(vod, "vod_content");
        if (!content.isEmpty()) {
            content = content.replaceAll("<[^>]+>", "").trim();
        }
        result.addProperty("intro", content);

        // Parse MacCMS play URLs
        String playFrom = getStr(vod, "vod_play_from");   // "liangzi,lzm3u8" or "liangzi$$$lzm3u8"
        String playUrl = getStr(vod, "vod_play_url");     // "正片$https://xxx.m3u8$$$正片$https://xxx"

        var channels = new JsonArray();
        if (!playFrom.isEmpty() && !playUrl.isEmpty()) {
            String[] sourceUrls = playUrl.split("\\$\\$\\$");
            // Source names may be comma-separated or $$$-separated
            String[] sourceNames = playFrom.contains("$$$")
                ? playFrom.split("\\$\\$\\$")
                : playFrom.split(",");

            for (int i = 0; i < sourceUrls.length && i < sourceNames.length; i++) {
                var channel = new JsonObject();
                channel.addProperty("name", sourceNames[i].trim());

                var episodes = new JsonArray();
                // MacCMS format: "第01集$url1#第02集$url2#第03集$url3"
                // # separates episodes, $ separates title from URL within each episode
                String[] epItems = sourceUrls[i].split("#");
                for (String epItem : epItems) {
                    if (epItem.isEmpty()) continue;
                    String[] parts = epItem.split("\\$", 2);
                    if (parts.length < 2) continue;
                    var episode = new JsonObject();
                    episode.addProperty("title", parts[0].trim());
                    String epUrl = parts[1].trim();
                    if (!epUrl.startsWith("http")) {
                        epUrl = resolveUrl(url, baseUrl, epUrl);
                    }
                    episode.addProperty("url", epUrl);
                    episodes.add(episode);
                }
                channel.add("episodes", episodes);
                channels.add(channel);
            }
        }

        result.add("channels", channels);
        return result.toString();
    }

    private String fetchPage(String url, String userAgent, String charset) throws Exception {
        if (!isUrlSafeForFetch(url)) {
            throw new IllegalArgumentException("URL blocked by security policy: " + url);
        }
        var conn = Jsoup.connect(url)
            .userAgent(userAgent != null && !userAgent.isEmpty() ? userAgent : DEFAULT_UA)
            .ignoreContentType(true)
            .timeout(15000)
            .maxBodySize(10 * 1024 * 1024);
        var resp = conn.execute();
        String enc = charset != null && !charset.isEmpty() ? charset : "utf-8";
        return new String(resp.bodyAsBytes(), Charset.forName(enc));
    }

    private boolean isUrlSafeForFetch(String urlStr) {
        try {
            var url = new java.net.URL(urlStr);
            String protocol = url.getProtocol();
            if (!"http".equals(protocol) && !"https".equals(protocol)) return false;
            String host = url.getHost();
            if (host == null || host.isEmpty()) return false;
            java.net.InetAddress addr = java.net.InetAddress.getByName(host);
            if (addr.isLoopbackAddress() || addr.isAnyLocalAddress() || addr.isSiteLocalAddress()
                || addr.isLinkLocalAddress() || addr.isMulticastAddress()) return false;
            if (host.equals("169.254.169.254") || host.startsWith("10.") || host.startsWith("192.168.")) return false;
            if (host.startsWith("172.")) {
                String[] parts = host.split("\\.");
                if (parts.length >= 2) {
                    int secondOctet = Integer.parseInt(parts[1]);
                    if (secondOctet >= 16 && secondOctet <= 31) return false;
                }
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private Elements selectElements(Element context, String rule) {
        if (rule == null || rule.isEmpty()) return new Elements();
        try {
            return context.select(rule);
        } catch (Exception e) {
            try {
                return context.selectXpath(rule);
            } catch (Exception e2) {
                return new Elements();
            }
        }
    }

    private String extractText(Element context, String rule) {
        if (rule == null || rule.isEmpty()) return "";
        Elements els = selectElements(context, rule);
        return els.isEmpty() ? "" : els.first().text().trim();
    }

    private String extractAttr(Element context, String rule, String attr) {
        if (rule == null || rule.isEmpty()) return "";
        Elements els = selectElements(context, rule);
        if (els.isEmpty()) return "";
        String val = els.first().attr(attr);
        if (val.isEmpty()) val = els.first().attr("data-" + attr);
        return val.trim();
    }

    private String resolveUrl(String basePageUrl, String prefix, String relative) {
        if (relative.startsWith("//")) return "https:" + relative;
        if (relative.startsWith("http")) return relative;
        if (!prefix.isEmpty() && !prefix.endsWith("/")) prefix += "/";
        return prefix + (relative.startsWith("/") ? relative.substring(1) : relative);
    }

    private String getBaseUrl(String url) {
        try {
            var u = URI.create(url);
            return u.getScheme() + "://" + u.getHost();
        } catch (Exception e) {
            return url;
        }
    }

    private String getStr(JsonObject obj, String key) {
        return obj.has(key) && !obj.get(key).isJsonNull() && !obj.get(key).getAsString().isEmpty()
            ? obj.get(key).getAsString() : "";
    }

    private String getStrDefault(JsonObject obj, String key, String def) {
        String v = getStr(obj, key);
        return v.isEmpty() ? def : v;
    }
}
