package com.yourname.mealassistant.mealplan.optimizer;

import com.yourname.mealassistant.recipe.Recipe;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

// The single constraint engine for meal planning. RecipeRankingService stays purely structural;
// all budget/calorie/protein/fiber logic lives here. Given a pool of candidate recipes — each
// already annotated with serving-scaled nutrition and an estimated cost — it fills a plan's
// slots, and also handles single-slot replacement for "swap Friday lunch".
//
// Algorithm (Decided): WEIGHTED SCORE + CUTOFF, greedy slot-by-slot.
//   - "cutoff": a candidate is rejected outright if adding it would break a hard limit —
//     overshoot the day's calorie band, or push cost-complete spend over the weekly budget.
//   - "score": among the survivors, pick the one that best moves the running per-day totals
//     toward the targets, with a small penalty for cost. Weights are the W_* constants below.
//   - When no candidate survives the cutoff, the least-bad one is taken and a warning is added
//     (Decided: closest-fit + warning, never a hard failure).
//
// Constraint rules (Decided):
//   - calories: each DAY's meals must SUM to within +/-100 kcal of the day's target, where the
//     day's target = the daily target scaled by the sum of its present meals' MEAL_CALORIE_FRACTION
//     (a full day of BREAKFAST/LUNCH/DINNER/TREAT scales by 1.0; skipping a meal scales it down).
//     Individual meals aim for their profile share (light breakfast, bigger dinner).
//   - protein & fiber: each day should reach at least MIN_MACRO_FRACTION of the day's (same
//     scaled) target (floors, not bands); falling short produces a warning, not a rejection.
//   - budget: weekly, across the whole plan; only cost-complete candidates count toward it.
//   - a nutrition-incomplete or cost-incomplete candidate is still eligible — its partial
//     figures are used and the slot/plan is flagged downstream.
//   - "TREAT": an ordinary slot for the day's calorie band and macro floors, but its recipe
//     must come in under TREAT_MAX_CALORIES. Treat columns are filled first so the light
//     recipes aren't consumed by the main meals.
//   - the grid may be SPARSE: a given day can omit some meal types (see PlanLayout). A batch
//     never spans a day that omits the meal.
//
// The W_* weights, MIN_MACRO_FRACTION and TREAT_MAX_CALORIES are deliberately simple constants
// — tune them here; they are not exposed as configuration.
@Service
public class MealPlanOptimizer {

    public static final double CALORIE_TOLERANCE_KCAL = 100.0;
    public static final double MIN_MACRO_FRACTION = 0.90;

    // A "healthy treat" must be light: a candidate over this many kcal is not eligible for a
    // TREAT slot. Promote to UserPreference if it ever needs to be per-user.
    public static final double TREAT_MAX_CALORIES = 200.0;
    public static final String MEAL_TYPE_TREAT = "TREAT";

    // Reference split of the daily calorie target across meal types (B : TREAT : L : D =
    // 300 : 100 : 600 : 600, normalised to sum to 1.0). A day's calorie / protein / fiber targets
    // are the daily targets times the SUM of its present meals' fractions — so a full day
    // (all four) is unchanged, and a day that skips a meal is judged against a proportionally
    // smaller target instead of always tripping a "below band" warning. A meal type not listed
    // here contributes UNLISTED_MEAL_FRACTION. Also drives the per-slot even-share the scorer
    // nudges toward. Tune here; not exposed as configuration.
    private static final Map<String, Double> MEAL_CALORIE_FRACTION = Map.of(
            "BREAKFAST", 0.1875,
            "LUNCH", 0.375,
            "DINNER", 0.375,
            MEAL_TYPE_TREAT, 0.0625);
    private static final double UNLISTED_MEAL_FRACTION = 0.25;

    // Fraction of the daily calorie target this meal type is expected to carry.
    public static double mealCalorieFraction(String mealType) {
        return MEAL_CALORIE_FRACTION.getOrDefault(
                mealType == null ? "" : mealType.toUpperCase(Locale.ROOT), UNLISTED_MEAL_FRACTION);
    }

    // Fraction of the daily targets a day carries, given the meals it actually includes.
    // All four default meals -> 1.0. Empty -> 1.0 (defensive).
    public static double dayCalorieFraction(List<String> dayMeals) {
        double f = 0;
        for (String m : dayMeals) f += mealCalorieFraction(m);
        return f <= 0 ? 1.0 : f;
    }

    // Relative weights in the per-candidate score (all terms are normalised to ~0..1 so the
    // weights are the whole story): calorie fit dominates, macros matter less, cost is a nudge.
    static final double W_CALORIE = 1.0;
    static final double W_PROTEIN = 0.4;
    static final double W_FIBER = 0.4;
    static final double W_COST = 0.3;

    // Fill every slot in `layout` from `candidates`. A recipe is used for one contiguous run of
    // slots: normally just one, but up to layout.maxBatchSize() CONSECUTIVE slots of the SAME
    // meal type when meal-prep batching is on (Decided: "cook once, eat 2-3 times"). Meal types
    // are filled one at a time across all days so a batch forward-fills into days whose earlier
    // meals are already fixed. TREAT columns are filled before the rest so the light-recipe pool
    // isn't exhausted by the main meals. The grid may be sparse — a day can omit some meal types
    // (PlanLayout.mealTypesByDay); those cells are skipped and a batch never spans them.
    public PlanResult selectPlan(List<RecipeCandidate> candidates, PlanConstraints constraints, PlanLayout layout) {
        List<LocalDate> dates = layout.dates();
        List<List<String>> mealsByDay = layout.mealTypesByDay();
        int nDays = dates.size();

        // Column layout = the ordered union of meal types across all days, TREAT first; `present`
        // marks which (day, meal) cells actually exist.
        List<String> mealTypes = new ArrayList<>();
        for (List<String> dayMeals : mealsByDay) {
            for (String mt : dayMeals) {
                if (isTreat(mt) && !mealTypes.contains(mt)) mealTypes.add(mt);
            }
        }
        for (List<String> dayMeals : mealsByDay) {
            for (String mt : dayMeals) {
                if (!isTreat(mt) && !mealTypes.contains(mt)) mealTypes.add(mt);
            }
        }
        int nMeals = mealTypes.size();
        boolean[][] present = new boolean[nDays][nMeals];
        for (int d = 0; d < nDays; d++) {
            for (int m = 0; m < nMeals; m++) {
                present[d][m] = mealsByDay.get(d).contains(mealTypes.get(m));
            }
        }

        int maxBatch = Math.max(1, layout.maxBatchSize() == null ? 1 : layout.maxBatchSize());
        BigDecimal budget = constraints.weeklyBudget();

        // per-day calorie ceiling, scaled to the meals that day actually has
        double[] dayCalorieCeil = new double[nDays];
        for (int d = 0; d < nDays; d++) {
            dayCalorieCeil[d] = safe(constraints.dailyCalorieTarget()) * dayCalorieFraction(mealsByDay.get(d))
                    + CALORIE_TOLERANCE_KCAL;
        }

        RecipeCandidate[][] grid = new RecipeCandidate[nDays][nMeals];
        Set<Long> used = new HashSet<>();
        List<String> warnings = new ArrayList<>();
        BigDecimal spent = BigDecimal.ZERO;

        for (int m = 0; m < nMeals; m++) {
            boolean treatColumn = isTreat(mealTypes.get(m));
            for (int d = 0; d < nDays; d++) {
                if (!present[d][m] || grid[d][m] != null) continue; // absent, or filled by a batch

                // per-slot even share, from the calorie profile: breakfast aims low, dinner high
                double mealFraction = mealCalorieFraction(mealTypes.get(m));
                double perSlotCalories = safe(constraints.dailyCalorieTarget()) * mealFraction;
                double perSlotProtein = safe(constraints.dailyProteinTarget()) * mealFraction;
                double perSlotFiber = safe(constraints.dailyFiberTarget()) * mealFraction;

                double calorieCeil = dayCalorieCeil[d] - committedCalories(grid, d, m);

                RecipeCandidate pick = null;
                double bestScore = Double.MAX_VALUE;
                RecipeCandidate fallback = null;
                double fallbackScore = Double.MAX_VALUE;

                for (RecipeCandidate c : candidates) {
                    if (used.contains(c.recipe().getId())) continue;
                    if (treatColumn && safe(c.estimatedCalories()) > TREAT_MAX_CALORIES) continue;

                    double score = score(c, perSlotCalories, perSlotProtein, perSlotFiber, budget);
                    if (score < fallbackScore) {
                        fallbackScore = score;
                        fallback = c;
                    }

                    boolean overCalories = safe(c.estimatedCalories()) > calorieCeil;
                    boolean overBudget = c.costComplete() && budget != null
                            && spent.add(nz(c.estimatedCost())).compareTo(budget) > 0;
                    if (overCalories || overBudget) continue;

                    if (score < bestScore) {
                        bestScore = score;
                        pick = c;
                    }
                }

                if (pick == null) pick = fallback;
                if (pick == null) {
                    warnings.add("No recipes left to fill " + mealTypes.get(m) + " on " + dates.get(d) + ".");
                    continue;
                }

                // assign here, then batch forward across consecutive same-meal-type days that
                // still have this meal and fit their own calorie ceiling
                int batched = 0;
                for (int k = 0; k < maxBatch && d + k < nDays; k++) {
                    if (!present[d + k][m] || grid[d + k][m] != null) break;
                    // the chosen pick always takes its own slot (k == 0) — even a least-bad
                    // fallback that overshoots (closest-fit + warning, never a dropped slot);
                    // only the forward batch-fill (k > 0) still has to fit the day's ceiling.
                    if (k > 0
                            && safe(pick.estimatedCalories()) > dayCalorieCeil[d + k] - committedCalories(grid, d + k, m)) {
                        break;
                    }
                    grid[d + k][m] = pick;
                    batched++;
                }
                used.add(pick.recipe().getId());
                if (pick.costComplete()) {
                    // budget cutoff above only counted one serving; a batch's extra servings can
                    // nudge past budget -> caught by the plan-level warning below.
                    spent = spent.add(nz(pick.estimatedCost()).multiply(BigDecimal.valueOf(batched)));
                }
            }
        }

        List<SlotAssignment> assignments = new ArrayList<>();
        for (int d = 0; d < nDays; d++) {
            double dayCalories = 0, dayProtein = 0, dayFiber = 0;
            for (int m = 0; m < nMeals; m++) {
                RecipeCandidate c = grid[d][m];
                if (c == null) continue;
                assignments.add(new SlotAssignment(dates.get(d), mealTypes.get(m), c));
                dayCalories += safe(c.estimatedCalories());
                dayProtein += safe(c.estimatedProtein());
                dayFiber += safe(c.estimatedFiber());
            }
            addDayWarnings(warnings, dates.get(d), constraints, dayCalorieFraction(mealsByDay.get(d)),
                    dayCalories, dayProtein, dayFiber);
        }

        if (budget != null && spent.compareTo(budget) > 0) {
            warnings.add("Plan cost (" + spent + ") exceeds the weekly budget (" + budget + ").");
        }
        return new PlanResult(assignments, warnings);
    }

    private static boolean isTreat(String mealType) {
        return MEAL_TYPE_TREAT.equalsIgnoreCase(mealType);
    }

    // Calories already committed on `day` by meal types other than `exceptMealType`.
    private double committedCalories(RecipeCandidate[][] grid, int day, int exceptMealType) {
        double sum = 0;
        for (int m = 0; m < grid[day].length; m++) {
            if (m == exceptMealType) continue;
            RecipeCandidate c = grid[day][m];
            if (c != null) sum += safe(c.estimatedCalories());
        }
        return sum;
    }

    // Pick a replacement for one slot given the room left by the slots that stay put.
    // Decided: if nothing fits the room / budget, return the closest candidate + a warning.
    public SlotResult selectReplacement(List<RecipeCandidate> candidates, SlotConstraints remaining) {
        List<RecipeCandidate> pool = candidates.stream()
                .filter(c -> remaining.excludeRecipeIds() == null
                        || !remaining.excludeRecipeIds().contains(c.recipe().getId()))
                .toList();
        if (pool.isEmpty()) {
            throw new IllegalStateException("No candidate recipes available for slot replacement.");
        }

        double low = safe(remaining.calorieRoomLow());
        double high = safe(remaining.calorieRoomHigh());
        double mid = (low + high) / 2.0;

        RecipeCandidate best = null;
        double bestDist = Double.MAX_VALUE;
        RecipeCandidate closest = null;
        double closestDist = Double.MAX_VALUE;

        for (RecipeCandidate c : pool) {
            double cal = safe(c.estimatedCalories());
            double dist = Math.abs(cal - mid);
            if (dist < closestDist) {
                closestDist = dist;
                closest = c;
            }

            boolean inRoom = cal >= low && cal <= high;
            boolean withinBudget = !c.costComplete() || remaining.remainingWeeklyBudget() == null
                    || nz(c.estimatedCost()).compareTo(remaining.remainingWeeklyBudget()) <= 0;
            if (inRoom && withinBudget && dist < bestDist) {
                bestDist = dist;
                best = c;
            }
        }

        List<String> warnings = new ArrayList<>();
        if (best == null) {
            best = closest;
            warnings.add("No replacement fits the remaining calorie room / budget for this slot; picked the closest.");
        }
        return new SlotResult(best, warnings);
    }

    // --- scoring ---

    private double score(RecipeCandidate c, double perSlotCalories, double perSlotProtein,
                         double perSlotFiber, BigDecimal weeklyBudget) {
        double calTerm = perSlotCalories <= 0 ? 0
                : Math.abs(safe(c.estimatedCalories()) - perSlotCalories) / perSlotCalories;
        double proteinTerm = shortfallFraction(perSlotProtein, safe(c.estimatedProtein()));
        double fiberTerm = shortfallFraction(perSlotFiber, safe(c.estimatedFiber()));
        double costTerm = (weeklyBudget == null || weeklyBudget.signum() <= 0 || !c.costComplete())
                ? 0
                : nz(c.estimatedCost()).doubleValue() / weeklyBudget.doubleValue();

        return W_CALORIE * calTerm + W_PROTEIN * proteinTerm + W_FIBER * fiberTerm + W_COST * costTerm;
    }

    // Only penalises being UNDER the target (protein/fiber are floors).
    private static double shortfallFraction(double target, double value) {
        if (target <= 0) return 0;
        return Math.max(0, target - value) / target;
    }

    // `dayFraction` scales the daily targets down to the meals this day actually has (see
    // MEAL_CALORIE_FRACTION) — a day that skips a meal is judged against a smaller target, not
    // the full one.
    private void addDayWarnings(List<String> warnings, LocalDate date, PlanConstraints constraints,
                                double dayFraction, double dayCalories, double dayProtein, double dayFiber) {
        double calTarget = safe(constraints.dailyCalorieTarget()) * dayFraction;
        if (calTarget > 0) {
            if (dayCalories < calTarget - CALORIE_TOLERANCE_KCAL) {
                warnings.add(date + ": " + Math.round(dayCalories) + " kcal is below the calorie band.");
            } else if (dayCalories > calTarget + CALORIE_TOLERANCE_KCAL) {
                warnings.add(date + ": " + Math.round(dayCalories) + " kcal is above the calorie band.");
            }
        }
        double proteinTarget = safe(constraints.dailyProteinTarget()) * dayFraction;
        if (proteinTarget > 0 && dayProtein < MIN_MACRO_FRACTION * proteinTarget) {
            warnings.add(date + ": protein " + Math.round(dayProtein) + " g is below target.");
        }
        double fiberTarget = safe(constraints.dailyFiberTarget()) * dayFraction;
        if (fiberTarget > 0 && dayFiber < MIN_MACRO_FRACTION * fiberTarget) {
            warnings.add(date + ": fiber " + Math.round(dayFiber) + " g is below target.");
        }
    }

    private static double safe(Double d) {
        return d == null ? 0.0 : d;
    }

    private static BigDecimal nz(BigDecimal b) {
        return b == null ? BigDecimal.ZERO : b;
    }

    // --- value types ---

    // A recipe plus what the optimizer needs that Recipe doesn't hold: serving-scaled nutrition
    // and estimated cost. costComplete / nutritionComplete are false when the respective figure
    // is partial (some ingredient had no price / no macros) — such candidates are still eligible.
    public record RecipeCandidate(
            Recipe recipe,
            Double estimatedCalories,
            Double estimatedProtein,
            Double estimatedFiber,
            BigDecimal estimatedCost,
            boolean costComplete,
            boolean nutritionComplete) {
    }

    // The four targets, snapshot from UserPreference by MealPlanService.
    public record PlanConstraints(
            Double dailyCalorieTarget,
            Double dailyProteinTarget,
            Double dailyFiberTarget,
            BigDecimal weeklyBudget) {
    }

    // The slot grid to fill. `dates` are the concrete days (weekStartDate + dayIndex).
    // `mealTypesByDay` is parallel to `dates`: entry i is day i's meal types, e.g.
    // ["BREAKFAST","LUNCH","DINNER","TREAT"] — a day may omit some. servingsPerMeal is
    // informational here (candidates are already serving-scaled by MealPlanService); maxBatchSize
    // is UserPreference.mealPrepBatchSize (1 = no batching; a batch never spans a day that omits
    // the meal).
    public record PlanLayout(List<LocalDate> dates, List<List<String>> mealTypesByDay,
                             Double servingsPerMeal, Integer maxBatchSize) {
    }

    // Room left for one slot by the slots that stay put (see MealPlanService.replaceSlot):
    // the calorie window is [dailyTarget +/- tolerance] minus the other same-day slots'
    // calories; remainingWeeklyBudget is the snapshot budget minus the other slots' cost.
    public record SlotConstraints(
            Double calorieRoomLow,
            Double calorieRoomHigh,
            BigDecimal remainingWeeklyBudget,
            List<Long> excludeRecipeIds) {
    }

    public record SlotAssignment(LocalDate date, String mealType, RecipeCandidate candidate) {
    }

    public record PlanResult(List<SlotAssignment> assignments, List<String> warnings) {
    }

    public record SlotResult(RecipeCandidate chosen, List<String> warnings) {
    }
}
