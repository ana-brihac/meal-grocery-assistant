import Foundation

// -----------------------------------------------------------------------------
// The wire shape for meal plans is the Java record
// `com.yourname.mealassistant.mealplan.dto.MealPlanResponse` (NOT the MealPlan /
// MealPlanSlot entities). Returned by:
//   POST /api/mealplan/generate                         -> MealPlanResponse (201)
//   GET  /api/mealplan                                  -> [MealPlanResponse]  (newest first)
//   GET  /api/mealplan/{id}                             -> MealPlanResponse
//   POST /api/mealplan/{id}/slots/{slotId}/replace      -> MealPlanResponse
//   POST /api/mealplan/{id}/select                      -> MealPlanResponse
//
// Java record:
//   MealPlanResponse(Long planId, String status, LocalDate weekStartDate,
//     Long sourcePlanId, Targets targets, List<PlannedSlot> slots,
//     BigDecimal totalEstimatedCost, boolean costIncomplete,
//     boolean nutritionIncomplete, List<String> warnings)
//   Targets(Double dailyCalorieTarget, Double dailyProteinTarget,
//     Double dailyFiberTarget, BigDecimal weeklyBudget)
//   PlannedSlot(Long slotId, LocalDate date, String mealType, Long recipeId,
//     String recipeName, Double servings, Double calorieContribution,
//     Double proteinContribution, Double fiberContribution,
//     BigDecimal costContribution, boolean costComplete, boolean nutritionComplete)
//
// S1 decisions applied: BigDecimal -> Decimal; LocalDate -> Date (client's
// yyyy-MM-dd strategy).
//
// Notes carried from the backend:
//  - `status` is a plain string: "DRAFT" or "SELECTED".
//  - `sourcePlanId` is non-null only on plans created by cloning (select-for-week).
//  - `warnings` is NOT persisted: it's populated only by generate / replaceSlot /
//    selectForWeek (the run that just happened); GET history/detail return [].
//  - `costIncomplete` / `nutritionIncomplete` (and per-slot `costComplete` /
//    `nutritionComplete`) are true when a figure is partial.
//  - group `slots` by `date` for the per-day roll-up against `targets`.
// -----------------------------------------------------------------------------
struct MealPlanResponse: Codable, Identifiable {
    let planId: Int
    let status: String?
    let weekStartDate: Date?
    let sourcePlanId: Int?
    let targets: Targets
    let slots: [PlannedSlot]
    let totalEstimatedCost: Decimal?
    let costIncomplete: Bool
    let nutritionIncomplete: Bool
    let warnings: [String]

    var id: Int { planId }

    struct Targets: Codable {
        let dailyCalorieTarget: Double?
        let dailyProteinTarget: Double?
        let dailyFiberTarget: Double?
        let weeklyBudget: Decimal?
    }

    struct PlannedSlot: Codable, Identifiable {
        let slotId: Int
        let date: Date
        let mealType: String?
        let recipeId: Int?
        let recipeName: String?
        let servings: Double?
        let calorieContribution: Double?
        let proteinContribution: Double?
        let fiberContribution: Double?
        let costContribution: Decimal?
        let costComplete: Bool
        let nutritionComplete: Bool

        var id: Int { slotId }
    }
}

// -----------------------------------------------------------------------------
// Request bodies
// -----------------------------------------------------------------------------

// POST /api/mealplan/generate — Java record
//   MealPlanRequest(LocalDate weekStartDate, Integer days,
//     List<String> mealTypes, Double servingsPerMeal)
// Only `weekStartDate` is required; the rest are optional and default server-side
// to 7 days / [BREAKFAST, LUNCH, DINNER] / 1.0 serving. The request never carries
// calorie/protein/fiber/budget — those always come from the stored UserPreference.
// `weekStartDate` encodes as `yyyy-MM-dd` (client's encoder).
struct MealPlanRequest: Codable {
    let weekStartDate: Date
    let days: Int?
    let mealTypes: [String]?
    let servingsPerMeal: Double?
}

// POST /api/mealplan/{planId}/select — Java record `SelectPlanRequest(LocalDate weekStartDate)`.
// Clones the source plan into a new SELECTED plan for that week, re-checked
// against current targets. `weekStartDate` encodes as `yyyy-MM-dd`.
struct SelectPlanRequest: Codable {
    let weekStartDate: Date
}

// POST /api/mealplan/{planId}/slots/{slotId}/replace — Java record
//   `SlotReplacementRequest(List<Long> excludeRecipeIds)`.
// Optional body (the endpoint takes @RequestBody(required = false)); carries only
// "don't suggest these recipe ids again". A swap keeps the slot's existing servings.
struct SlotReplacementRequest: Codable {
    let excludeRecipeIds: [Int]?
}

// -----------------------------------------------------------------------------
// Java entities `MealPlan` (@Table "meal_plan") and `MealPlanSlot`
// (@Table "meal_plan_slot") are the persistence shapes only — not returned by
// any endpoint (everything goes through MealPlanResponse above). Reference:
//   MealPlan: id, weekStartDate, status, sourcePlanId,
//     calorieTargetSnapshot, proteinTargetSnapshot, fiberTargetSnapshot,
//     weeklyBudgetSnapshot, createdAt
//   MealPlanSlot: id, mealPlanId, slotDate, mealType, recipeId, servings,
//     estimatedCalories, estimatedProtein, estimatedFiber, estimatedCost,
//     costComplete, nutritionComplete
// -----------------------------------------------------------------------------
