import SwiftUI

// Screen: the shopping list for a chosen meal plan, backed by GroceryListViewModel.
//
// TODO: build the UI — a list of `viewModel.list?.items` with a check-off toggle
//       per row calling `setPurchased(itemId:purchased:)`; a running
//       `estimatedTotalCost` with a "lower bound" note when `costIncomplete`; a
//       "regenerate" action (calling `generate(mealPlanId:)`) surfaced when
//       `stale`; and a `missingPrices` section that lets the user add a price
//       (`addMissingPrice(_:)` -> POST /api/prices) with the list refreshing after.
// TODO: load via `.task { await viewModel.load(mealPlanId:) }` once the plan id
//       is wired in (from Meal Plan — see MealPlanView's TODO).

struct GroceryListView: View {
    @StateObject private var viewModel = GroceryListViewModel()

    var body: some View {
        Text("GroceryListView — TODO")
            .foregroundStyle(Theme.textSecondary)
            .pantryDuskBackground()
            .navigationTitle("Grocery")
    }
}
