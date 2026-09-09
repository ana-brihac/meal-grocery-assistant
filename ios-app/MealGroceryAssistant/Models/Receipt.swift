import Foundation

// Mirrors the Java entity `com.yourname.mealassistant.receipt.Receipt`
// (@Table "receipts").
//
// NOTE: no endpoint returns a Receipt (or a list) on its own — it only appears
// nested inside InventoryItem.receipt (for receipt-sourced items). Spending views
// aggregate over `receipts` server-side. Field types follow the S1 rules
// (see Networking/APIClient.swift): `BigDecimal` -> `Decimal`, `LocalDate` ->
// `Date`, `LocalDateTime` timestamp -> `String` (offset-less wall-clock; parse
// with `BackendDateFormats.localDateTime` only if a screen needs a `Date`).
//
// Java field/column reference (Jackson serializes by getter name):
//   Long           id
//   Long           userId          (@Column "user_id")
//   String         storeName       (@Column "store_name")
//   BigDecimal     totalAmount     (@Column "total_amount")
//   LocalDate      receiptDate     (@Column "receipt_date")
//   LocalDateTime  createdAt       (@Column "created_at", read-only)

struct Receipt: Codable, Identifiable {
    let id: Int
    let userId: Int?
    let storeName: String?
    let totalAmount: Decimal?
    let receiptDate: Date?
    let createdAt: String?          // Java LocalDateTime timestamp — kept as String
}

// -----------------------------------------------------------------------------
// Spending / dashboard response DTOs (kept here since spending aggregates over
// receipts). If you'd rather they lived in their own file, that's a clean move.
// -----------------------------------------------------------------------------

// GET /api/spending/summary?userId&from&to  (from/to = LocalDate)
// Java `com.yourname.mealassistant.spending.dto.SpendingSummaryResponse`:
//   Double totalSpent
struct SpendingSummaryResponse: Codable {
    let totalSpent: Double?
}

// GET /api/dashboard/summary?userId&from&to  (from/to = LocalDate)
// Java `com.yourname.mealassistant.dashboard.dto.DashboardSummaryResponse`:
//   NutritionSummaryResponse nutrition   (defined in NutritionLog.swift)
//   SpendingSummaryResponse  spending
struct DashboardSummaryResponse: Codable {
    let nutrition: NutritionSummaryResponse
    let spending: SpendingSummaryResponse
}
