import { useCallback, useEffect, useState } from 'react'

// Which meal plan the grocery list is currently shopping.
//
// The backend has no notion of a "current" plan — a grocery list is addressed by
// meal_plan_id, and plan history is just a list. So the choice is the client's,
// and it lives in localStorage: picking a plan on the Meal Plan tab and then
// switching to the Grocery tab has to survive the navigation, and coming back to
// the app in the shop the next day has to land on the same list.

const STORAGE_KEY = 'pantry.activePlanId'

function read(): number | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? parsed : null
  } catch {
    // Private mode / blocked site data. Not worth failing a render over.
    return null
  }
}

function write(planId: number | null) {
  try {
    if (planId === null) window.localStorage.removeItem(STORAGE_KEY)
    else window.localStorage.setItem(STORAGE_KEY, String(planId))
  } catch {
    // Ignore — the in-memory state still works for this session.
  }
}

/** Fired on the same tab, since the `storage` event only reaches other tabs. */
const CHANGE_EVENT = 'pantry:active-plan-change'

export function useActivePlanId(): [number | null, (planId: number | null) => void] {
  const [planId, setPlanId] = useState<number | null>(read)

  useEffect(() => {
    const sync = () => setPlanId(read())
    window.addEventListener(CHANGE_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const update = useCallback((next: number | null) => {
    write(next)
    setPlanId(next)
    window.dispatchEvent(new Event(CHANGE_EVENT))
  }, [])

  return [planId, update]
}
