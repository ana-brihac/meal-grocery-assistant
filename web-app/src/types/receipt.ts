import type { Money, IsoDate, IsoDateTime } from './common'
import type { NutritionSummaryResponse } from './nutrition'

/**
 * Java entity `com.yourname.mealassistant.receipt.Receipt` (@Table "receipts").
 *
 * No endpoint returns a Receipt on its own — it only appears nested inside
 * InventoryItem.receipt. Spending views aggregate over `receipts` server-side.
 *
 * Java fields: Long id, Long userId, String storeName, BigDecimal totalAmount,
 *   LocalDate receiptDate, LocalDateTime createdAt (read-only)
 */
export interface Receipt {
  id: number
  userId: number | null
  storeName: string | null
  totalAmount: Money | null
  receiptDate: IsoDate | null
  createdAt: IsoDateTime | null
}

/**
 * GET /api/spending/summary?userId&from&to (from/to are LocalDate).
 * Java `SpendingSummaryResponse(Double totalSpent)`.
 */
export interface SpendingSummaryResponse {
  totalSpent: number | null
}

/**
 * GET /api/dashboard/summary?userId&from&to (from/to are LocalDate).
 * Java `DashboardSummaryResponse(NutritionSummaryResponse nutrition,
 *   SpendingSummaryResponse spending)` — no logic of its own, just the two
 *   summaries combined.
 */
export interface DashboardSummaryResponse {
  nutrition: NutritionSummaryResponse
  spending: SpendingSummaryResponse
}
