import Foundation
import Combine

// Backs RecipeSearchView: find recipes fully makeable from a set of ingredients
// (GET /api/recipes/search), with an optional "rank by my meal history" toggle.
// Also a natural home for browsing all recipes (GET /api/recipes) and
// creating / editing one (POST /api/recipes, PUT /api/recipes/{id}) until/unless
// a dedicated recipe-editor screen exists.
//
// Reminder: search returns only recipes whose *entire* ingredient list is
// covered by the query; default order is fewest-ingredients-first;
// `rankBy=mealHistory` re-ranks via ml-service and silently falls back to the
// default order if it's down (the call never fails for that reason). Search
// results are bare `Recipe` (no ingredients); the ingredient list only comes
// with `RecipeDetailResponse`.
//
// Ownership (S3): per-screen `@StateObject` in RecipeSearchView; APIClient injected via init.

@MainActor
final class RecipeSearchViewModel: ObservableObject {

    // MARK: - State
    @Published var ingredients: [String] = []      // the "what I have" list
    @Published var ingredientDraft: String = ""    // bound to a TextField for adding one
    @Published var rankByMealHistory: Bool = false

    @Published var results: [Recipe] = []
    @Published var allRecipes: [RecipeDetailResponse] = []
    @Published var selectedRecipe: RecipeDetailResponse?

    @Published var isLoading: Bool = false
    @Published var errorMessage: String?

    private let api: APIClient

    init(api: APIClient = APIClient()) {
        self.api = api
    }

    // MARK: - Actions

    func addIngredientFromDraft() {
        // TODO: trim `ingredientDraft`, append to `ingredients` if non-empty and
        // not a duplicate, clear the draft. (Pure local state — no API call.)
    }

    func removeIngredient(_ ingredient: String) {
        // TODO: remove from `ingredients`. (Local only.)
    }

    func search() async {
        // TODO: guard `ingredients` non-empty; call
        // APIClient.searchRecipes(ingredients:rankBy:) with
        // rankBy = rankByMealHistory ? "mealHistory" : nil; assign
        // `results` from the response's `results`; handle errors; toggle isLoading.
    }

    func loadAllRecipes() async {
        // TODO: call APIClient.getRecipes(); assign `allRecipes`.
    }

    func loadRecipeDetail(id: Int) async {
        // TODO: call APIClient.getRecipe(id:); assign `selectedRecipe`.
    }

    func createRecipe(_ request: RecipeUpsertRequest) async {
        // TODO: call APIClient.createRecipe(_:); on 201 insert into `allRecipes`
        // (or reload); surface the new RecipeDetailResponse.
    }

    func updateRecipe(id: Int, _ request: RecipeUpsertRequest) async {
        // TODO: call APIClient.updateRecipe(id:_:); replace the matching entry in
        // `allRecipes` / `selectedRecipe`. Remember: PUT replaces the ingredient
        // list wholesale.
    }
}
