import Foundation

// Mirrors the Java entity `com.yourname.mealassistant.inventory.InventoryItem`
// (@Table "inventory_items"). Returned raw (no envelope) by:
//   GET  /api/inventory  -> [InventoryItem]
//   POST /api/inventory  -> InventoryItem   (201)
//
// Java field/getter reference (Jackson serializes by getter name):
//   Long        id
//   Receipt     receipt        (@ManyToOne(LAZY), @JoinColumn "receipt_id")
//   String      name
//   BigDecimal  quantity
//   LocalDate   expiryDate
//   BigDecimal  price
//
// S1 decisions applied (see Networking/APIClient.swift for the shared rules):
//  - `receipt`: modeled as a nested `Receipt?`. The backend has no
//    jackson-datatype-hibernate module and open-in-view is on, so Jackson walks
//    the lazy association: a full nested object for receipt-sourced items, `null`
//    for manually-added ones (POST /api/inventory sets no receipt). Verify the
//    exact shape against a live payload when you build the Inventory screen (S4).
//  - `BigDecimal` -> `Decimal`.
//  - `LocalDate` -> `Date`, decoded via the client's `yyyy-MM-dd` strategy.

struct InventoryItem: Codable, Identifiable {
    let id: Int
    let name: String?
    let quantity: Decimal?
    let price: Decimal?
    let expiryDate: Date?
    let receipt: Receipt?
}

// Request body for POST /api/inventory — Java `com.yourname.mealassistant.inventory.ItemRequest`:
//   String      name
//   BigDecimal  quantity
struct ItemRequest: Codable {
    let name: String
    let quantity: Decimal
}
