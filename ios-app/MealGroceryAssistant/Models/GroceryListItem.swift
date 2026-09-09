import Foundation

// -----------------------------------------------------------------------------
// The wire shape for grocery lists is the Java record
// `com.yourname.mealassistant.grocerylist.dto.GroceryListResponse` (NOT the
// GroceryListItem entity). Returned by:
//   POST  /api/grocerylist/generate            -> GroceryListResponse (201)
//   GET   /api/grocerylist/{mealPlanId}        -> GroceryListResponse
//   PATCH /api/grocerylist/items/{itemId}?purchased=true|false -> GroceryListResponse
//
// Java record:
//   GroceryListResponse(Long mealPlanId, List<Item> items,
//     BigDecimal estimatedTotalCost, boolean costIncomplete, boolean stale,
//     List<MissingIngredientPrice> missingPrices)
//   Item(Long id, String itemName, Double quantity, String unit,
//     BigDecimal estimatedCost, boolean purchased)
//
// S1 decisions applied: BigDecimal -> Decimal; `reason` / `pricingMode` string
// fields -> the enums at the bottom of this file (with an `.unknown` fallback so
// an unrecognised server value never fails decoding).
//
// Notes from the backend:
//  - `costIncomplete` true when at least one line had no usable price
//    (estimatedTotalCost is then a lower bound); per-item `estimatedCost` is null there.
//  - `stale` true when the plan's slots changed after this list was generated.
//  - `quantity` is the recipe-side required amount (grams), NOT a reconciled
//    "buy exactly this much" — inventory subtraction is name-match-only.
//  - `missingPrices` is recomputed on every response, so it shrinks as prices are
//    added and the list is refetched (no regenerate needed).
// -----------------------------------------------------------------------------
struct GroceryListResponse: Codable {
    let mealPlanId: Int
    let items: [Item]
    let estimatedTotalCost: Decimal?
    let costIncomplete: Bool
    let stale: Bool
    let missingPrices: [MissingIngredientPrice]

    struct Item: Codable, Identifiable {
        let id: Int
        let itemName: String?
        let quantity: Double?
        let unit: String?
        let estimatedCost: Decimal?
        let purchased: Bool
    }
}

// Java record `com.yourname.mealassistant.common.dto.MissingIngredientPrice(String ingredientName, String reason)`.
// The client uses this to prompt the user to add/fix the price via POST /api/prices.
struct MissingIngredientPrice: Codable {
    let ingredientName: String?
    let reason: MissingPriceReason?
}

// Request body for POST /api/grocerylist/generate.
// Java record `GroceryListRequest(Long mealPlanId)`. Generate always full-replaces
// any existing list for the plan (delete-then-insert); prior `purchased` ticks are not carried over.
struct GroceryListRequest: Codable {
    let mealPlanId: Int
}

// -----------------------------------------------------------------------------
// Java entity `com.yourname.mealassistant.grocerylist.GroceryListItem`
// (@Table "grocery_list_item") — persistence shape only, not returned directly
// (the wire shape is GroceryListResponse.Item above). Reference columns:
//   id, mealPlanId, itemName, quantity, unit, estimatedCost, purchased, stale, generatedAt
// -----------------------------------------------------------------------------

// -----------------------------------------------------------------------------
// MARK: - Ingredient pricing
//
// Pricing feeds the grocery list (and the meal-plan cost estimates), and the
// "add a missing price" flow starts from the grocery list's `missingPrices`, so
// the pricing DTOs live here. Splitting them into Models/IngredientPrice.swift
// later is a safe refactor.
// -----------------------------------------------------------------------------

// Java entity `com.yourname.mealassistant.pricing.IngredientPrice`
// (@Table "ingredient_price"). Returned raw by:
//   GET  /api/prices  -> [IngredientPrice]
//   POST /api/prices  -> IngredientPrice   (201)
//
// Java field/column reference (S1: BigDecimal -> Decimal; pricingMode -> enum;
// LocalDateTime timestamps -> String):
//   Long           id
//   String         itemName        (@Column "item_name", normalized, unique)
//   BigDecimal     price
//   String         pricingMode     (@Column "pricing_mode": "PER_ITEM" | "PER_KG")
//   Double         gramsPerItem    (@Column "grams_per_item", nullable; only meaningful for PER_ITEM)
//   String         source          ("RECEIPT" | "MANUAL" | "PRICE_TAG_PHOTO")
//   BigDecimal     previousPrice   (@Column "previous_price", nullable)
//   LocalDateTime  priceChangedAt  (@Column "price_changed_at", nullable)
//   LocalDateTime  updatedAt       (@Column "updated_at")
struct IngredientPrice: Codable, Identifiable {
    let id: Int
    let itemName: String?
    let price: Decimal?
    let pricingMode: PricingMode?
    let gramsPerItem: Double?
    let source: String?                // "RECEIPT" | "MANUAL" | "PRICE_TAG_PHOTO"
    let previousPrice: Decimal?
    let priceChangedAt: String?        // Java LocalDateTime timestamp — kept as String
    let updatedAt: String?             // Java LocalDateTime timestamp — kept as String
}

// Request body for POST /api/prices — Java record
//   AddPriceRequest(String itemName, BigDecimal price, String pricingMode, Double gramsPerItem)
// The server rejects a `pricingMode` other than PER_ITEM / PER_KG with 400, so
// only ever build this with `.perItem` or `.perKg` (never `.unknown`).
// gramsPerItem is optional; omitting it just leaves PER_ITEM costs unknown until supplied.
struct AddPriceRequest: Codable {
    let itemName: String
    let price: Decimal
    let pricingMode: PricingMode
    let gramsPerItem: Double?
}

// POST /api/prices/from-photo (multipart `file`, a shelf price tag) — synchronous.
// Java record `PriceTagPhotoResponse(String itemName, BigDecimal price,
//   String pricingMode, boolean saved, String rawOcrText)`. Represents "already
// saved" (auto-upserted); `rawOcrText` is the raw OCR read so the UI can show it
// and let the user re-POST a correction to /api/prices.
struct PriceTagPhotoResponse: Codable {
    let itemName: String?
    let price: Decimal?
    let pricingMode: PricingMode?
    let saved: Bool
    let rawOcrText: String?
}

// -----------------------------------------------------------------------------
// MARK: - String enums (with forward-compatible `.unknown`)
// -----------------------------------------------------------------------------

// IngredientPrice.pricingMode / AddPriceRequest.pricingMode.
enum PricingMode: String, Codable, CaseIterable {
    case perItem = "PER_ITEM"
    case perKg = "PER_KG"
    case unknown

    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = PricingMode(rawValue: raw) ?? .unknown
    }
}

// MissingIngredientPrice.reason.
//   noPriceOnFile      - no ingredient_price row for this (normalized) name at all.
//   needsGramsPerItem  - a PER_ITEM price exists but has no gramsPerItem, so a
//                        grams-based recipe quantity can't be turned into a unit count.
enum MissingPriceReason: String, Codable {
    case noPriceOnFile = "NO_PRICE_ON_FILE"
    case needsGramsPerItem = "NEEDS_GRAMS_PER_ITEM"
    case unknown

    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = MissingPriceReason(rawValue: raw) ?? .unknown
    }
}
