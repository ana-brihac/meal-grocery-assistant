package com.yourname.mealassistant.common.client;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * Covers query sanitisation only — the HTTP path needs a live USDA endpoint.
 *
 * These cases are not hypothetical: every string below is a real ingredient name from
 * recipes.csv that USDA answered 400 to, which aborted meal-plan generation entirely
 * before sanitisation existed.
 */
class NutritionApiClientTest {

    @Test
    @DisplayName("a slash between alternatives is stripped — USDA 400s on it as regex syntax")
    void stripsSlash() {
        assertEquals("chicken turkey breast",
                NutritionApiClient.sanitizeQuery("chicken/turkey breast"));
        assertEquals("bell pepper onion",
                NutritionApiClient.sanitizeQuery("bell pepper/onion"));
        assertEquals("sour cream mayonnaise",
                NutritionApiClient.sanitizeQuery("sour cream/mayonnaise"));
    }

    @Test
    @DisplayName("parentheses are stripped — USDA reads them as grouping")
    void stripsParentheses() {
        assertEquals("canned chickpeas cooked",
                NutritionApiClient.sanitizeQuery("canned chickpeas (cooked)"));
        assertEquals("ground meat turkey or beef",
                NutritionApiClient.sanitizeQuery("ground meat (turkey or beef)"));
    }

    @Test
    @DisplayName("every other Lucene metacharacter goes too")
    void stripsRemainingQuerySyntax() {
        assertEquals("cheese", NutritionApiClient.sanitizeQuery("cheese:"));
        assertEquals("cheese", NutritionApiClient.sanitizeQuery("[cheese]"));
        assertEquals("cheese", NutritionApiClient.sanitizeQuery("{cheese}"));
        assertEquals("cheese", NutritionApiClient.sanitizeQuery("\"cheese\""));
        assertEquals("cheese", NutritionApiClient.sanitizeQuery("cheese~"));
        assertEquals("cheese", NutritionApiClient.sanitizeQuery("cheese*"));
        assertEquals("cheese", NutritionApiClient.sanitizeQuery("cheese?"));
        // The boost operator goes, but its number is ordinary text and stays — "cheese 2" is a
        // perfectly valid plain-text query, so there is nothing to gain by stripping digits.
        assertEquals("cheese 2", NutritionApiClient.sanitizeQuery("cheese^2"));
        assertEquals("cheese", NutritionApiClient.sanitizeQuery("cheese\\"));
        assertEquals("cheese", NutritionApiClient.sanitizeQuery("!cheese"));
        assertEquals("brie cheese", NutritionApiClient.sanitizeQuery("brie && cheese"));
        assertEquals("brie cheese", NutritionApiClient.sanitizeQuery("brie || cheese"));
        assertEquals("brie cheese", NutritionApiClient.sanitizeQuery("brie + cheese"));
    }

    @Test
    @DisplayName("hyphens survive — '-' is only NOT at the start of a term, and food names use it")
    void keepsHyphens() {
        assertEquals("half-and-half", NutritionApiClient.sanitizeQuery("half-and-half"));
        assertEquals("sun-dried tomatoes", NutritionApiClient.sanitizeQuery("sun-dried tomatoes"));
    }

    @Test
    @DisplayName("an ordinary name is passed through untouched")
    void leavesPlainNamesAlone() {
        assertEquals("chicken breast", NutritionApiClient.sanitizeQuery("chicken breast"));
        assertEquals("banana", NutritionApiClient.sanitizeQuery("banana"));
    }

    @Test
    @DisplayName("whitespace left behind by stripping is collapsed, not doubled")
    void collapsesWhitespace() {
        assertEquals("a b", NutritionApiClient.sanitizeQuery("a / b"));
        assertEquals("a b", NutritionApiClient.sanitizeQuery("a  ()  b"));
        assertEquals("cheese", NutritionApiClient.sanitizeQuery("  (cheese)  "));
    }

    @Test
    @DisplayName("a name that is nothing but syntax collapses to empty, not to null")
    void allSyntaxBecomesEmpty() {
        assertEquals("", NutritionApiClient.sanitizeQuery("///"));
        assertEquals("", NutritionApiClient.sanitizeQuery("   "));
    }

    @Test
    @DisplayName("null in, null out")
    void handlesNull() {
        assertNull(NutritionApiClient.sanitizeQuery(null));
    }
}
