import { Page } from '../layout/AppShell'
import { EmptyState } from '../components/Feedback'

// Screens not yet built. The API client already covers every endpoint these
// need, so each is a UI job rather than a plumbing one — see web-app/README.md
// for what each one still has to do.

export function InventoryScreen() {
  return (
    <Page title="Pantry" subtitle="What you already have">
      <EmptyState
        title="Not built yet"
        body="This will list inventory_items and let you add one by hand, plus upload a receipt photo to fill it automatically. getInventory / addInventoryItem / uploadReceipt are already in the API client."
      />
    </Page>
  )
}

export function NutritionScreen() {
  return (
    <Page title="Nutrition" subtitle="What you have eaten">
      <EmptyState
        title="Not built yet"
        body="This will show the per-day calendar breakdown and let you log a meal or a recipe. getNutritionCalendar / logMeal / logRecipe are already in the API client."
      />
    </Page>
  )
}

export function RecipesScreen() {
  return (
    <Page title="Recipes" subtitle="What you can make">
      <EmptyState
        title="Not built yet"
        body="This will search for recipes you can make from a set of ingredients, optionally re-ranked by what you have been eating. searchRecipes / getRecipes / createRecipe are already in the API client."
      />
    </Page>
  )
}
