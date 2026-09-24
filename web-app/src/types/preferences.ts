import type { Money } from './common'

/**
 * Java entity `com.yourname.mealassistant.preference.UserPreference`
 * (@Table "user_preference"). Single-row table — the service always upserts id=1.
 * Used as BOTH the response and the request body:
 *   GET /api/preferences -> UserPreference  (falls back to 2000 cal / 100g protein /
 *                                            30g fiber / 100 budget / batch size 1)
 *   PUT /api/preferences (UserPreference)   -> UserPreference
 *
 * IMPORTANT — the JSON keys are Jackson *getter* names and DIFFER from the DB
 * column names:
 *   calories          <- daily_calorie_target
 *   protein           <- daily_protein_target
 *   fiber             <- daily_fiber_target
 *   weeklyBudget      <- weekly_budget
 *   mealPrepBatchSize <- meal_prep_batch_size
 * Do NOT use the "dailyCalorieTarget" style names here — those appear only in
 * MealPlanResponse.targets (see mealPlan.ts).
 *
 * PUT behaviour: a body that omits `mealPrepBatchSize` leaves the stored value
 * alone, so decide deliberately whether to send it.
 */
export interface UserPreference {
  id: number | null
  calories: number | null
  protein: number | null
  fiber: number | null
  weeklyBudget: Money | null
  mealPrepBatchSize: number | null
}
