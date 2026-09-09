import Foundation

// Mirrors the Java entity `com.yourname.mealassistant.preference.UserPreference`
// (@Table "user_preference"). Single-row table (always id = 1). Used as BOTH the
// response and the request body for:
//   GET /api/preferences  -> UserPreference   (falls back to defaults if no row:
//                                              2000 cal / 100g protein / 30g fiber /
//                                              100 budget / batch size 1)
//   PUT /api/preferences  (UserPreference body) -> UserPreference
//
// IMPORTANT — the JSON keys are the Jackson *getter* names, which DIFFER from the
// DB column names:
//   getId()                -> "id"                (column: id)
//   getCalories()          -> "calories"          (column: daily_calorie_target)
//   getProtein()           -> "protein"           (column: daily_protein_target)
//   getFiber()             -> "fiber"             (column: daily_fiber_target)
//   getWeeklyBudget()      -> "weeklyBudget"      (column: weekly_budget)
//   getMealPrepBatchSize() -> "mealPrepBatchSize" (column: meal_prep_batch_size)
// (Do NOT use the "dailyCalorieTarget" style names here; those appear only in
//  MealPlanResponse's Targets record, see MealPlan.swift.)
//
// Java types: calories/protein/fiber = Double; weeklyBudget = BigDecimal ->
//   Decimal (S1); mealPrepBatchSize = Integer; id = Long.
//
// Behaviour note for PUT: a body that omits `mealPrepBatchSize` leaves the stored
// value alone (server-side). Decide in the view model whether to omit it or send
// the current value.

struct UserPreference: Codable {
    let id: Int?
    let calories: Double?
    let protein: Double?
    let fiber: Double?
    let weeklyBudget: Decimal?
    let mealPrepBatchSize: Int?
}
