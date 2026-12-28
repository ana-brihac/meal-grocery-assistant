import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Page } from '../layout/AppShell'
import { ConfirmInline, EmptyState, ErrorState, LoadingState } from '../components/Feedback'
import { useActivePlanId } from '../state/activePlan'
import {
  errorMessage,
  generateGroceryList,
  getGroceryList,
  setGroceryListItemPurchased,
} from '../api/client'
import type { GroceryListResponse } from '../types/groceryList'
import { formatGrams, formatMoney } from '../format'
import './grocery.css'

export function GroceryListScreen() {
  const [planId] = useActivePlanId()
  const [list, setList] = useState<GroceryListResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Errors from a checkbox toggle are shown separately from a failed load: the
  // list on screen is still good, only the one tick failed.
  const [toggleError, setToggleError] = useState<string | null>(null)
  const [confirmingRegenerate, setConfirmingRegenerate] = useState(false)
  const [regenerating, setRegenerating] = useState(false)

  // Guards against an out-of-order PATCH response overwriting a newer tick: each
  // toggle bumps the counter, and only the latest response is allowed to win.
  const toggleSeq = useRef(0)

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (planId === null) return
      setLoading(true)
      setError(null)
      try {
        setList(await getGroceryList(planId, signal))
      } catch (err) {
        if (signal?.aborted) return
        setList(null)
        setError(errorMessage(err))
      } finally {
        if (!signal?.aborted) setLoading(false)
      }
    },
    [planId],
  )

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  /**
   * Optimistic toggle. Every PATCH returns the entire refreshed list, so waiting
   * for the round trip would make each tap feel stuck — which matters most in a
   * shop, on bad signal. Flip locally, send, reconcile; roll back on failure.
   */
  const toggle = useCallback(
    async (itemId: number, purchased: boolean) => {
      const seq = ++toggleSeq.current
      setToggleError(null)
      setList((current) =>
        current
          ? {
              ...current,
              items: current.items.map((item) =>
                item.id === itemId ? { ...item, purchased } : item,
              ),
            }
          : current,
      )

      try {
        const fresh = await setGroceryListItemPurchased(itemId, purchased)
        // A slower earlier request must not clobber a later tick.
        if (seq === toggleSeq.current) setList(fresh)
      } catch (err) {
        // Roll the optimistic flip back, so the UI never claims something is in
        // the trolley when the server disagrees.
        setList((current) =>
          current
            ? {
                ...current,
                items: current.items.map((item) =>
                  item.id === itemId ? { ...item, purchased: !purchased } : item,
                ),
              }
            : current,
        )
        setToggleError(errorMessage(err))
      }
    },
    [],
  )

  const regenerate = useCallback(async () => {
    if (planId === null) return
    setRegenerating(true)
    setToggleError(null)
    try {
      setList(await generateGroceryList({ mealPlanId: planId }))
      setConfirmingRegenerate(false)
    } catch (err) {
      setToggleError(errorMessage(err))
    } finally {
      setRegenerating(false)
    }
  }, [planId])

  if (planId === null) {
    return (
      <Page title="Grocery list">
        <EmptyState
          title="No meal plan chosen yet"
          body="A grocery list is built from a week's meal plan. Generate or pick a plan first, then come back here to shop it."
          action={
            <Link className="btn btn-primary" to="/plan">
              Go to Meal Plan
            </Link>
          }
        />
      </Page>
    )
  }

  if (loading && !list) {
    return (
      <Page title="Grocery list">
        <LoadingState label="Loading your list…" />
      </Page>
    )
  }

  if (error && !list) {
    return (
      <Page title="Grocery list">
        <ErrorState message={error} onRetry={() => void load()} />
      </Page>
    )
  }

  if (!list) return null

  const remaining = list.items.filter((item) => !item.purchased).length
  const total = list.items.length

  // Prices are optional. With none on file at all, every cost figure would read
  // "—" and the total would be a meaningless 0.00, and a "no price on file"
  // panel naming every single ingredient is pure noise rather than a prompt.
  // So: hide money entirely until at least one thing is priced. The checklist
  // itself — the part you use in the shop — does not need prices to work.
  const anyPriced = list.items.some((item) => item.estimatedCost !== null)

  return (
    <Page
      title="Grocery list"
      subtitle={`Plan #${list.mealPlanId}`}
      actions={
        <button type="button" className="btn" onClick={() => void load()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      }
    >
      <div className="stack">
        {total > 0 && (
          <div className="card progress-card">
            <div className="progress-line">
              <span className="progress-count">
                {remaining === 0 ? 'All done' : `${remaining} of ${total} left`}
              </span>
              {anyPriced && (
                <span className="progress-cost">
                  {/* An un-priced line makes the total a floor, not a total. */}
                  {list.costIncomplete && <span className="muted">at least </span>}
                  {formatMoney(list.estimatedTotalCost)}
                </span>
              )}
            </div>
            <div
              className="progress-track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={total - remaining}
              aria-label="Items picked up"
            >
              <div
                className="progress-fill"
                style={{ width: `${total === 0 ? 0 : ((total - remaining) / total) * 100}%` }}
              />
            </div>
          </div>
        )}

        {toggleError && <ErrorState message={toggleError} />}

        {/* Nothing priced at all. Listing every ingredient as "no price" would
            be noise, but now that there is a form to fill, one line pointing at
            it is worth showing. */}
        {!anyPriced && total > 0 && (
          <div className="banner banner-info">
            <span style={{ flex: 1 }}>
              Nothing is priced yet, so costs and the weekly budget stay hidden.
            </span>
            <Link className="btn" to="/inventory?tab=prices">
              Add prices
            </Link>
          </div>
        )}

        {list.stale && (
          <div className="banner banner-warning">
            <span style={{ flex: 1 }}>
              The meal plan changed after this list was made, so it may be missing something.
            </span>
            {!confirmingRegenerate && (
              <button
                type="button"
                className="btn"
                onClick={() => setConfirmingRegenerate(true)}
              >
                Rebuild list
              </button>
            )}
          </div>
        )}

        {confirmingRegenerate && (
          <ConfirmInline
            question="Rebuild the list from the plan?"
            detail="Everything you have already ticked off will be unticked — the list is rebuilt from scratch."
            confirmLabel="Rebuild and lose ticks"
            busy={regenerating}
            onConfirm={() => void regenerate()}
            onCancel={() => setConfirmingRegenerate(false)}
          />
        )}

        <div className="grocery-columns">
          <section aria-label="Shopping list">
            {list.items.length === 0 ? (
              // The backend returns an empty list both when none has been
              // generated yet and when inventory covered everything — the two
              // are indistinguishable on the wire, so say so rather than
              // guessing. Building here is safe: there are no ticks to lose.
              <EmptyState
                title="Nothing in the list yet"
                body="Either this plan has not been turned into a list, or everything it needs already matches something in your pantry. Building it again is safe — there is nothing ticked to lose."
                action={
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void regenerate()}
                    disabled={regenerating}
                  >
                    {regenerating ? 'Building…' : 'Build list from plan'}
                  </button>
                }
              />
            ) : (
              <ul className="check-list">
                {list.items.map((item) => (
                  <li key={item.id}>
                    <label className={`check-row${item.purchased ? ' is-checked' : ''}`}>
                      <input
                        type="checkbox"
                        className="check-box"
                        checked={item.purchased}
                        onChange={(event) => void toggle(item.id, event.target.checked)}
                      />
                      <span className="check-name">{item.itemName ?? 'Unnamed item'}</span>
                      <span className="check-meta">
                        {/* Grams the recipes call for — NOT a reconciled "buy
                            this much": inventory subtraction is name-match only,
                            with no amount maths anywhere in the backend. */}
                        <span className="check-qty" title="Amount the recipes call for">
                          {formatGrams(item.quantity)}
                        </span>
                        {anyPriced && (
                          <span className="check-cost">{formatMoney(item.estimatedCost)}</span>
                        )}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Only worth showing once some prices exist — then a gap is genuinely
              actionable. With nothing priced at all it would just list every
              ingredient, which tells you nothing you did not already know. */}
          {anyPriced && list.missingPrices.length > 0 && (
            <aside className="card missing-prices" aria-label="Missing prices">
              <h2 className="missing-title">No price on file</h2>
              <p className="missing-intro">
                These are not costed, so the total above is under-counting. Add a price and refresh
                — no need to rebuild the list.
              </p>
              <ul className="missing-list">
                {list.missingPrices.map((gap, index) => (
                  <li key={`${gap.ingredientName}-${index}`} className="missing-row">
                    <span className="missing-name">
                      {gap.ingredientName ?? 'Unnamed ingredient'}
                      <span className="missing-reason">
                        {gap.reason === 'NEEDS_GRAMS_PER_ITEM'
                          ? 'needs a weight per item'
                          : 'no price yet'}
                      </span>
                    </span>
                    {/* Opens the Pantry price form with this name already in
                        it — mid-shop, retyping an OCR'd ingredient name is the
                        step that gets skipped. */}
                    <Link
                      className="btn missing-fix"
                      to={`/inventory?tab=prices&name=${encodeURIComponent(
                        gap.ingredientName ?? '',
                      )}`}
                    >
                      Add
                    </Link>
                  </li>
                ))}
              </ul>
            </aside>
          )}
        </div>
      </div>
    </Page>
  )
}
