package com.yourname.mealassistant.common.client;

import com.yourname.mealassistant.common.client.dto.UsdaSearchResponse;
import com.yourname.mealassistant.common.exception.NutritionApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.core.publisher.Mono;

import java.time.Duration;

@Component
public class NutritionApiClient {
    
    private final WebClient webClient;

    @Value("${usda.api-key}")
    private String apiKey;

    public NutritionApiClient(WebClient webClient) {
        this.webClient = webClient;
    }

    /**
     * Characters USDA's search rejects outright with a 400.
     *
     * Its `query` parameter is parsed as a Lucene query string, so these are syntax, not text —
     * a lone `/` opens a regex, `(` opens a group, `:` introduces a field. Real ingredient names
     * hit this constantly: "chicken/turkey breast" and "canned chickpeas (cooked)" both 400,
     * while "chicken turkey breast" is fine.
     *
     * Note `-` is deliberately NOT here: it only means NOT at the start of a term, and hyphenated
     * food names ("half-and-half") are common and search correctly.
     */
    private static final java.util.regex.Pattern LUCENE_SYNTAX =
        java.util.regex.Pattern.compile("[/()\\[\\]{}:^\"~*?\\\\!|&+]");

    /**
     * Strip query syntax so a food name is searched as plain text.
     *
     * Only the outbound query is rewritten — the caller's name stays the cache key, so this does
     * not change how anything is stored.
     */
    static String sanitizeQuery(String foodName) {
        if (foodName == null) return null;
        String cleaned = LUCENE_SYNTAX.matcher(foodName).replaceAll(" ");
        return cleaned.replaceAll("\\s+", " ").trim();
    }

    public UsdaSearchResponse searchFoodByName(String foodName) {
        String query = sanitizeQuery(foodName);
        return webClient.get()
            .uri(uriBuilder -> uriBuilder
                .path("/foods/search")
                .queryParam("query", query)
                .queryParam("pageSize", 5)
                .queryParam("api_key", apiKey)
                .build())
            .retrieve()
            .onStatus(status -> status.isSameCodeAs(HttpStatus.TOO_MANY_REQUESTS), 
                response -> Mono.error(new NutritionApiException("USDA API Rate Limit Exceeded!")))
            .onStatus(status -> status.is5xxServerError(), 
                response -> Mono.error(new NutritionApiException("USDA API is currently unavailable.")))
            .bodyToMono(UsdaSearchResponse.class)
            .timeout(Duration.ofSeconds(5))
            .block();
    }
}
