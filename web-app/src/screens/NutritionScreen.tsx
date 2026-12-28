import { useCallback, useEffect, useMemo, useState } from 'react'
import { Page } from '../layout/AppShell'
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback'
import {
  errorMessage,
  getNutritionCalendar,
  getPreferences,
  getRecipes,
  logMeal,
  logRecipe,
  updatePreferences,
} from '../api/client'
import { CURRENT_USER_ID } from '../api/config'
import type { DailyNutritionSummary } from '../types/nutrition'
import type { UserPreference } from '../types/preferences'
import type { RecipeDetailResponse } from '../types/recipe'
import type { IsoDate } from '../types/common'
import { formatGrams, formatNumber, pluralise } from '../format'
import { addDays, formatShortDate, mondayOfWeek, todayIso, weekdayName } from '../api/dates'
import './nutrition.css'

/**
 * Everything here reads GET /api/nutrition/calendar, not /summary.
 *
 * The two disagree on purpose: /log-recipe writes rows with a null userId, and
 * /summary filters by userId — so a week of logged recipes shows up in the
 * calendar and is invisible in the summary. Since this screen's whole job is
 * "what did I actually eat", the calendar is the honest source, and day totals
 * below are summed from it rather than fetched.
 */
export function NutritionScreen() {
  // Which week is on screen. The calendar is per-day, so a week is the unit that
  // fits a phone column and still shows a pattern.
  const [weekStart, setWeekStart] = useState<IsoDate>(() => mondayOfWeek())
  const weekEnd = addDays(weekStart, 6)

  const [days, setDays] = useState<DailyNutritionSummary[] | null>(null)
  const [prefs, setPrefs] = useState<UserPreference | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true)
      setError(null)
      try {
        // Targets only change when edited, but they are one small request and
        // fetching both together keeps the screen consistent after a save.
        const [calendar, preferences] = await Promise.all([
          getNutritionCalendar(weekStart, weekEnd, signal),
          getPreferences(signal),
        ])
        setDays(calendar)
        setPrefs(preferences)
      } catch (err) {
        if (signal?.aborted) return
        setError(errorMessage(err))
      } finally {
        if (!signal?.aborted) setLoading(false)
      }
    },
    [weekStart, weekEnd],
  )

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  const totals = useMemo(() => {
    const logged = (days ?? []).filter((day) => (day.entries?.length ?? 0) > 0)
    return {
      calories: (days ?? []).reduce((sum, day) => sum + (day.totalCalories ?? 0), 0),
      protein: (days ?? []).reduce((sum, day) => sum + (day.totalProtein ?? 0), 0),
      fiber: (days ?? []).reduce((sum, day) => sum + (day.totalFiber ?? 0), 0),
      loggedDays: logged.length,
    }
  }, [days])

  const isThisWeek = weekStart === mondayOfWeek()
  const anythingLogged = totals.loggedDays > 0

  return (
    <Page
      title="Nutrition"
      subtitle="What you have eaten"
      wide
      actions={
        <button type="button" className="btn" onClick={() => void load()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      }
    >
      <div className="stack">
        <LogForm onLogged={() => void load()} />

        <div className="week-nav">
          <button
            type="button"
            className="btn"
            onClick={() => setWeekStart(addDays(weekStart, -7))}
          >
            ← Earlier
          </button>
          <span className="week-label">
            {isThisWeek ? 'This week' : `${formatShortDate(weekStart)} – ${formatShortDate(weekEnd)}`}
          </span>
          <button
            type="button"
            className="btn"
            onClick={() => setWeekStart(addDays(weekStart, 7))}
            /* No forward past the current week — the calendar would be empty by
               definition, which reads as a bug rather than as "not yet". */
            disabled={isThisWeek}
          >
            Later →
          </button>
        </div>

        {loading && !days ? (
          <LoadingState label="Loading what you ate…" />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : !anythingLogged ? (
          <EmptyState
            title={isThisWeek ? 'Nothing logged this week' : 'Nothing logged that week'}
            body="Log a meal above and it appears here. Logging also feeds recipe ranking: with some history on file, Recipes can sort suggestions by what you actually tend to eat."
          />
        ) : (
          <>
            <WeekTotals totals={totals} prefs={prefs} />
            <section aria-label="Daily breakdown">
              <h2 className="section-title">Day by day</h2>
              <ul className="day-list">
                {(days ?? []).map((day) => (
                  <li key={day.date}>
                    <DayCard day={day} target={prefs?.calories ?? null} />
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}

        <TargetsCard prefs={prefs} onSaved={() => void load()} />
      </div>
    </Page>
  )
}

// --------------------------------------------------------------------------

function WeekTotals({
  totals,
  prefs,
}: {
  totals: { calories: number; protein: number; fiber: number; loggedDays: number }
  prefs: UserPreference | null
}) {
  // Compared against the days that actually have logs, not a flat seven: a week
  // logged on three days is not "57% of target", it is three days' worth.
  const n = totals.loggedDays
  const perDay = (total: number) => (n === 0 ? 0 : total / n)

  return (
    <section className="card totals-card" aria-label="Week totals">
      <h2 className="section-title upload-title">
        Daily average over {pluralise(n, 'logged day')}
      </h2>
      <dl className="totals-grid">
        <Stat
          label="Calories"
          value={formatNumber(perDay(totals.calories))}
          target={prefs?.calories ?? null}
          actual={perDay(totals.calories)}
        />
        <Stat
          label="Protein"
          value={formatNumber(perDay(totals.protein), ' g')}
          target={prefs?.protein ?? null}
          actual={perDay(totals.protein)}
        />
        <Stat
          label="Fiber"
          value={formatNumber(perDay(totals.fiber), ' g')}
          target={prefs?.fiber ?? null}
          actual={perDay(totals.fiber)}
        />
      </dl>
      <p className="muted form-hint">
        Summed from the calendar, which counts both hand-logged meals and logged recipes. The
        separate spending/nutrition summary endpoint filters by user id and so misses recipe rows
        entirely — that is why this screen does not use it.
      </p>
    </section>
  )
}

function Stat({
  label,
  value,
  target,
  actual,
}: {
  label: string
  value: string
  target: number | null
  actual: number
}) {
  // Within a tenth of the target counts as met — these are estimates from a
  // food database, and implying more precision than that would be false.
  const ratio = target && target > 0 ? actual / target : null
  const state = ratio === null ? 'none' : ratio >= 0.9 ? 'met' : ratio >= 0.6 ? 'near' : 'low'

  return (
    <div className="stat">
      <dt className="field-label">{label}</dt>
      <dd className="stat-value">{value}</dd>
      {target !== null && target > 0 && (
        <>
          <div
            className="stat-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={target}
            aria-valuenow={Math.round(actual)}
            aria-label={`${label} against a target of ${target}`}
          >
            <div
              className={`stat-fill stat-fill-${state}`}
              style={{ width: `${Math.min(100, (ratio ?? 0) * 100)}%` }}
            />
          </div>
          <span className="muted stat-target">of {formatNumber(target)} target</span>
        </>
      )}
    </div>
  )
}

function DayCard({ day, target }: { day: DailyNutritionSummary; target: number | null }) {
  const [open, setOpen] = useState(false)
  const entries = day.entries ?? []
  const isToday = day.date === todayIso()
  const ratio = target && target > 0 ? (day.totalCalories ?? 0) / target : null

  return (
    <article className={`card day-card${isToday ? ' day-card-today' : ''}`}>
      <button
        type="button"
        className="day-header"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        /* Nothing to expand on an empty day, but the row still renders so a gap
           in the week is visible rather than silently skipped. */
        disabled={entries.length === 0}
      >
        <span className="day-name">
          {weekdayName(day.date)}
          {isToday && <span className="day-today-badge">today</span>}
        </span>
        <span className="day-figures">
          <span className="day-calories">{formatNumber(day.totalCalories)} kcal</span>
          <span className="muted day-macros">
            {entries.length === 0
              ? 'nothing logged'
              : `${formatNumber(day.totalProtein, 'g')} protein · ${formatNumber(
                  day.totalFiber,
                  'g',
                )} fiber · ${pluralise(entries.length, 'entry', 'entries')}`}
          </span>
        </span>
      </button>

      {ratio !== null && entries.length > 0 && (
        <div className="day-track" aria-hidden="true">
          <div className="day-fill" style={{ width: `${Math.min(100, ratio * 100)}%` }} />
        </div>
      )}

      {open && entries.length > 0 && (
        <ul className="entry-list">
          {entries.map((entry, index) => (
            <li key={`${entry.itemName}-${index}`} className="entry-row">
              <span className="entry-name">
                {entry.itemName ?? 'Unnamed'}
                {/* Recipe-sourced rows are one per ingredient, all tagged with
                    the same recipe — worth naming so the repetition makes sense. */}
                {entry.recipeName && (
                  <span className="muted entry-recipe"> from {entry.recipeName}</span>
                )}
              </span>
              <span className="muted entry-meta">
                {formatGrams(entry.quantityGrams)} · {formatNumber(entry.calories)} kcal
              </span>
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}

// --------------------------------------------------------------------------

/** Hand-logged meal or a whole recipe — two endpoints, one form. */
function LogForm({ onLogged }: { onLogged: () => void }) {
  const [mode, setMode] = useState<'meal' | 'recipe'>('meal')
  const [itemName, setItemName] = useState('')
  const [grams, setGrams] = useState('')
  const [recipeId, setRecipeId] = useState('')
  const [servings, setServings] = useState('1')
  const [recipes, setRecipes] = useState<RecipeDetailResponse[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  // Only fetched when the recipe mode is actually opened.
  useEffect(() => {
    if (mode !== 'recipe' || recipes !== null) return
    const controller = new AbortController()
    getRecipes(controller.signal)
      .then(setRecipes)
      .catch((err) => {
        if (!controller.signal.aborted) setError(errorMessage(err))
      })
    return () => controller.abort()
  }, [mode, recipes])

  const canSave =
    !saving &&
    (mode === 'meal'
      ? itemName.trim() !== '' && grams.trim() !== ''
      : recipeId !== '' && servings.trim() !== '')

  const save = async () => {
    setSaving(true)
    setError(null)
    setDone(null)
    try {
      if (mode === 'meal') {
        await logMeal({
          userId: CURRENT_USER_ID,
          itemName: itemName.trim(),
          quantityGrams: Number(grams),
        })
        setDone(`Logged ${grams} g of ${itemName.trim()}.`)
        setItemName('')
        setGrams('')
      } else {
        await logRecipe({ recipeId: Number(recipeId), servings: Number(servings) })
        const name = recipes?.find((r) => r.id === Number(recipeId))?.name ?? 'that recipe'
        setDone(`Logged ${pluralise(Number(servings), 'serving')} of ${name}.`)
      }
      onLogged()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className="card inline-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (canSave) void save()
      }}
      aria-label="Log what you ate"
    >
      <h2 className="section-title upload-title">Log what you ate</h2>

      <div className="segmented" role="group" aria-label="What to log">
        <button
          type="button"
          aria-pressed={mode === 'meal'}
          className="segment"
          onClick={() => setMode('meal')}
        >
          An ingredient
        </button>
        <button
          type="button"
          aria-pressed={mode === 'recipe'}
          className="segment"
          onClick={() => setMode('recipe')}
        >
          A recipe
        </button>
      </div>

      {mode === 'meal' ? (
        <div className="inline-form-row">
          <label className="form-field inline-grow">
            <span className="field-label">Food</span>
            <input
              className="input"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="banana"
            />
          </label>
          <label className="form-field inline-qty">
            <span className="field-label">Grams</span>
            <input
              className="input input-qty"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={grams}
              onChange={(e) => setGrams(e.target.value)}
              placeholder="118"
            />
          </label>
          <button type="submit" className="btn btn-primary inline-submit" disabled={!canSave}>
            {saving ? 'Logging…' : 'Log'}
          </button>
        </div>
      ) : (
        <div className="inline-form-row">
          <label className="form-field inline-grow">
            <span className="field-label">Recipe</span>
            <select
              className="input"
              value={recipeId}
              onChange={(e) => setRecipeId(e.target.value)}
              disabled={recipes === null}
            >
              <option value="">{recipes === null ? 'Loading…' : 'Pick one…'}</option>
              {(recipes ?? []).map((recipe) => (
                <option key={recipe.id} value={recipe.id}>
                  {recipe.name ?? `Recipe ${recipe.id}`}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field inline-qty">
            <span className="field-label">Servings</span>
            <input
              className="input input-qty"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={servings}
              onChange={(e) => setServings(e.target.value)}
            />
          </label>
          <button type="submit" className="btn btn-primary inline-submit" disabled={!canSave}>
            {saving ? 'Logging…' : 'Log'}
          </button>
        </div>
      )}

      <p className="muted form-hint">
        {mode === 'meal'
          ? 'Nutrition is looked up by name from a food database, so a plain name works best — “chicken breast” rather than a brand. The first lookup for a new food is slow; after that it is cached.'
          : 'This logs one row per ingredient, each scaled by servings — so the day below lists the ingredients, not the recipe name alone.'}
      </p>

      {done && (
        <div className="banner banner-info">
          <span style={{ flex: 1 }}>{done}</span>
        </div>
      )}
      {error && <ErrorState message={error} />}
    </form>
  )
}

// --------------------------------------------------------------------------

/**
 * The targets the bars above are measured against — and the same row the meal
 * planner reads for its calorie band, macro floors, weekly budget and meal-prep
 * batching. There was no UI for any of it, so a plan could only ever be built
 * against the server's 2000 / 100 / 30 / 100 fallback.
 */
function TargetsCard({ prefs, onSaved }: { prefs: UserPreference | null; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [calories, setCalories] = useState('')
  const [protein, setProtein] = useState('')
  const [fiber, setFiber] = useState('')
  const [budget, setBudget] = useState('')
  const [batchSize, setBatchSize] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Fill the form from the server's values when it is opened, so editing starts
  // from what is actually stored rather than from blank boxes.
  const openEditor = () => {
    setCalories(prefs?.calories?.toString() ?? '')
    setProtein(prefs?.protein?.toString() ?? '')
    setFiber(prefs?.fiber?.toString() ?? '')
    setBudget(prefs?.weeklyBudget?.toString() ?? '')
    setBatchSize(prefs?.mealPrepBatchSize?.toString() ?? '')
    setError(null)
    setOpen(true)
  }

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      const toNumber = (value: string) => (value.trim() === '' ? null : Number(value))
      await updatePreferences({
        id: prefs?.id ?? null,
        calories: toNumber(calories),
        protein: toNumber(protein),
        fiber: toNumber(fiber),
        weeklyBudget: toNumber(budget),
        // Sent explicitly even when unchanged: omitting it leaves the stored
        // value alone server-side, which would silently ignore a clear.
        mealPrepBatchSize: toNumber(batchSize),
      })
      setOpen(false)
      onSaved()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  if (!open) {
    return (
      <section className="card upload-card" aria-label="Targets">
        <div className="upload-main">
          <div>
            <h2 className="section-title upload-title">Targets</h2>
            <p className="muted form-hint">
              {prefs
                ? `${formatNumber(prefs.calories)} kcal · ${formatNumber(
                    prefs.protein,
                    'g',
                  )} protein · ${formatNumber(prefs.fiber, 'g')} fiber · ${formatNumber(
                    prefs.weeklyBudget,
                  )} a week · cook once for ${pluralise(prefs.mealPrepBatchSize ?? 1, 'meal')}`
                : 'Not loaded.'}
            </p>
          </div>
          <button type="button" className="btn" onClick={openEditor} disabled={!prefs}>
            Edit
          </button>
        </div>
      </section>
    )
  }

  return (
    <form
      className="card inline-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (!saving) void save()
      }}
      aria-label="Edit targets"
    >
      <h2 className="section-title upload-title">Targets</h2>
      <div className="targets-grid">
        <label className="form-field">
          <span className="field-label">Calories a day</span>
          <input
            className="input input-qty"
            type="number"
            inputMode="numeric"
            min="0"
            value={calories}
            onChange={(e) => setCalories(e.target.value)}
          />
        </label>
        <label className="form-field">
          <span className="field-label">Protein (g)</span>
          <input
            className="input input-qty"
            type="number"
            inputMode="numeric"
            min="0"
            value={protein}
            onChange={(e) => setProtein(e.target.value)}
          />
        </label>
        <label className="form-field">
          <span className="field-label">Fiber (g)</span>
          <input
            className="input input-qty"
            type="number"
            inputMode="numeric"
            min="0"
            value={fiber}
            onChange={(e) => setFiber(e.target.value)}
          />
        </label>
        <label className="form-field">
          <span className="field-label">Weekly budget</span>
          <input
            className="input input-qty"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
          />
        </label>
        <label className="form-field">
          <span className="field-label">Cook once, eat N</span>
          <input
            className="input input-qty"
            type="number"
            inputMode="numeric"
            min="1"
            value={batchSize}
            onChange={(e) => setBatchSize(e.target.value)}
          />
        </label>
      </div>
      <p className="muted form-hint">
        The meal planner reads all five: calories within ±100 a day, protein and fiber as floors,
        the budget as a ceiling for the week, and “cook once, eat N” to let one cooked recipe fill
        that many consecutive same-meal slots. Changing them affects the <em>next</em> plan — plans
        already generated keep the targets they were built against.
      </p>
      {error && <ErrorState message={error} />}
      <div className="form-actions">
        <button type="button" className="btn" onClick={() => setOpen(false)} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save targets'}
        </button>
      </div>
    </form>
  )
}
