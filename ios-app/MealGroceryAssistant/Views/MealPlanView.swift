import SwiftUI

// Screen: generate / browse / adjust weekly meal plans, backed by MealPlanViewModel.
//
// TODO: build the UI — a generate form (week start date, optional days /
//       mealTypes / servingsPerMeal) calling `viewModel.generatePlan()`; a
//       display of `viewModel.currentPlan` with slots grouped by `date` and each
//       day's totals shown against `targets`; the `warnings` /
//       `costIncomplete` / `nutritionIncomplete` flags; a per-slot "swap"
//       action calling `replaceSlot(...)`; a history list from `loadHistory()`
//       with a "reuse for week" action calling `reusePlanForWeek(...)`.
// TODO: an entry point to generate a grocery list from the current plan (hands
//       the plan id to the grocery-list screen — see MealPlanViewModel's TODO).

struct MealPlanView: View {
    @StateObject private var viewModel = MealPlanViewModel()

    var body: some View {
        Text("MealPlanView — TODO")
            .foregroundStyle(Theme.textSecondary)
            .pantryDuskBackground()
            .navigationTitle("Meal Plan")
    }
}
