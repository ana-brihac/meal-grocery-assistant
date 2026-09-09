import Foundation
import Combine

// Backs InventoryView. Screen shows the current inventory (GET /api/inventory)
// and lets the user add an item (POST /api/inventory).
//
// Ownership (S3): created as a per-screen `@StateObject` in InventoryView.
// `@MainActor` keeps @Published mutations on the main thread.
// APIClient is injected via init (default: a fresh instance); pass a fake in tests.

@MainActor
final class InventoryViewModel: ObservableObject {

    // MARK: - State
    @Published var items: [InventoryItem] = []
    @Published var isLoading: Bool = false
    @Published var errorMessage: String?

    // Form state for the "add item" flow.
    @Published var newItemName: String = ""
    @Published var newItemQuantity: String = ""   // TODO: string field bound to a TextField;
                                                  // parse to Decimal (quantity) when you build the form.

    private let api: APIClient

    init(api: APIClient = APIClient()) {
        self.api = api
    }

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
