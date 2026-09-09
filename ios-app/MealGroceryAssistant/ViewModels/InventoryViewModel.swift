import Foundation
import Combine

// Backs InventoryView. Screen shows the current inventory (GET /api/inventory)
// and lets the user add an item (POST /api/inventory).
//
// TODO(ownership) — DECISION FOR YOU: how this is created/owned depends on the
// navigation structure you pick in MealGroceryAssistantApp.swift
// (per-screen @StateObject vs a shared injected store).
// TODO(concurrency): `@MainActor` is applied (recommended, so @Published
// mutations stay on the main thread) — revisit if you need off-main work.
// TODO: decide whether APIClient is injected via init or a shared instance.

@MainActor
final class InventoryViewModel: ObservableObject {

    // MARK: - State
    @Published var items: [InventoryItem] = []
    @Published var isLoading: Bool = false
    @Published var errorMessage: String?

    // Form state for the "add item" flow.
    @Published var newItemName: String = ""
    @Published var newItemQuantity: String = ""   // TODO: string field bound to a TextField;
                                                  // parse to the money/number type you settle on.

    // TODO: hold an APIClient (injected via init, or a shared instance).

    // MARK: - Actions

    func loadInventory() async {
        // TODO: set isLoading; call APIClient.getInventory(); assign `items` on
        // success; on failure set `errorMessage` from the ProblemDetail `detail`.
        // Clear isLoading in both paths.
    }

    func addItem() async {
        // TODO: build an `ItemRequest(name:quantity:)` from newItemName / newItemQuantity;
        // call APIClient.addInventoryItem(_:); on 201 append the returned InventoryItem
        // to `items` (or re-run loadInventory()); clear the form; handle errors.
    }
}
