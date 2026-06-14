package so.tita.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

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
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """);

        jdbcTemplate.execute("""
            CREATE TABLE IF NOT EXISTS history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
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
                title TEXT NOT NULL,
                cover TEXT,
                source_name TEXT,
                detail_url TEXT UNIQUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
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
    }
}
