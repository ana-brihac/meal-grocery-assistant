import Foundation
import Combine

// Backs MealPlanView: generate a weekly plan (POST /api/mealplan/generate),
// browse history (GET /api/mealplan), open one (GET /api/mealplan/{id}), swap a
// slot (POST .../slots/{slotId}/replace), and reuse a past plan for a new week
// (POST /api/mealplan/{id}/select).
//
// Reminders from the backend:
//  - the request never carries calorie/protein/fiber/budget — those come from the
//    stored UserPreference and are snapshot onto the plan (`targets`).
//  - `warnings` is only populated by generate / replace / select (the run that
//    just happened); history/detail return an empty list.
//  - replacing a slot marks any existing grocery list for that plan `stale`.
//  - group `slots` by `date` for the per-day view against `targets`.
//
// Ownership (S3): per-screen `@StateObject` in MealPlanView; APIClient injected via init.
// TODO(hand-off): "generate grocery list from this plan" belongs to
// GroceryListViewModel — decide how the selected plan id is passed across
// (navigation value, closure) when you build S7/S8.

@MainActor
final class MealPlanViewModel: ObservableObject {

    // MARK: - State
    @Published var currentPlan: MealPlanResponse?
    @Published var history: [MealPlanResponse] = []
    @Published var isLoading: Bool = false
    @Published var errorMessage: String?

    // Generation form. TODO: pick the date type; `days` / `mealTypes` /
    // `servingsPerMeal` are optional overrides (server defaults: 7 /
    // [BREAKFAST, LUNCH, DINNER] / 1.0).
    @Published var weekStartDate: Date = Date()
    @Published var days: Int?
    @Published var mealTypes: [String]?
    @Published var servingsPerMeal: Double?

    private let api: APIClient

    init(api: APIClient = APIClient()) {
        self.api = api
    }

    // MARK: - Actions

    func generatePlan() async {
        // TODO: build MealPlanRequest (format weekStartDate as an ISO date); call
        // APIClient.generateMealPlan(_:); assign `currentPlan`; prepend to
        // `history`; surface `warnings` / `costIncomplete` / `nutritionIncomplete`
        // to the user. Handle errors; toggle isLoading.
    }

    func loadHistory() async {
        // TODO: call APIClient.getMealPlanHistory(); assign `history` (already newest-first).
    }

    func loadPlan(id: Int) async {
        // TODO: call APIClient.getMealPlan(id:); assign `currentPlan`.
    }

    func replaceSlot(planId: Int, slotId: Int, excludeRecipeIds: [Int]?) async {
        // TODO: build an optional SlotReplacementRequest (nil if no exclusions);
        // call APIClient.replaceMealPlanSlot(planId:slotId:body:); assign the
        // returned MealPlanResponse to `currentPlan`; note that any grocery list
        // for this plan is now stale.
    }

    func reusePlanForWeek(planId: Int, weekStartDate: Date) async {
        // TODO: build SelectPlanRequest (ISO date); call
        // APIClient.selectMealPlan(planId:_:); assign the returned (cloned,
        // re-checked) plan to `currentPlan`; refresh `history`.
    }
}
