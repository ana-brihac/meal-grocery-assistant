import Foundation
import Combine

// Backs GroceryListView: generate a shopping list from a meal plan
// (POST /api/grocerylist/generate), view it (GET /api/grocerylist/{mealPlanId}),
// check items off while shopping (PATCH /api/grocerylist/items/{itemId}), and
// fix un-priced ingredients (POST /api/prices) so `missingPrices` shrinks.
//
// Reminders from the backend:
//  - the list is keyed by `mealPlanId`; regenerating full-replaces it
//    (delete-then-insert — prior `purchased` ticks are lost).
//  - `stale` = true means a slot was swapped after generation; prompt to regenerate.
//  - `costIncomplete` = true means at least one line had no usable price, so
//    `estimatedTotalCost` is a lower bound.
//  - `missingPrices` is recomputed on every response (generate / get / check-off),
//    so after adding a price, just refetch to see it shrink.
//
// Ownership (S3): per-screen `@StateObject` in GroceryListView; APIClient injected via init.
// TODO(input): the mealPlanId comes from the meal-plan screen — decide how it's
// passed in (init param, navigation value) when you build the flow in S8.

@MainActor
final class GroceryListViewModel: ObservableObject {

    // MARK: - State
    @Published var list: GroceryListResponse?
    @Published var isLoading: Bool = false
    @Published var errorMessage: String?

    private let api: APIClient

    init(api: APIClient = APIClient()) {
        self.api = api
    }

    // MARK: - Actions

    func generate(mealPlanId: Int) async {
        // TODO: call APIClient.generateGroceryList(GroceryListRequest(mealPlanId:));
        // assign `list`; surface `costIncomplete` / `missingPrices`. Handle errors.
    }

    func load(mealPlanId: Int) async {
        // TODO: call APIClient.getGroceryList(mealPlanId:); assign `list`. If
        // `stale`, prompt the user to regenerate.
    }

    func setPurchased(itemId: Int, purchased: Bool) async {
        // TODO: call APIClient.setGroceryListItemPurchased(itemId:purchased:);
        // assign the refreshed GroceryListResponse to `list`. Consider an
        // optimistic local toggle first, reverting on failure.
    }

    func addMissingPrice(_ request: AddPriceRequest) async {
        // TODO: call APIClient.addPrice(_:); then re-run load(mealPlanId:) so
        // `missingPrices` / costs update (no regenerate needed).
    }
}
