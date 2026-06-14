package so.tita;

import org.springframework.boot.SpringApplication;

import java.nio.file.Files;
import java.nio.file.Path;

/**
 * One-shot seeder for live channel data.
 * Run with: java -cp target/tita-h5-1.0.0.jar so.tita.SeedData
 */
public class SeedData {
    public static void main(String[] args) throws Exception {
        // Use Application as the Spring Boot source so it picks up all beans
        var ctx = SpringApplication.run(Application.class, args);

        Path liveListPath = Path.of("src/main/resources/static/LiveList.json");
        if (Files.exists(liveListPath)) {
            String json = Files.readString(liveListPath);
            var dataService = ctx.getBean(so.tita.service.DataService.class);
            dataService.saveLiveChannels(json);
            System.out.println("Live channels seeded successfully.");
        } else {
            System.out.println("LiveList.json not found, skipping live channel seeding.");
        }

        System.out.println("Seed data complete.");
        SpringApplication.exit(ctx, () -> 0);
    }
}
