import SwiftUI

// Screen: search recipes makeable from a set of ingredients, backed by RecipeSearchViewModel.
//
// TODO: build the UI — an editable ingredient chip list (add via
//       `ingredientDraft` + `addIngredientFromDraft()`, remove via
//       `removeIngredient(_:)`), a "rank by meal history" toggle bound to
//       `rankByMealHistory`, a Search button calling `viewModel.search()`, and a
//       results list of `viewModel.results` (bare `Recipe` — no ingredients;
//       tap through to `loadRecipeDetail(id:)` for the full RecipeDetailResponse).
// TODO: (optional) a browse-all / create / edit path using `loadAllRecipes()`,
//       `createRecipe(_:)`, `updateRecipe(id:_:)`.

struct RecipeSearchView: View {
    @StateObject private var viewModel = RecipeSearchViewModel()

    var body: some View {
        Text("RecipeSearchView — TODO")
            .foregroundStyle(Theme.textSecondary)
            .pantryDuskBackground()
            .navigationTitle("Recipes")
    }
}
