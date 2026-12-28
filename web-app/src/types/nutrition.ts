import type { IsoDate, IsoDateTime } from './common'

/**
 * Java entity `com.yourname.mealassistant.nutrition.NutritionLog`
 * (@Table "nutrition_log").
 *
 * No endpoint returns a NutritionLog row directly — POST /api/nutrition/log and
 * /log-recipe both return 201 with an empty body. The read side is the summary /
 * calendar DTOs below. Kept for completeness.
 *
 * `userId` is null for /log-recipe rows (that endpoint takes no userId), which is
 * why those rows appear in the calendar but not the summary.
 */
export interface NutritionLog {
  id: number
  userId: number | null
  itemName: string | null
  quantityGrams: number | null
  loggedAt: IsoDateTime | null
  recipeId: number | null
}

/** POST /api/nutrition/log — Java `LogMealRequest`. */
export interface LogMealRequest {
  userId: number
  itemName: string
  quantityGrams: number
}

/**
 * POST /api/nutrition/log-recipe — Java `LogRecipeRequest`.
 * Writes one nutrition_log row *per recipe ingredient* (not one aggregate row),
 * each scaled by servings and tagged with the same recipeId.
 */
export interface LogRecipeRequest {
  recipeId: number
  servings: number
}

/**
 * GET /api/nutrition/summary?userId&from&to — from/to are LocalDateTime
 * ("2026-08-01T00:00:00"), not LocalDate.
 * Java `NutritionSummaryResponse` — all fields default to 0.0.
 */
export interface NutritionSummaryResponse {
  totalCalories: number
  totalProtein: number
  totalCarbs: number
  totalFats: number
  totalFibers: number
}

/**
 * GET /api/nutrition/calendar?start&end — LocalDate, and NOTE: no userId param,
 * so the server sums across all users (single-tenant in practice).
 * One entry per calendar day in range; days with no logs come back as zero
 * totals with an empty `entries` array rather than being omitted.
 */
export interface DailyNutritionSummary {
  date: IsoDate
  totalCalories: number | null
  totalProtein: number | null
  totalFiber: number | null
  entries: LoggedMealEntry[]
}

/**
 * Java record `LoggedMealEntry`. `recipeId` / `recipeName` are null for
 * manually-logged entries and set for recipe-sourced ones.
 */
export interface LoggedMealEntry {
  itemName: string | null
  quantityGrams: number | null
  calories: number | null
  protein: number | null
  fiber: number | null
  recipeId: number | null
  recipeName: string | null
}
