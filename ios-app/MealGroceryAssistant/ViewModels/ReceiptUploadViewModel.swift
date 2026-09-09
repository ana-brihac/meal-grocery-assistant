import Foundation
import Combine

// Backs ReceiptUploadView. The user picks / captures a receipt photo and uploads
// it (POST /api/receipts/upload). The backend responds 202 immediately and does
// OCR / parsing / inventory + price writes in the background — there is NO status
// endpoint, webhook, or polling. So this screen can only confirm "uploaded",
// not "parsed N items".
//
// TODO(image type): the picked image will most likely be a `UIImage` (from
// PhotosPicker / UIImagePickerController / VisionKit). Decide where the
// UIImage -> Data (JPEG/PNG) conversion happens — here or in the view — and keep
// this file importing only what it needs.
// TODO(concurrency): `@MainActor` recommended.

@MainActor
final class ReceiptUploadViewModel: ObservableObject {

    // MARK: - State

    // TODO: the selected/captured image. Placeholder type — swap for `UIImage?`
    // (add `import UIKit`) or a `PhotosPickerItem` + loaded `Data`, per your picker choice.
    @Published var selectedImageData: Data?

    @Published var isUploading: Bool = false
    @Published var uploadConfirmation: String?   // the 202 plain-text message on success
    @Published var errorMessage: String?

    // TODO: hold an APIClient.

    // MARK: - Actions

    func uploadReceipt() async {
        // TODO: guard `selectedImageData` is non-nil; set isUploading; call
        // APIClient.uploadReceipt(imageData:contentType:); on success store the
        // returned message in `uploadConfirmation` and make it clear to the user
        // that parsing happens in the background (results show up later in
        // Inventory / Prices). Handle the 400 unreadable-file case. Clear isUploading.
    }

    func reset() {
        // TODO: clear selectedImageData / uploadConfirmation / errorMessage so the
        // user can upload another receipt.
    }
}
