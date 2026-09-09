import SwiftUI

// Navigation — RESOLVED (S3): TabView, 5 tabs
//   Inventory · Nutrition · Recipes · Meal Plan · Grocery List
// Receipt Upload is NOT a tab — it's a sheet presented from Inventory (parsed
// receipts land in inventory anyway). Each tab is its own NavigationStack so it
// can push its detail screens (recipe detail, plan day, …).
//
// Dependency wiring — RESOLVED (S3): no app-wide singleton. Each view model
// default-constructs its own APIClient via `init(api: APIClient = APIClient())`;
// pass a fake in tests/previews. The single-tenant user id lives in
// `APIConfiguration.currentUserId`.

@main
struct MealGroceryAssistantApp: App {
    var body: some Scene {
        WindowGroup {
            RootTabView()
                // Pantry Dusk is dark-committed — see Theme.swift.
                .preferredColorScheme(.dark)
        }
    }
}

private struct RootTabView: View {
    var body: some View {
        TabView {
            NavigationStack { InventoryView() }
                .tabItem { Label("Inventory", systemImage: "shippingbox") }

            NavigationStack { NutritionCalendarView() }
                .tabItem { Label("Nutrition", systemImage: "fork.knife") }

            NavigationStack { RecipeSearchView() }
                .tabItem { Label("Recipes", systemImage: "frying.pan") }

            NavigationStack { MealPlanView() }
                .tabItem { Label("Plan", systemImage: "calendar") }

            NavigationStack { GroceryListView() }
                .tabItem { Label("Grocery", systemImage: "cart") }
        }
        .tint(Theme.accent)
    }
}
