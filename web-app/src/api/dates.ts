// Date helpers for the backend's two string formats.
//
// The rule these exist to enforce: NEVER call `new Date("2026-09-01")` on a
// backend date. That parses as UTC midnight, so anywhere west of UTC it renders
// as 31 August. Date-only values stay strings end to end; when one must become a
// Date (for arithmetic), build it in local time from its parts.

import type { IsoDate } from '../types/common'

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** "yyyy-MM-dd" -> a Date at LOCAL midnight (not UTC). */
export function parseIsoDate(value: IsoDate): Date {
  const [y, m, d] = value.split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, d ?? 1)
}

/** Date -> "yyyy-MM-dd", using the date's LOCAL components. */
export function toIsoDate(date: Date): IsoDate {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Today, as the backend would spell it. */
export function todayIso(): IsoDate {
  return toIsoDate(new Date())
}

/** The Monday of the week containing `from` (default: this week). */
export function mondayOfWeek(from: Date = new Date()): IsoDate {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  // getDay(): 0 = Sunday. Shift Sunday back 6 days so weeks start on Monday.
  const shift = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - shift)
  return toIsoDate(d)
}

/** `iso` plus `days` days, still as "yyyy-MM-dd". */
export function addDays(iso: IsoDate, days: number): IsoDate {
  const d = parseIsoDate(iso)
  d.setDate(d.getDate() + days)
  return toIsoDate(d)
}

/** "2026-09-01" -> "Mon 1 Sep". */
export function formatShortDate(iso: IsoDate): string {
  const d = parseIsoDate(iso)
  return `${WEEKDAYS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`
}

/** "2026-09-01" -> "1 September 2026". */
export function formatLongDate(iso: IsoDate): string {
  const d = parseIsoDate(iso)
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** "2026-09-01" -> "Monday". */
export function weekdayName(iso: IsoDate): string {
  return WEEKDAYS[parseIsoDate(iso).getDay()]
}

/** Query-param format for /api/nutrition/summary, which takes LocalDateTime. */
export function startOfDayParam(iso: IsoDate): string {
  return `${iso}T00:00:00`
}

export function endOfDayParam(iso: IsoDate): string {
  return `${iso}T23:59:59`
}
