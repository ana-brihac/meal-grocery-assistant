import type { Money, IsoDateTime, PricingMode, MissingIngredientPrice } from './common'

/**
 * The wire shape for grocery lists is Java record
 * `com.yourname.mealassistant.grocerylist.dto.GroceryListResponse` — NOT the
 * GroceryListItem entity. Returned by:
 *   POST  /api/grocerylist/generate                            -> 201
 *   GET   /api/grocerylist/{mealPlanId}
 *   PATCH /api/grocerylist/items/{itemId}?purchased=true|false
 *
 * All three return the *whole* refreshed list, which is why toggling a checkbox
 * is worth doing optimistically rather than blocking on the round trip.
 *
 * Backend notes:
 *  - `costIncomplete` is true when at least one line had no usable price, so
 *    `estimatedTotalCost` is a lower bound, not a total. Those lines have a null
 *    per-item `estimatedCost`.
 *  - `stale` is true when the plan's slots changed after this list was generated.
 *  - `missingPrices` is recomputed on every response, so it shrinks as prices are
 *    added and the list is refetched — no regenerate needed.
 */
export interface GroceryListResponse {
  mealPlanId: number
  items: GroceryListLine[]
  estimatedTotalCost: Money | null
  costIncomplete: boolean
  stale: boolean
  missingPrices: MissingIngredientPrice[]
}

/**
 * Java record `GroceryListResponse.Item`.
 *
 * `quantity` is the total grams the plan's recipes require, NOT a reconciled
 * "buy exactly this much": inventory subtraction is name-match-only, because
 * inventory_items has no unit column, so amounts are never reconciled. Present
 * it as the recipe requirement.
 */
export interface GroceryListLine {
  id: number
  itemName: string | null
  quantity: number | null
  unit: string | null
  estimatedCost: Money | null
  purchased: boolean
}

/**
 * POST /api/grocerylist/generate.
 *
 * WARNING: generate always full-replaces any existing list for the plan
 * (delete-then-insert), so every `purchased` tick is lost. Never call this from
 * the checklist without an explicit confirmation.
 */
export interface GroceryListRequest {
  mealPlanId: number
}

/**
 * Java entity `com.yourname.mealassistant.pricing.IngredientPrice`
 * (@Table "ingredient_price"). Returned raw by GET /api/prices and
 * POST /api/prices (201).
 *
 * `itemName` is the normalized name (lowercased, quantity tokens stripped) and is
 * unique. `gramsPerItem` is only meaningful for PER_ITEM, and a PER_ITEM row
 * without it cannot be costed at all — that is the NEEDS_GRAMS_PER_ITEM gap.
 */
export interface IngredientPrice {
  id: number
  itemName: string | null
  price: Money | null
  pricingMode: PricingMode | null
  gramsPerItem: number | null
  source: string | null // "RECEIPT" | "MANUAL" | "PRICE_TAG_PHOTO"
  previousPrice: Money | null
  priceChangedAt: IsoDateTime | null
  updatedAt: IsoDateTime | null
}

/**
 * POST /api/prices. The server rejects a pricingMode other than PER_ITEM /
 * PER_KG with a 400. `gramsPerItem` is optional; omitting it leaves PER_ITEM
 * costs unknown until it is supplied.
 */
export interface AddPriceRequest {
  itemName: string
  price: number
  pricingMode: PricingMode
  gramsPerItem?: number | null
}

/**
 * POST /api/prices/from-photo (multipart `file`, a shelf price tag) —
 * synchronous, unlike the receipt upload. The price is already upserted when this
 * returns; `rawOcrText` is the raw read so the UI can show it and let the user
 * POST a correction to /api/prices.
 */
export interface PriceTagPhotoResponse {
  itemName: string | null
  price: Money | null
  pricingMode: PricingMode | null
  saved: boolean
  rawOcrText: string | null
}
