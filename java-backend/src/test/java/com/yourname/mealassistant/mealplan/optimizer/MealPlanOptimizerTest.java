package com.yourname.mealassistant.mealplan.optimizer;

import com.yourname.mealassistant.recipe.Recipe;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

// Pure logic, no Spring — MealPlanOptimizer has no dependencies.
class MealPlanOptimizerTest {

    private final MealPlanOptimizer optimizer = new MealPlanOptimizer();

    private static final LocalDate DAY = LocalDate.of(2026, 9, 1);
    private static final List<String> BLD = List.of("BREAKFAST", "LUNCH", "DINNER");

    private static Recipe recipe(long id) {
        Recipe r = new Recipe();
        r.setId(id);
        r.setName("R" + id);
        return r;
    }

    private static MealPlanOptimizer.RecipeCandidate cand(long id, double cal, double protein, double fiber, String cost) {
        return new MealPlanOptimizer.RecipeCandidate(recipe(id), cal, protein, fiber, new BigDecimal(cost), true, true);
    }

    private static MealPlanOptimizer.PlanConstraints constraints() {
        return new MealPlanOptimizer.PlanConstraints(1600.0, 60.0, 15.0, new BigDecimal("50"));
    }

    private static MealPlanOptimizer.PlanLayout oneDay() {
        return new MealPlanOptimizer.PlanLayout(List.of(DAY), List.of(BLD), 1.0, 1);
    }

    private static MealPlanOptimizer.PlanLayout layout(List<LocalDate> dates, List<List<String>> mealsByDay,
                                                       int batch) {
        return new MealPlanOptimizer.PlanLayout(dates, mealsByDay, 1.0, batch);
    }

    // ---- selectPlan ----

    @Test
    void selectPlan_fillsEverySlotWithDistinctRecipes_noWarningsWhenInBand() {
        List<MealPlanOptimizer.RecipeCandidate> candidates = List.of(
                cand(1, 500, 20, 5, "2.00"),
                cand(2, 550, 25, 6, "2.50"),
                cand(3, 520, 22, 5, "2.20"));

        MealPlanOptimizer.PlanResult result = optimizer.selectPlan(candidates, constraints(), oneDay());

        assertThat(result.assignments()).hasSize(3);
        assertThat(result.assignments().stream().map(a -> a.candidate().recipe().getId()).distinct()).hasSize(3);
        assertThat(result.warnings()).isEmpty();
    }

    @Test
    void selectPlan_respectsWeeklyBudget_skipsUnaffordableRecipe() {
        List<MealPlanOptimizer.RecipeCandidate> candidates = List.of(
                cand(1, 530, 20, 5, "3.00"),
                cand(2, 530, 20, 5, "3.00"),
                cand(3, 530, 20, 5, "3.00"),
                cand(4, 530, 20, 5, "99.00"));

        MealPlanOptimizer.PlanResult result = optimizer.selectPlan(candidates,
                new MealPlanOptimizer.PlanConstraints(1600.0, 60.0, 15.0, new BigDecimal("10")),
                oneDay());

        assertThat(result.assignments().stream().map(a -> a.candidate().recipe().getId()))
                .containsExactlyInAnyOrder(1L, 2L, 3L);
    }

    @Test
    void selectPlan_warnsWhenDayFallsBelowCalorieBand() {
        List<MealPlanOptimizer.RecipeCandidate> candidates = List.of(
                cand(1, 200, 20, 5, "1.00"),
                cand(2, 210, 20, 5, "1.00"),
                cand(3, 205, 20, 5, "1.00"));

        MealPlanOptimizer.PlanResult result = optimizer.selectPlan(candidates, constraints(), oneDay());

        assertThat(result.assignments()).hasSize(3);
        assertThat(result.warnings()).anyMatch(w -> w.contains("below the calorie band"));
    }

    @Test
    void selectPlan_noCandidates_returnsEmptyAssignmentsWithWarnings() {
        MealPlanOptimizer.PlanResult result = optimizer.selectPlan(List.of(), constraints(), oneDay());

        assertThat(result.assignments()).isEmpty();
        assertThat(result.warnings()).isNotEmpty();
    }

    @Test
    void selectPlan_batchSize3_reusesOneRecipeAcrossConsecutiveSameMealSlots() {
        // 7 candidates, all near the per-slot calorie share so any can fill any slot
        List<MealPlanOptimizer.RecipeCandidate> candidates = List.of(
                cand(1, 520, 22, 5, "2.00"),
                cand(2, 525, 22, 5, "2.00"),
                cand(3, 530, 22, 5, "2.00"),
                cand(4, 535, 22, 5, "2.00"),
                cand(5, 540, 22, 5, "2.00"),
                cand(6, 545, 22, 5, "2.00"),
                cand(7, 515, 22, 5, "2.00"));

        MealPlanOptimizer.PlanLayout layout = layout(
                List.of(LocalDate.of(2026, 9, 1), LocalDate.of(2026, 9, 2), LocalDate.of(2026, 9, 3)),
                List.of(BLD, BLD, BLD), 3);

        MealPlanOptimizer.PlanResult result = optimizer.selectPlan(candidates,
                new MealPlanOptimizer.PlanConstraints(1600.0, 60.0, 15.0, new BigDecimal("100")), layout);

        assertThat(result.assignments()).hasSize(9); // 3 days x 3 meals

        // each meal type is the SAME recipe on all three days (cook once, eat 3x)
        for (String meal : BLD) {
            List<Long> ids = result.assignments().stream()
                    .filter(a -> a.mealType().equals(meal))
                    .map(a -> a.candidate().recipe().getId())
                    .toList();
            assertThat(ids).hasSize(3);
            assertThat(ids).containsOnly(ids.get(0));
        }

        // and the three meal types use three different recipes
        assertThat(result.assignments().stream()
                .map(a -> a.candidate().recipe().getId()).distinct()).hasSize(3);
    }

    @Test
    void selectPlan_sparseGrid_fillsOnlyTheMealsEachDayAsksFor() {
        List<MealPlanOptimizer.RecipeCandidate> candidates = List.of(
                cand(1, 500, 20, 5, "2.00"),
                cand(2, 550, 25, 6, "2.50"),
                cand(3, 520, 22, 5, "2.20"),
                cand(4, 510, 21, 5, "2.10"),
                cand(5, 505, 20, 5, "2.05"));

        MealPlanOptimizer.PlanLayout layout = layout(
                List.of(DAY, DAY.plusDays(1)),
                List.of(List.of("BREAKFAST", "LUNCH", "DINNER"), List.of("BREAKFAST", "LUNCH")),
                1);

        MealPlanOptimizer.PlanResult result = optimizer.selectPlan(candidates, constraints(), layout);

        assertThat(result.assignments()).hasSize(5); // 3 + 2
        assertThat(result.assignments().stream()
                .filter(a -> a.date().equals(DAY.plusDays(1)))
                .map(MealPlanOptimizer.SlotAssignment::mealType))
                .containsExactlyInAnyOrder("BREAKFAST", "LUNCH");
    }

    @Test
    void selectPlan_treatSlot_onlyAssignsARecipeUnderTheCalorieCap() {
        List<MealPlanOptimizer.RecipeCandidate> candidates = List.of(
                cand(1, 600, 30, 8, "3.00"),
                cand(2, 580, 28, 7, "2.80"),
                cand(3, 150, 8, 3, "1.00"));   // the only treat-sized one

        MealPlanOptimizer.PlanLayout layout = layout(
                List.of(DAY),
                List.of(List.of("BREAKFAST", "LUNCH", "DINNER", "TREAT")),
                1);

        MealPlanOptimizer.PlanResult result = optimizer.selectPlan(candidates, constraints(), layout);

        Long treatRecipe = result.assignments().stream()
                .filter(a -> a.mealType().equals("TREAT"))
                .map(a -> a.candidate().recipe().getId())
                .findFirst().orElseThrow();
        assertThat(treatRecipe).isEqualTo(3L);
    }

    @Test
    void selectPlan_treatSlot_noRecipeUnderTheCap_warnsAndLeavesItUnfilled() {
        List<MealPlanOptimizer.RecipeCandidate> candidates = List.of(
                cand(1, 600, 30, 8, "3.00"),
                cand(2, 580, 28, 7, "2.80"),
                cand(3, 560, 26, 6, "2.60"));

        MealPlanOptimizer.PlanLayout layout = layout(
                List.of(DAY),
                List.of(List.of("BREAKFAST", "LUNCH", "TREAT")),
                1);

        MealPlanOptimizer.PlanResult result = optimizer.selectPlan(candidates, constraints(), layout);

        assertThat(result.assignments()).extracting(MealPlanOptimizer.SlotAssignment::mealType)
                .containsExactlyInAnyOrder("BREAKFAST", "LUNCH");
        assertThat(result.warnings()).anyMatch(w -> w.contains("fill TREAT"));
    }

    @Test
    void selectPlan_batchDoesNotSpanADayThatOmitsTheMeal() {
        List<MealPlanOptimizer.RecipeCandidate> candidates = List.of(
                cand(1, 520, 22, 5, "2.00"),
                cand(2, 525, 22, 5, "2.00"),
                cand(3, 530, 22, 5, "2.00"),
                cand(4, 535, 22, 5, "2.00"),
                cand(5, 540, 22, 5, "2.00"),
                cand(6, 515, 22, 5, "2.00"),
                cand(7, 545, 22, 5, "2.00"));

        // the middle day has no DINNER
        MealPlanOptimizer.PlanLayout layout = layout(
                List.of(DAY, DAY.plusDays(1), DAY.plusDays(2)),
                List.of(List.of("BREAKFAST", "LUNCH", "DINNER"),
                        List.of("BREAKFAST", "LUNCH"),
                        List.of("BREAKFAST", "LUNCH", "DINNER")),
                3);

        MealPlanOptimizer.PlanResult result = optimizer.selectPlan(candidates,
                new MealPlanOptimizer.PlanConstraints(1600.0, 60.0, 15.0, new BigDecimal("100")), layout);

        List<Long> dinnerRecipes = result.assignments().stream()
                .filter(a -> a.mealType().equals("DINNER"))
                .map(a -> a.candidate().recipe().getId())
                .toList();
        assertThat(dinnerRecipes).hasSize(2);                              // day 0 and day 2 only
        assertThat(dinnerRecipes.get(0)).isNotEqualTo(dinnerRecipes.get(1)); // the batch broke at the gap
    }

    @Test
    void selectPlan_dayThatSkipsMeals_isJudgedAgainstAProportionallySmallerTarget_soNoSpuriousWarning() {
        // daily target 2000; BREAKFAST + LUNCH only = 0.1875 + 0.375 = 0.5625 of the day => ~1125 kcal.
        List<MealPlanOptimizer.RecipeCandidate> candidates = List.of(
                cand(1, 380, 20, 6, "1.50"),
                cand(2, 720, 40, 11, "3.00"));

        MealPlanOptimizer.PlanLayout layout = layout(
                List.of(DAY), List.of(List.of("BREAKFAST", "LUNCH")), 1);

        MealPlanOptimizer.PlanResult result = optimizer.selectPlan(candidates,
                new MealPlanOptimizer.PlanConstraints(2000.0, 100.0, 30.0, new BigDecimal("50")), layout);

        assertThat(result.assignments()).hasSize(2);
        assertThat(result.warnings()).isEmpty(); // 1100 kcal is inside the scaled band [1025, 1225]
    }

    @Test
    void selectPlan_fullDefaultDay_stillJudgedAgainstTheFullDailyTarget() {
        // B + L + D + TREAT = fraction 1.0, so ~1050 kcal is well below the full-2000 band and warns.
        List<MealPlanOptimizer.RecipeCandidate> candidates = List.of(
                cand(1, 300, 12, 3, "1.00"),
                cand(2, 300, 12, 3, "1.00"),
                cand(3, 300, 12, 3, "1.00"),
                cand(4, 150, 4, 1, "0.50"));

        MealPlanOptimizer.PlanLayout layout = layout(
                List.of(DAY), List.of(List.of("BREAKFAST", "LUNCH", "DINNER", "TREAT")), 1);

        MealPlanOptimizer.PlanResult result = optimizer.selectPlan(candidates,
                new MealPlanOptimizer.PlanConstraints(2000.0, 100.0, 30.0, new BigDecimal("50")), layout);

        assertThat(result.warnings()).anyMatch(w -> w.contains("below the calorie band"));
    }

    // ---- selectReplacement ----

    @Test
    void selectReplacement_picksCandidateInRoomAndNotExcluded() {
        List<MealPlanOptimizer.RecipeCandidate> candidates = List.of(
                cand(1, 500, 20, 5, "2.00"),
                cand(2, 800, 20, 5, "2.00"),
                cand(3, 520, 20, 5, "2.00"));

        MealPlanOptimizer.SlotResult result = optimizer.selectReplacement(candidates,
                new MealPlanOptimizer.SlotConstraints(450.0, 600.0, new BigDecimal("20"), List.of(1L)));

        assertThat(result.chosen().recipe().getId()).isEqualTo(3L);
        assertThat(result.warnings()).isEmpty();
    }

    @Test
    void selectReplacement_nothingFitsRoom_returnsClosestWithWarning() {
        List<MealPlanOptimizer.RecipeCandidate> candidates = List.of(
                cand(1, 900, 20, 5, "2.00"),
                cand(2, 950, 20, 5, "2.00"));

        MealPlanOptimizer.SlotResult result = optimizer.selectReplacement(candidates,
                new MealPlanOptimizer.SlotConstraints(400.0, 600.0, new BigDecimal("20"), List.of()));

        assertThat(result.chosen().recipe().getId()).isEqualTo(1L);
        assertThat(result.warnings()).isNotEmpty();
    }

    @Test
    void selectReplacement_everyCandidateExcluded_throws() {
        List<MealPlanOptimizer.RecipeCandidate> candidates = List.of(cand(1, 500, 20, 5, "2.00"));

        assertThatThrownBy(() -> optimizer.selectReplacement(candidates,
                new MealPlanOptimizer.SlotConstraints(400.0, 600.0, null, List.of(1L))))
                .isInstanceOf(IllegalStateException.class);
    }
}
