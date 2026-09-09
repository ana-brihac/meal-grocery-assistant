import SwiftUI

// Screen: current inventory + add-item form. Backed by InventoryViewModel.
// Also the entry point for Receipt Upload (presented as a sheet).
//
// TODO: build the UI — a List of `viewModel.items`, a loading indicator bound to
//       `isLoading`, an error presentation bound to `errorMessage`, and an
//       add-item form (name + quantity) calling `viewModel.addItem()`.
// TODO: call `viewModel.loadInventory()` from `.task { }` on appear.

struct InventoryView: View {
    @StateObject private var viewModel = InventoryViewModel()
    @State private var showingReceiptUpload = false

    var body: some View {
        Text("InventoryView — TODO")
            .foregroundStyle(Theme.textSecondary)
            .pantryDuskBackground()
            .navigationTitle("Inventory")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        showingReceiptUpload = true
                    } label: {
                        Label("Scan receipt", systemImage: "doc.viewfinder")
                    }
                }
            }
            .sheet(isPresented: $showingReceiptUpload) {
                NavigationStack { ReceiptUploadView() }
            }
    }
}
