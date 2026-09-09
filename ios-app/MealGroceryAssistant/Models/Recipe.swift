import Foundation

// -----------------------------------------------------------------------------
// Recipe search result — Java entity `com.yourname.mealassistant.recipe.Recipe`
// (@Table "recipes"), serialized bare inside RecipeSearchResponse.
//
// Java getters -> JSON keys: getId() "id", getName() "name",
//   getInstructions() "instructions", getSource() "source".
// NOTE: the Recipe *entity* has NO ingredients getter, so search results carry
// no ingredient list. The ingredient list only comes back on the
// RecipeDetailResponse shape below (GET/POST/PUT /api/recipes...).
// -----------------------------------------------------------------------------
struct Recipe: Codable, Identifiable {
    let id: Int
    let name: String?
    let instructions: String?
    let source: String?
}

// GET /api/recipes/search?ingredients=egg&ingredients=milk[&rankBy=mealHistory]
// Java record `RecipeSearchResponse(List<Recipe> results)`.
// Only recipes whose *entire* ingredient list is covered by `ingredients`.
// Default order: fewest ingredients first. rankBy=mealHistory re-ranks via
// ml-service, silently falling back to the default order if it's unavailable
// (this endpoint never errors on ml-service being down). Score is not exposed —
// only the order changes.
struct RecipeSearchResponse: Codable {
    let results: [Recipe]
}

// -----------------------------------------------------------------------------
// Recipe with ingredients — Java record
// `com.yourname.mealassistant.recipe.dto.RecipeDetailResponse`. Returned by:
//   GET /api/recipes           -> [RecipeDetailResponse]
//   GET /api/recipes/{id}      -> RecipeDetailResponse
//   POST /api/recipes          -> RecipeDetailResponse   (201)
//   PUT  /api/recipes/{id}     -> RecipeDetailResponse
//
// Java: RecipeDetailResponse(Long id, String name, String instructions,
//   String source, List<IngredientView> ingredients)
// IngredientView(Long id, String ingredientName, Double quantity, String unit)
// (`quantity` is in grams; `unit` is a display-only label.)
// -----------------------------------------------------------------------------
struct RecipeDetailResponse: Codable, Identifiable {
    let id: Int
    let name: String?
    let instructions: String?
    let source: String?
    let ingredients: [IngredientView]

    struct IngredientView: Codable, Identifiable {
        let id: Int
        let ingredientName: String?
        let quantity: Double?
        let unit: String?
    }
}

// Request body for POST /api/recipes and PUT /api/recipes/{id}.
// Java record `RecipeUpsertRequest(String name, String instructions,
//   String source, List<IngredientInput> ingredients)`
// IngredientInput(String ingredientName, Double quantity, String unit)   (quantity = grams)
// On PUT the ingredient list REPLACES the recipe's existing ingredients wholesale.
struct RecipeUpsertRequest: Codable {
    let name: String
    let instructions: String?
    let source: String?
    let ingredients: [IngredientInput]

    struct IngredientInput: Codable {
        let ingredientName: String
        let quantity: Double        // grams
        let unit: String?
    }
}

// -----------------------------------------------------------------------------
// Java entity `com.yourname.mealassistant.recipe.RecipeIngredient`
// (@Table "recipe_ingredients"). Not serialized directly by any endpoint — the
// wire shapes are IngredientView (out) / IngredientInput (in) above. Kept as a
// reference for the column layout: Long id, Long recipeId (@Column "recipe_id"),
// String ingredientName (@Column "ingredient_name"), Double quantity, String unit.
// -----------------------------------------------------------------------------
