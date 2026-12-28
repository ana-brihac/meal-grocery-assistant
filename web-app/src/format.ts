// Display formatting. Kept separate from the DTO types so the rounding rules
// live in one place.

import type { Money } from './types/common'

/**
 * Java BigDecimal arrives as a JSON number, so money lands in a float. Round at
 * the point of display and never earlier — summing rounded values drifts.
 *
 * Currency is deliberately not symbolised: the backend stores a bare NUMERIC
 * with no currency column, so stamping a symbol here would be inventing
 * information the server does not have.
 */
export function formatMoney(value: Money | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return value.toFixed(2)
}

/**
 * Grocery-list and recipe quantities are grams throughout — there is no
 * unit-conversion logic anywhere in this app, and `unit` is a display-only
 * label. Show kg past 1000 g so a week of shopping stays readable.
 */
export function formatGrams(grams: number | null | undefined): string {
  if (grams === null || grams === undefined) return '—'
  if (grams >= 1000) {
    const kg = grams / 1000
    return `${kg % 1 === 0 ? kg.toFixed(0) : kg.toFixed(2)} kg`
  }
  return `${Math.round(grams)} g`
}

/** Macros and calories: whole numbers are plenty of precision for an estimate. */
export function formatNumber(value: number | null | undefined, suffix = ''): string {
  if (value === null || value === undefined) return '—'
  return `${Math.round(value)}${suffix}`
}

/** "BREAKFAST" -> "Breakfast". Meal types are free strings server-side. */
export function titleCase(value: string | null | undefined): string {
  if (!value) return ''
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase()
}

/** "7 items" / "1 item" */
export function pluralise(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`
}
