import type { IsoDate, Money } from './common'

/**
 * The wire shape for meal plans is Java record
 * `com.yourname.mealassistant.mealplan.dto.MealPlanResponse` — NOT the MealPlan /
 * MealPlanSlot entities. Returned by:
 *   POST /api/mealplan/generate                    -> 201
 *   GET  /api/mealplan                             -> newest first
 *   GET  /api/mealplan/{id}
 *   POST /api/mealplan/{id}/slots/{slotId}/replace
 *   POST /api/mealplan/{id}/select
 *
 * Notes carried from the backend:
 *  - `status` is a plain string: "DRAFT" or "SELECTED".
 *  - `sourcePlanId` is non-null only on plans created by cloning (select-for-week).
 *  - `warnings` is NOT persisted. Only generate / replaceSlot / selectForWeek
 *    populate it, from the run that just happened; GET history and GET detail
 *    always return []. So a plan fetched from history looks warning-free even
 *    when it was generated with warnings.
 *  - `costIncomplete` / `nutritionIncomplete` (and the per-slot `costComplete` /
 *    `nutritionComplete`) mark a figure as partial, not wrong.
 *  - Group `slots` by `date` for the per-day roll-up against `targets`.
 */
export interface MealPlanResponse {
  planId: number
  status: string | null
  weekStartDate: IsoDate | null
  sourcePlanId: number | null
  targets: MealPlanTargets
  slots: PlannedSlot[]
  totalEstimatedCost: Money | null
  costIncomplete: boolean
  nutritionIncomplete: boolean
  warnings: string[]
}

/**
 * Snapshot of the UserPreference targets at generation time, so plan history
 * stays meaningful after preferences change.
 *
 * These are the "dailyCalorieTarget" style key names — distinct from the
 * "calories"/"protein"/"fiber" names on UserPreference itself (see preferences.ts).
 */
export interface MealPlanTargets {
  dailyCalorieTarget: number | null
  dailyProteinTarget: number | null
  dailyFiberTarget: number | null
  weeklyBudget: Money | null
}

export interface PlannedSlot {
  slotId: number
  date: IsoDate
  mealType: string | null
  recipeId: number | null
  recipeName: string | null
  servings: number | null
  calorieContribution: number | null
  proteinContribution: number | null
  fiberContribution: number | null
  costContribution: Money | null
  costComplete: boolean
  nutritionComplete: boolean
}

/**
 * POST /api/mealplan/generate — Java `MealPlanRequest`.
 *
 * Only `weekStartDate` is required. Server-side defaults are 7 days and
 * [BREAKFAST, LUNCH, DINNER, TREAT] at 1.0 serving. The request never carries
 * calorie/protein/fiber/budget — those always come from the stored UserPreference.
 *
 * Layout is either uniform (`days` + `mealTypes`) or per-day (`dayPlans`); when
 * `dayPlans` is present it wins over both flat fields. Meal names are
 * case-insensitive. The server returns 400 for a dayPlans entry with a null or
 * negative `dayIndex`, a duplicate `dayIndex`, or an empty `meals` list.
 */
export interface MealPlanRequest {
  weekStartDate: IsoDate
  days?: number | null
  mealTypes?: string[] | null
  servingsPerMeal?: number | null
  dayPlans?: DayPlan[] | null
}

/** One day of a per-day layout. `dayIndex` is 0-based from weekStartDate. */
export interface DayPlan {
  dayIndex: number
  meals: string[]
}

/**
 * POST /api/mealplan/{planId}/select — clones the source plan into a new
 * SELECTED plan for that week, re-checked against the *current* targets.
 */
export interface SelectPlanRequest {
  weekStartDate: IsoDate
}

/**
 * POST /api/mealplan/{planId}/slots/{slotId}/replace — optional body (the
 * endpoint takes @RequestBody(required = false)). Carries only "don't suggest
 * these recipe ids again"; a swap keeps the slot's existing servings.
 */
export interface SlotReplacementRequest {
  excludeRecipeIds?: number[] | null
}

/** The default meal types the optimizer fills when the request omits them. */
export const DEFAULT_MEAL_TYPES = ['BREAKFAST', 'LUNCH', 'DINNER', 'TREAT'] as const
