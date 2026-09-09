import Foundation

// Mirrors the Java entity `com.yourname.mealassistant.nutrition.NutritionLog`
// (@Table "nutrition_log").
//
// NOTE: no endpoint returns a NutritionLog row directly (POST /api/nutrition/log
// and /log-recipe both return 201 + empty body). The read side is the summary /
// calendar DTOs below. This entity model is here for completeness.
//
// Java field/column reference:
//   Long           id
//   Long           userId          (@Column "user_id", nullable — null for /log-recipe rows)
//   String         itemName        (@Column "item_name", stored normalized)
//   Double         quantityGrams   (@Column "quantity_grams")
//   LocalDateTime  loggedAt        (@Column "logged_at")   -- timestamp, kept as String (S1)
//   Long           recipeId        (@Column "recipe_id", nullable — set only by logRecipe)

struct NutritionLog: Codable, Identifiable {
    let id: Int
    let userId: Int?
    let itemName: String?
    let quantityGrams: Double?
    let loggedAt: String?          // Java LocalDateTime timestamp — kept as String
    let recipeId: Int?
}

// -----------------------------------------------------------------------------
// Request bodies
// -----------------------------------------------------------------------------

// POST /api/nutrition/log — Java `LogMealRequest`:
//   Long userId, String itemName, Double quantityGrams
struct LogMealRequest: Codable {
    let userId: Int
    let itemName: String
    let quantityGrams: Double
}

// POST /api/nutrition/log-recipe — Java `LogRecipeRequest`:
//   Long recipeId, Double servings
struct LogRecipeRequest: Codable {
    let recipeId: Int
    let servings: Double
}

// -----------------------------------------------------------------------------
// Read-side DTOs
// -----------------------------------------------------------------------------

// GET /api/nutrition/summary?userId&from&to  (from/to = LocalDateTime, e.g. 2026-08-01T00:00:00)
// Java `com.yourname.mealassistant.nutrition.dto.NutritionSummaryResponse` (getter-named keys):
//   Double totalCalories, totalProtein, totalCarbs, totalFats, totalFibers   (default 0.0)
struct NutritionSummaryResponse: Codable {
    let totalCalories: Double
    let totalProtein: Double
    let totalCarbs: Double
    let totalFats: Double
    let totalFibers: Double
}

// GET /api/nutrition/calendar?start&end  (LocalDate; NO userId — server sums across all users)
// Java record `DailyNutritionSummary(LocalDate date, Double totalCalories,
//   Double totalProtein, Double totalFiber, List<LoggedMealEntry> entries)`.
// One entry per calendar day in range; zero-log days come back as zero totals + empty `entries`.
struct DailyNutritionSummary: Codable, Identifiable {
    let date: Date                 // Java LocalDate, decoded via the client's yyyy-MM-dd strategy
    let totalCalories: Double?
    let totalProtein: Double?
    let totalFiber: Double?
    let entries: [LoggedMealEntry]

    // `date` is unique per response, so it's the id (used by ForEach in the calendar view).
    var id: Date { date }
}

// Java record `LoggedMealEntry(String itemName, Double quantityGrams, Double calories,
//   Double protein, Double fiber, Long recipeId, String recipeName)`.
// recipeId / recipeName are null for manually-logged entries, set for recipe-sourced ones.
struct LoggedMealEntry: Codable {
    let itemName: String?
    let quantityGrams: Double?
    let calories: Double?
    let protein: Double?
    let fiber: Double?
    let recipeId: Int?
    let recipeName: String?
}
