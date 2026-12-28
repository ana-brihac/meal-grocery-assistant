/**
 * Recipe search result — Java entity `com.yourname.mealassistant.recipe.Recipe`
 * (@Table "recipes"), serialized bare inside RecipeSearchResponse.
 *
 * NOTE: the Recipe *entity* has no ingredients getter, so search results carry no
 * ingredient list. Ingredients only come back on RecipeDetailResponse below.
 */
export interface Recipe {
  id: number
  name: string | null
  instructions: string | null
  source: string | null
}

/**
 * GET /api/recipes/search?ingredients=egg&ingredients=milk[&rankBy=mealHistory]
 *
 * Returns only recipes whose *entire* ingredient list is covered by the given
 * ingredients — not "any overlap". Default order is fewest-ingredients-first;
 * rankBy=mealHistory re-ranks via ml-service and silently falls back to the
 * default order when that service is down, so this endpoint never fails for that
 * reason. The similarity score is not exposed — only the order changes.
 */
export interface RecipeSearchResponse {
  results: Recipe[]
}

/**
 * Java record `RecipeDetailResponse`. Returned by GET /api/recipes,
 * GET /api/recipes/{id}, POST /api/recipes (201), PUT /api/recipes/{id}.
 */
export interface RecipeDetailResponse {
  id: number
  name: string | null
  instructions: string | null
  source: string | null
  ingredients: IngredientView[]
}

/** `quantity` is in grams; `unit` is a display-only label (no unit conversion exists). */
export interface IngredientView {
  id: number
  ingredientName: string | null
  quantity: number | null
  unit: string | null
}

/**
 * Body for POST /api/recipes and PUT /api/recipes/{id}.
 * On PUT the ingredient list REPLACES the recipe's existing ingredients wholesale.
 */
export interface RecipeUpsertRequest {
  name: string
  instructions?: string | null
  source?: string | null
  ingredients: IngredientInput[]
}

/** `quantity` is grams. */
export interface IngredientInput {
  ingredientName: string
  quantity: number
  unit?: string | null
}
