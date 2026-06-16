package so.tita.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.Base64;

@Component
public class DatabaseInitializer implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(DatabaseInitializer.class);

    private final JdbcTemplate jdbcTemplate;

    public DatabaseInitializer(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Override
    public void run(String... args) throws Exception {
        jdbcTemplate.execute("""
            CREATE TABLE IF NOT EXISTS app_user (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                salt TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'user',
                token TEXT,
                token_expires_at TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """);
        try {
            jdbcTemplate.execute("CREATE INDEX IF NOT EXISTS idx_user_token ON app_user(token)");
        } catch (Exception ignored) {}

        jdbcTemplate.execute("""
            CREATE TABLE IF NOT EXISTS site_source (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                base_url TEXT UNIQUE NOT NULL,
                search_url TEXT,
                search_post_data TEXT,
                rule_result_list TEXT,
                rule_result_cover TEXT,
                result_cover_prefix TEXT,
                rule_result_link TEXT,
                result_link_prefix TEXT,
                rule_result_title TEXT,
                rule_detail_cover TEXT,
                rule_detail_cover_prefix TEXT,
                rule_detail_intro TEXT,
                rule_channel_groups TEXT,
                rule_ep_list TEXT,
                rule_ep_title TEXT,
                rule_ep_link TEXT,
                rule_ep_link_prefix TEXT,
                rule_index1_list TEXT,
                index1_title TEXT,
                rule_index2_list TEXT,
                index2_title TEXT,
                rule_index3_list TEXT,
                index3_title TEXT,
                rule_index4_list TEXT,
                index4_title TEXT,
                rule_index_link TEXT,
                index_link_prefix TEXT,
                rule_index_title TEXT,
                rule_index_cover TEXT,
                index_cover_prefix TEXT,
                rule_index_actor TEXT,
                web_index_url TEXT,
                user_agent TEXT,
                req_type TEXT DEFAULT 'get',
                req_charset TEXT DEFAULT 'utf-8',
                html_charset TEXT DEFAULT 'utf-8',
                serial_number INTEGER DEFAULT 1,
                is_disable INTEGER DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                source_type TEXT NOT NULL DEFAULT 'html',
                api_detail_url TEXT
            )
        """);

        jdbcTemplate.execute("""
            CREATE TABLE IF NOT EXISTS history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER DEFAULT NULL,
                title TEXT NOT NULL,
                cover TEXT,
                source_name TEXT,
                source_url TEXT,
                episode_title TEXT,
                play_url TEXT,
                play_position INTEGER DEFAULT 0,
                duration INTEGER DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """);

        jdbcTemplate.execute("""
            CREATE TABLE IF NOT EXISTS favorite (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER DEFAULT NULL,
                title TEXT NOT NULL,
                cover TEXT,
                source_name TEXT,
                detail_url TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(user_id, detail_url)
            )
        """);

        jdbcTemplate.execute("""
            CREATE TABLE IF NOT EXISTS live_channel (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                group_name TEXT NOT NULL,
                name TEXT NOT NULL,
                url TEXT NOT NULL,
                sort_order INTEGER DEFAULT 0
            )
        """);

        log.info("Database tables initialized successfully.");

        // Migration: add new columns for existing databases
        try {
            jdbcTemplate.execute("ALTER TABLE site_source ADD COLUMN source_type TEXT NOT NULL DEFAULT 'html'");
        } catch (Exception ignored) {}
        try {
            jdbcTemplate.execute("ALTER TABLE site_source ADD COLUMN api_detail_url TEXT");
        } catch (Exception ignored) {}
        try {
            jdbcTemplate.execute("ALTER TABLE site_source ADD COLUMN remote_config_url TEXT");
        } catch (Exception ignored) {}
        try {
            jdbcTemplate.execute("ALTER TABLE site_source ADD COLUMN backup_base_url TEXT");
        } catch (Exception ignored) {}

        // Remove deprecated source
        jdbcTemplate.update("DELETE FROM site_source WHERE base_url = ?", "https://cj.lzcaiji.com");

        // Update backup URLs for existing sources
        jdbcTemplate.update("UPDATE site_source SET backup_base_url = 'http://cj.ffzyapi.com' WHERE base_url = 'http://api.ffzyapi.com' AND (backup_base_url IS NULL OR backup_base_url = '')");
        jdbcTemplate.update("UPDATE site_source SET backup_base_url = 'https://dbzy.tv' WHERE base_url = 'https://caiji.dbzy5.com' AND (backup_base_url IS NULL OR backup_base_url = '')");
        jdbcTemplate.update("UPDATE site_source SET backup_base_url = 'https://dbzy.tv/api.php/provide/vod/from/dbm3u8/at/josn/' WHERE base_url = 'https://caiji.dbzy5.com/api.php/provide/vod/from/dbm3u8/at/josn/' AND (backup_base_url IS NULL OR backup_base_url = '')");

        // Seed preset sources
        seedPresetSources();

        // Seed live channels if empty
        seedLiveChannels();

        // Seed admin user
        seedAdminUser();

        // Migration: add user_id columns for existing databases
        try {
            jdbcTemplate.execute("ALTER TABLE history ADD COLUMN user_id INTEGER DEFAULT NULL");
        } catch (Exception ignored) {}
        try {
            jdbcTemplate.execute("ALTER TABLE favorite ADD COLUMN user_id INTEGER DEFAULT NULL");
        } catch (Exception ignored) {}
        try {
            jdbcTemplate.execute("ALTER TABLE app_user ADD COLUMN token_expires_at TIMESTAMP");
        } catch (Exception ignored) {}
        try {
            jdbcTemplate.execute("CREATE INDEX IF NOT EXISTS idx_user_token ON app_user(token)");
        } catch (Exception ignored) {}
    }

    private void seedPresetSources() {
        seedSource("https://cj.lziapi.com", "量子资源",
            "/api.php/provide/vod/at/josn/?ac=list&wd={search}",
            "/api.php/provide/vod/at/josn/?ac=detail&ids={id}",
            "https://cj.lzcaiji.com");
        // 量子M3U8资源 (from lzm3u8)
        seedSource("https://cj.lziapi.com/api.php/provide/vod/from/lzm3u8/at/josn/", "量子M3U8资源",
            "?ac=list&wd={search}",
            "?ac=detail&ids={id}",
            "https://cj.lzcaiji.com/api.php/provide/vod/from/lzm3u8/at/josn/");
        // 金鹰资源网
        seedSource("https://jyzyapi.com", "金鹰资源网",
            "/provide/vod/at/json/?ac=list&wd={search}",
            "/provide/vod/at/json/?ac=detail&ids={id}");
        // 非凡资源
        seedSource("http://api.ffzyapi.com", "非凡资源",
            "/api.php/provide/vod/at/json/?ac=list&wd={search}",
            "/api.php/provide/vod/at/json/?ac=detail&ids={id}",
            "http://cj.ffzyapi.com");
        // 豆瓣资源
        seedSource("https://caiji.dbzy5.com", "豆瓣资源",
            "/api.php/provide/vod/at/josn/?ac=list&wd={search}",
            "/api.php/provide/vod/at/josn/?ac=detail&ids={id}",
            "https://dbzy.tv");
        // 豆瓣M3U8资源
        seedSource("https://caiji.dbzy5.com/api.php/provide/vod/from/dbm3u8/at/josn/", "豆瓣M3U8资源",
            "?ac=list&wd={search}",
            "?ac=detail&ids={id}",
            "https://dbzy.tv/api.php/provide/vod/from/dbm3u8/at/josn/");
    }

    private void seedLiveChannels() {
        Integer count = jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM live_channel", Integer.class);
        if (count != null && count > 0) return;

        String[][] channels = {
            {"CCTV1", "http://69.30.245.50/live/cctv1.m3u8"},
            {"CCTV2", "http://69.30.245.50/live/cctv2.m3u8"},
            {"CCTV3", "http://69.30.245.50/live/cctv3.m3u8"},
            {"CCTV4", "http://69.30.245.50/live/cctv4.m3u8"},
            {"CCTV5", "http://69.30.245.50/live/cctv5.m3u8"},
            {"CCTV5+", "http://74.91.26.218:82/live/cctv5plus.m3u8"},
            {"CCTV6", "http://69.30.245.50/live/cctv6.m3u8"},
            {"CCTV7", "http://69.30.245.50/live/cctv7.m3u8"},
            {"CCTV8", "http://69.30.245.50/live/cctv8.m3u8"},
            {"CCTV9", "http://69.30.245.50/live/cctv9.m3u8"},
            {"CCTV10", "http://69.30.245.50/live/cctv10.m3u8"},
            {"CCTV11", "http://74.91.26.218:82/live/cctv11hd.m3u8"},
            {"CCTV12", "http://74.91.26.218:82/live/cctv12hd.m3u8"},
            {"CCTV13", "http://74.91.26.218:82/live/cctv13hd.m3u8"},
            {"CCTV14", "http://74.91.26.218:82/live/cctv14hd.m3u8"},
            {"CCTV15", "http://74.91.26.218:82/live/cctv15hd.m3u8"},
            {"CCTV16", "http://74.91.26.218:82/live/cctv16hd.m3u8"},
            {"CCTV17", "http://74.91.26.218:82/live/cctv17hd.m3u8"}
        };
        for (int i = 0; i < channels.length; i++) {
            jdbcTemplate.update(
                "INSERT INTO live_channel (group_name, name, url, sort_order) VALUES (?, ?, ?, ?)",
                "央视", channels[i][0], channels[i][1], i + 1);
        }
        log.info("Live channels seeded: {} channels.", channels.length);
    }

    private void seedAdminUser() {
        Integer count = jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM app_user WHERE username = 'admin'", Integer.class);
        if (count != null && count > 0) return;

        String salt = generateSalt();
        String hash = hashPassword("admin", salt);
        String token = java.util.UUID.randomUUID().toString();
        jdbcTemplate.update(
            "INSERT INTO app_user (username, password_hash, salt, role, token, token_expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            "admin", hash, salt, "admin", token,
            LocalDateTime.now().plusHours(TOKEN_EXPIRY_HOURS).toString(),
            LocalDateTime.now().toString());
        log.info("Admin user seeded. Default password: admin — please change it after first login.");
    }

    private static final long TOKEN_EXPIRY_HOURS = 720;

    private String hashPassword(String password, String salt) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            md.update(salt.getBytes());
            byte[] digest = md.digest(password.getBytes());
            return Base64.getEncoder().encodeToString(digest);
        } catch (Exception e) {
            throw new RuntimeException("Password hashing failed", e);
        }
    }

    private String generateSalt() {
        byte[] salt = new byte[16];
        new SecureRandom().nextBytes(salt);
        return Base64.getEncoder().encodeToString(salt);
    }

    private void seedSource(String baseUrl, String name, String searchUrl, String detailUrl) {
        seedSource(baseUrl, name, searchUrl, detailUrl, null);
    }

    private void seedSource(String baseUrl, String name, String searchUrl, String detailUrl, String backupBaseUrl) {
        Integer count = jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM site_source WHERE base_url = ?",
            Integer.class, baseUrl);
        if (count == null || count == 0) {
            jdbcTemplate.update("""
                INSERT INTO site_source
                (name, base_url, search_url, api_detail_url, source_type, backup_base_url,
                 serial_number, is_disable, user_agent, req_charset, html_charset)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
                name, baseUrl, searchUrl, detailUrl, "json_api", backupBaseUrl,
                0, 0,
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "utf-8", "utf-8"
            );
            log.info("Preset source '{}' seeded.", name);
        }
    }
}
