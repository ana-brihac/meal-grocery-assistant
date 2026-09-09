import SwiftUI

// Screen: pick or capture a receipt photo and upload it. Backed by ReceiptUploadViewModel.
// Presented as a sheet from InventoryView.
//
// TODO(camera integration) — DECISION FOR YOU (S9). Pick how the user supplies the image:
//   - PhotosPicker (SwiftUI, photo library only, simplest),
//   - UIImagePickerController wrapped in UIViewControllerRepresentable
//     (supports `.camera` — live capture),
//   - VisionKit `VNDocumentCameraViewController` (document scan with edge
//     detection / perspective correction — best fit for receipts),
//   - AVFoundation custom capture (most work).
// Whichever you choose: add the matching capability + the Info.plist usage string
// (NSCameraUsageDescription is already stubbed in the project's build settings —
// review its wording). A live-camera picker will not work in the Simulator.
//
// TODO: build the UI — image preview bound to the picked image, an Upload button
//       calling `viewModel.uploadReceipt()`, an `isUploading` spinner, and a
//       confirmation that makes clear parsing happens in the background (results
//       land in Inventory / Prices later — there is no progress to show).

struct ReceiptUploadView: View {
    @StateObject private var viewModel = ReceiptUploadViewModel()

    var body: some View {
        Text("ReceiptUploadView — TODO")
            .foregroundStyle(Theme.textSecondary)
            .pantryDuskBackground()
            .navigationTitle("Scan receipt")
    }
}
