// Shared wire-format conventions for every DTO in this folder.
//
// These rules are ported from the iOS client's S1 decisions (ios-app was removed
// in favour of this web app); they describe how the Spring Boot backend actually
// serializes, so changing one here means changing it on the Java side too.
//
//  * MONEY — Java `BigDecimal` arrives as a JSON number. TypeScript has no
//    decimal type, so it lands in `number`. Format with `formatMoney()` at the
//    point of display; never accumulate floats and round at the end.
//
//  * DATE-ONLY — Java `LocalDate` arrives as "yyyy-MM-dd". Kept as `IsoDate`
//    (a string) rather than `Date`, because `new Date("2026-09-01")` parses as
//    UTC midnight and renders as the *previous day* anywhere west of UTC.
//    Use the helpers in ../api/dates.ts.
//
//  * TIMESTAMP — Java `LocalDateTime` arrives as "yyyy-MM-ddTHH:mm:ss" with no
//    offset. It is wall-clock time with no timezone attached, so it also stays a
//    string; only parse it if a screen genuinely needs a Date.
//
//  * STRING ENUMS — modelled as a union plus a catch-all, so an unrecognised
//    server value degrades instead of breaking the screen.

/** Java `LocalDate`, wire format "yyyy-MM-dd". */
export type IsoDate = string

/** Java `LocalDateTime`, wire format "yyyy-MM-ddTHH:mm:ss" — no offset. */
export type IsoDateTime = string

/** Java `BigDecimal`. See the money note above. */
export type Money = number

/** `IngredientPrice.pricingMode` / `AddPriceRequest.pricingMode`. */
export type PricingMode = 'PER_ITEM' | 'PER_KG'

/**
 * `MissingIngredientPrice.reason`:
 *  - NO_PRICE_ON_FILE    no ingredient_price row for this normalized name at all.
 *  - NEEDS_GRAMS_PER_ITEM a PER_ITEM price exists but has no gramsPerItem, so a
 *    grams-based recipe quantity cannot be converted into a unit count.
 * The `(string & {})` arm keeps unknown future values assignable without widening
 * the type to plain `string` (autocomplete still offers the two known members).
 */
export type MissingPriceReason =
  | 'NO_PRICE_ON_FILE'
  | 'NEEDS_GRAMS_PER_ITEM'
  | (string & {})

/**
 * Java record `com.yourname.mealassistant.common.dto.MissingIngredientPrice`.
 * Recomputed on every grocery-list response, so it shrinks as prices are added
 * and the list is refetched — no regenerate needed.
 */
export interface MissingIngredientPrice {
  ingredientName: string | null
  reason: MissingPriceReason | null
}
