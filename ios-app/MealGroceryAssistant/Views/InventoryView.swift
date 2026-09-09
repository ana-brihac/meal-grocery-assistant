import SwiftUI

// Screen: current inventory + add-item form. Backed by InventoryViewModel.
//
// TODO: decide how the view model is provided (@StateObject here vs injected)
//       once the app navigation structure is chosen.
// TODO: build the UI — a List of `viewModel.items`, a loading indicator bound to
//       `isLoading`, an error presentation bound to `errorMessage`, and an
//       add-item form (name + quantity) calling `viewModel.addItem()`.
// TODO: call `viewModel.loadInventory()` from `.task { }` on appear.

struct InventoryView: View {
    var body: some View {
        Text("InventoryView — TODO")
    }
}
