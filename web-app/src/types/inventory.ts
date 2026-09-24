import type { Money, IsoDate } from './common'
import type { Receipt } from './receipt'

/**
 * Java entity `com.yourname.mealassistant.inventory.InventoryItem`
 * (@Table "inventory_items"). Returned raw (no envelope) by:
 *   GET  /api/inventory  -> InventoryItem[]
 *   POST /api/inventory  -> InventoryItem  (201)
 *
 * Java field reference (Jackson serializes by getter name):
 *   Long id, Receipt receipt (@ManyToOne LAZY), String name,
 *   BigDecimal quantity, LocalDate expiryDate, BigDecimal price
 *
 * UNVERIFIED: `receipt` is modelled as a nested object because the backend has
 * no jackson-datatype-hibernate module and open-in-view is on, so Jackson walks
 * the lazy association — a full nested object for receipt-sourced items, null for
 * manually added ones. This was never checked against a live payload; confirm it
 * when the Inventory screen is built.
 */
export interface InventoryItem {
  id: number
  name: string | null
  quantity: Money | null
  price: Money | null
  expiryDate: IsoDate | null
  receipt: Receipt | null
}

/** Request body for POST /api/inventory — Java `ItemRequest(String name, BigDecimal quantity)`. */
export interface ItemRequest {
  name: string
  quantity: number
}
