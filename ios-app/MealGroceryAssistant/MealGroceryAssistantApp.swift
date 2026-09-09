import SwiftUI

// =============================================================================
// TODO(navigation) — DECISION FOR YOU, not made here.
//
// Decide the app's overall navigation structure before wiring any screens:
//
//   Option A — TabView: one tab per feature
//     (Inventory / Receipt Upload / Nutrition Calendar / Recipe Search /
//      Meal Plan / Grocery List). Flat, always-visible, good for 5–6 peers.
//
//   Option B — NavigationStack hub: a home screen that pushes into each
//     feature. Scales past ~5 areas, gives you a natural place for a
//     dashboard summary, but adds a tap to reach everything.
//
//   Option C — a mix (e.g. a 3–4 tab shell, with Meal Plan → Grocery List
//     as a push inside one tab since the grocery list is generated *from* a
//     plan).
//
// This choice drives how the ViewModels are owned:
//   - per-tab `@StateObject` created in each root view, vs.
//   - a shared app-level store injected via `.environmentObject(...)`.
// Note that Meal Plan → Grocery List and Grocery List → Add Price
// (POST /api/prices, to clear `missingPrices`) are cross-screen flows —
// whatever you pick has to let those hand off data.
// =============================================================================

@main
struct MealGroceryAssistantApp: App {
    var body: some Scene {
        WindowGroup {
            // TODO: replace this placeholder with the real root view once the
            // navigation structure above is decided (TabView / NavigationStack / …).
            ZStack {
                Theme.background.ignoresSafeArea()
                Text("MealGroceryAssistant — TODO: root view")
                    .foregroundStyle(Theme.textSecondary)
            }
            // Pantry Dusk is dark-committed — see Theme.swift.
            .preferredColorScheme(.dark)
        }
    }
}
