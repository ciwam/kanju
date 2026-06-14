package so.tita;

import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import so.tita.service.DataService;

import java.nio.file.Files;
import java.nio.file.Path;

@SpringBootApplication
public class SeedData {
    public static void main(String[] args) {
        SpringApplication.run(SeedData.class, args);
    }

    @Bean
    CommandLineRunner seedLiveChannels(DataService dataService) {
        return args -> {
            Path liveListPath = Path.of("src/main/resources/static/LiveList.json");
            if (Files.exists(liveListPath)) {
                String json = Files.readString(liveListPath);
                dataService.saveLiveChannels(json);
                System.out.println("Live channels seeded successfully.");
            } else {
                System.out.println("LiveList.json not found, skipping live channel seeding.");
            }
            System.out.println("Seed data complete.");
        };
    }
}
