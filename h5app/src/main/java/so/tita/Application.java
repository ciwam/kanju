package so.tita;

import org.mybatis.spring.annotation.MapperScan;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.env.Environment;

import java.nio.file.Files;
import java.nio.file.Path;

@SpringBootApplication
@MapperScan("so.tita.mapper")
public class Application {

    private static final Logger log = LoggerFactory.getLogger(Application.class);

    public static void main(String[] args) throws Exception {
        // Ensure data directory exists before DataSource initialization
        Files.createDirectories(Path.of("data"));
        SpringApplication.run(Application.class, args);
    }

    @EventListener(ApplicationReadyEvent.class)
    public void onReady(ApplicationReadyEvent event) {
        Environment env = event.getApplicationContext().getEnvironment();
        String port = env.getProperty("server.port", "8899");
        log.info("""

                ============================================================
                Tita H5 API Server is running!
                Local:   http://localhost:{}
                Profile: {}
                ============================================================""",
                port,
                String.join(", ", env.getActiveProfiles()));
    }
}
