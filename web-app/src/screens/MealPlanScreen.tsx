import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Page } from '../layout/AppShell'
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback'
import { useActivePlanId } from '../state/activePlan'
import { errorMessage, generateMealPlan, getMealPlanHistory } from '../api/client'
import type { MealPlanResponse, PlannedSlot } from '../types/mealPlan'
import { addDays, formatLongDate, formatShortDate, mondayOfWeek, weekdayName } from '../api/dates'
import { formatMoney, formatNumber, titleCase } from '../format'
import './mealplan.css'

export function MealPlanScreen() {
  const navigate = useNavigate()
  const [activePlanId, setActivePlanId] = useActivePlanId()

  const [plans, setPlans] = useState<MealPlanResponse[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [weekStart, setWeekStart] = useState(() => addDays(mondayOfWeek(), 7))
  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)

  // Warnings are not persisted server-side — GET history and GET detail always
  // return []. So the only time they can be shown is right after the run that
  // produced them, which is why they are held here rather than read off `plans`.
  const [lastRunWarnings, setLastRunWarnings] = useState<string[]>([])

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true)
    setError(null)
    try {
      setPlans(await getMealPlanHistory(signal))
    } catch (err) {
      if (signal?.aborted) return
      setError(errorMessage(err))
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  const generate = useCallback(async () => {
    setGenerating(true)
    setGenerateError(null)
    setLastRunWarnings([])
    try {
      const plan = await generateMealPlan({ weekStartDate: weekStart })
      setLastRunWarnings(plan.warnings)
      setActivePlanId(plan.planId)
      await load()
    } catch (err) {
      setGenerateError(errorMessage(err))
    } finally {
      setGenerating(false)
    }
  }, [weekStart, setActivePlanId, load])

  const activePlan = useMemo(
    () => plans?.find((plan) => plan.planId === activePlanId) ?? null,
    [plans, activePlanId],
  )

  return (
    <Page
      title="Meal plan"
      subtitle="Generate a week, then shop it"
      wide
      actions={
        <button type="button" className="btn" onClick={() => void load()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      }
    >
      <div className="stack">
        <section className="card generate-card">
          <div className="generate-row">
            <label className="generate-field">
              <span className="field-label">Week starting</span>
              <input
                type="date"
                className="input"
                value={weekStart}
                onChange={(event) => setWeekStart(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void generate()}
              disabled={generating || !weekStart}
            >
              {generating ? 'Building the week…' : 'Generate plan'}
            </button>
          </div>
          <p className="generate-hint muted">
            Seven days of breakfast, lunch, dinner and a treat, kept inside your calorie targets
            and weekly budget. Targets come from your saved preferences, not from this form.
          </p>
        </section>

        {generateError && <ErrorState message={generateError} onRetry={() => void generate()} />}

        {lastRunWarnings.length > 0 && (
          <div className="banner banner-warning">
            <div style={{ flex: 1 }}>
              <strong>The optimiser could not satisfy everything:</strong>
              <ul className="warning-list">
                {lastRunWarnings.map((warning, index) => (
                  <li key={index}>{warning}</li>
                ))}
              </ul>
              <span className="muted">
                These are only shown once — the backend does not store them with the plan.
              </span>
            </div>
          </div>
        )}

        {activePlan && (
          <PlanDetail
            plan={activePlan}
            onShop={() => {
              setActivePlanId(activePlan.planId)
              navigate('/grocery')
            }}
          />
        )}

        <section>
          <h2 className="section-title">Plan history</h2>
          {loading && !plans ? (
            <LoadingState label="Loading plans…" />
          ) : error ? (
            <ErrorState message={error} onRetry={() => void load()} />
          ) : !plans || plans.length === 0 ? (
            <EmptyState
              title="No plans yet"
              body="Generate one above. You will need a few recipes loaded and some ingredient prices on file for the budget to mean anything."
            />
          ) : (
            <ul className="plan-list">
              {plans.map((plan) => (
                <li key={plan.planId}>
                  <button
                    type="button"
                    className={`plan-row${plan.planId === activePlanId ? ' is-active' : ''}`}
                    onClick={() => setActivePlanId(plan.planId)}
                    aria-pressed={plan.planId === activePlanId}
                  >
                    <span className="plan-week">
                      {plan.weekStartDate ? formatLongDate(plan.weekStartDate) : 'Unknown week'}
                    </span>
                    <span className="plan-meta">
                      <span className={`plan-status plan-status-${plan.status?.toLowerCase()}`}>
                        {titleCase(plan.status)}
                      </span>
                      <span className="muted">
                        {plan.slots.length} slots
                        {/* Omit a 0.00 that only means "nothing is priced yet". */}
                        {!!plan.totalEstimatedCost && ` · ${formatMoney(plan.totalEstimatedCost)}`}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Page>
  )
}

// --------------------------------------------------------------------------

function PlanDetail({ plan, onShop }: { plan: MealPlanResponse; onShop: () => void }) {
  // Slots arrive flat; the day is the unit a person thinks in.
  const days = useMemo(() => groupByDate(plan.slots), [plan.slots])
  const budget = plan.targets.weeklyBudget
  const overBudget =
    budget !== null && plan.totalEstimatedCost !== null && plan.totalEstimatedCost > budget

  // With no ingredient prices on file the cost is a flat 0 and the budget line
  // is noise pretending to be information. Show money only once something has
  // actually been costed — the plan is useful without it.
  const anyCosted = plan.slots.some((slot) => slot.costComplete)

  return (
    <section className="card plan-detail">
      <header className="plan-detail-header">
        <div>
          <h2 className="section-title">
            {plan.weekStartDate ? `Week of ${formatLongDate(plan.weekStartDate)}` : 'Selected plan'}
          </h2>
          <p className="muted">
            {plan.slots.length} meals across {days.length} days
            {anyCosted && (
              <>
                {' · '}
                <span className={overBudget ? 'over-budget' : undefined}>
                  {plan.costIncomplete && 'at least '}
                  {formatMoney(plan.totalEstimatedCost)}
                </span>
                {budget !== null && <> of {formatMoney(budget)} budget</>}
                {plan.costIncomplete && ' · some ingredients have no price on file'}
              </>
            )}
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={onShop}>
          Shop this plan
        </button>
      </header>

      <div className="day-grid">
        {days.map(([date, slots]) => (
          <article key={date} className="day-card">
            <h3 className="day-title">
              <span>{weekdayName(date)}</span>
              <span className="muted day-date">{formatShortDate(date)}</span>
            </h3>
            <ul className="slot-list">
              {slots.map((slot) => (
                <li key={slot.slotId} className="slot-row">
                  <span className="slot-type">{titleCase(slot.mealType)}</span>
                  <span className="slot-recipe">{slot.recipeName ?? '— empty —'}</span>
                  <span className="slot-kcal muted">
                    {formatNumber(slot.calorieContribution, ' kcal')}
                  </span>
                </li>
              ))}
            </ul>
            <p className="day-total muted">
              {formatNumber(
                slots.reduce((sum, slot) => sum + (slot.calorieContribution ?? 0), 0),
                ' kcal',
              )}
              {plan.targets.dailyCalorieTarget !== null && (
                <> of {formatNumber(plan.targets.dailyCalorieTarget)} target</>
              )}
            </p>
          </article>
        ))}
      </div>
    </section>
  )
}

/** Group slots by their date, preserving chronological order. */
function groupByDate(slots: PlannedSlot[]): Array<[string, PlannedSlot[]]> {
  const byDate = new Map<string, PlannedSlot[]>()
  for (const slot of slots) {
    const bucket = byDate.get(slot.date)
    if (bucket) bucket.push(slot)
    else byDate.set(slot.date, [slot])
  }
  return [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b))
}
