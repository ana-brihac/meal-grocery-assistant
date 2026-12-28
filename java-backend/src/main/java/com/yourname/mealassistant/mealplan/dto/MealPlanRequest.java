package com.yourname.mealassistant.mealplan.dto;

import java.time.LocalDate;
import java.util.List;

// What to generate. A record, like RecipeSearchRequest.
//
// Two ways to describe the slot grid:
//   - flat form: `days` (a count from weekStartDate) + `mealTypes` (one list applied to EVERY
//     day). Both optional; defaults are 7 days and [BREAKFAST, LUNCH, DINNER, TREAT].
//   - per-day form: `dayPlans`, a list of {dayIndex, meals}. `dayIndex` is 0-based from
//     weekStartDate; `meals` is that day's meal types. Use it to skip a meal on one day
//     (a restaurant night) or to vary the layout day to day.
// When `dayPlans` is present it wins and `days` / `mealTypes` are ignored; when it is absent the
// flat form is expanded into the same per-day structure. See MealPlanService.buildLayout.
//
// Decided:
//   - weekStartDate is required; everything else is nullable and defaulted in MealPlanService.
//   - servingsPerMeal scales nutrition + cost (default 1.0).
//   - the request NEVER carries calorie/protein/fiber/budget overrides — those always come from
//     the stored UserPreference and are snapshot onto the plan.
//   - "TREAT" is an ordinary meal type for the calorie band + macro floors, but its recipe must
//     come in under MealPlanOptimizer.TREAT_MAX_CALORIES (a light, healthy treat).
public record MealPlanRequest(
        LocalDate weekStartDate,
        Integer days,
        List<String> mealTypes,
        Double servingsPerMeal,
        List<DayPlan> dayPlans) {

    // Back-compat: the flat form, without dayPlans.
    public MealPlanRequest(LocalDate weekStartDate, Integer days, List<String> mealTypes, Double servingsPerMeal) {
        this(weekStartDate, days, mealTypes, servingsPerMeal, null);
    }

    // One day's meals. dayIndex is 0-based from weekStartDate; meals is that day's meal types
    // (e.g. ["BREAKFAST", "LUNCH"] to skip dinner and the treat). Names are case-insensitive.
    public record DayPlan(Integer dayIndex, List<String> meals) {
    }
}
