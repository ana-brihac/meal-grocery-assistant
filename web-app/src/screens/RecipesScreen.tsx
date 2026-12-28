import { useCallback, useEffect, useMemo, useState } from 'react'
import { Page } from '../layout/AppShell'
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback'
import {
  createRecipe,
  errorMessage,
  getInventory,
  getRecipe,
  getRecipes,
  searchRecipes,
  updateRecipe,
} from '../api/client'
import type { IngredientInput, Recipe, RecipeDetailResponse } from '../types/recipe'
import { formatGrams, pluralise } from '../format'
import './recipes.css'

/** A blank ingredient row. `quantity` is a string so the input can be empty while typing. */
interface DraftIngredient {
  ingredientName: string
  quantity: string
  unit: string
}

const emptyIngredient = (): DraftIngredient => ({ ingredientName: '', quantity: '', unit: 'g' })

export function RecipesScreen() {
  const [recipes, setRecipes] = useState<RecipeDetailResponse[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')

  // null = not editing. 'new' = adding. A number = editing that recipe.
  const [editing, setEditing] = useState<number | 'new' | null>(null)

  // Browsing the catalogue and asking "what can I make" hit different endpoints
  // with different result shapes (search returns bare recipes, with no
  // ingredients), so they are two modes rather than one list with a filter.
  const [mode, setMode] = useState<'browse' | 'search'>('browse')

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true)
    setError(null)
    try {
      setRecipes(await getRecipes(signal))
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

  const visible = useMemo(() => {
    if (!recipes) return []
    const q = filter.trim().toLowerCase()
    if (!q) return recipes
    // Match the recipe name or any ingredient, so "egg" finds things you can cook.
    return recipes.filter(
      (r) =>
        (r.name ?? '').toLowerCase().includes(q) ||
        r.ingredients.some((i) => (i.ingredientName ?? '').toLowerCase().includes(q)),
    )
  }, [recipes, filter])

  const editingRecipe =
    typeof editing === 'number' ? (recipes?.find((r) => r.id === editing) ?? null) : null

  return (
    <Page
      title="Recipes"
      subtitle="What meal plans are built from"
      wide
      actions={
        mode === 'browse' && editing === null ? (
          <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
            Add recipe
          </button>
        ) : undefined
      }
    >
      <div className="stack">
        <div className="segmented" role="group" aria-label="Recipes mode">
          <button
            type="button"
            aria-pressed={mode === 'browse'}
            className="segment"
            onClick={() => setMode('browse')}
          >
            All recipes
          </button>
          <button
            type="button"
            aria-pressed={mode === 'search'}
            className="segment"
            onClick={() => setMode('search')}
          >
            Cook from what I have
          </button>
        </div>

        {mode === 'search' && <SearchPanel />}

        {mode === 'browse' && editing !== null && (
          <RecipeForm
            key={editing === 'new' ? 'new' : `edit-${editing}`}
            existing={editingRecipe}
            onCancel={() => setEditing(null)}
            onSaved={async () => {
              setEditing(null)
              await load()
            }}
          />
        )}

        {mode === 'browse' &&
          (loading && !recipes ? (
              <LoadingState label="Loading recipes…" />
          ) : error ? (
            <ErrorState message={error} onRetry={() => void load()} />
          ) : !recipes || recipes.length === 0 ? (
            <EmptyState
              title="No recipes yet"
              body="Meal plans are assembled from these, so nothing can be planned until at least a few exist. Add one above — you only need a name and its ingredients in grams."
              action={
                <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
                  Add your first recipe
                </button>
              }
            />
          ) : (
            <>
              <input
                className="input"
                type="search"
                placeholder="Filter by name or ingredient…"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                aria-label="Filter recipes"
              />
              <p className="muted recipe-count">
                {filter.trim()
                  ? `${pluralise(visible.length, 'match', 'matches')} of ${recipes.length}`
                  : pluralise(recipes.length, 'recipe')}
              </p>
              <ul className="recipe-list">
                {visible.map((recipe) => (
                  <li key={recipe.id}>
                    <RecipeCard recipe={recipe} onEdit={() => setEditing(recipe.id)} />
                  </li>
                ))}
              </ul>
            </>
          ))}
      </div>
    </Page>
  )
}

// --------------------------------------------------------------------------

function RecipeCard({
  recipe,
  onEdit,
}: {
  recipe: RecipeDetailResponse
  onEdit: () => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <article className="card recipe-card">
      <header className="recipe-card-header">
        <button
          type="button"
          className="recipe-title"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
        >
          <span>{recipe.name ?? 'Untitled'}</span>
          <span className="muted recipe-sub">
            {pluralise(recipe.ingredients.length, 'ingredient')}
            {recipe.source ? ` · ${recipe.source}` : ''}
          </span>
        </button>
        <button type="button" className="btn" onClick={onEdit}>
          Edit
        </button>
      </header>

      {open && (
        <div className="recipe-body">
          <ul className="ingredient-list">
            {recipe.ingredients.map((ing) => (
              <li key={ing.id} className="ingredient-row">
                <span>{ing.ingredientName}</span>
                <span className="muted">{formatGrams(ing.quantity)}</span>
              </li>
            ))}
          </ul>
          {recipe.instructions && <p className="recipe-instructions">{recipe.instructions}</p>}
        </div>
      )}
    </article>
  )
}

// --------------------------------------------------------------------------

function RecipeForm({
  existing,
  onCancel,
  onSaved,
}: {
  existing: RecipeDetailResponse | null
  onCancel: () => void
  onSaved: () => void | Promise<void>
}) {
  const [name, setName] = useState(existing?.name ?? '')
  const [instructions, setInstructions] = useState(existing?.instructions ?? '')
  const [source, setSource] = useState(existing?.source ?? '')
  const [ingredients, setIngredients] = useState<DraftIngredient[]>(() =>
    existing && existing.ingredients.length > 0
      ? existing.ingredients.map((i) => ({
          ingredientName: i.ingredientName ?? '',
          quantity: i.quantity === null ? '' : String(i.quantity),
          unit: i.unit ?? 'g',
        }))
      : [emptyIngredient(), emptyIngredient(), emptyIngredient()],
  )
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const update = (index: number, patch: Partial<DraftIngredient>) =>
    setIngredients((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))

  const filled = ingredients.filter(
    (row) => row.ingredientName.trim() !== '' && row.quantity.trim() !== '',
  )
  const canSave = name.trim() !== '' && filled.length > 0 && !saving

  const save = async () => {
    setSaving(true)
    setSaveError(null)
    try {
      const body = {
        name: name.trim(),
        instructions: instructions.trim() || null,
        source: source.trim() || null,
        // Only rows with both a name and an amount are sent; the blank starter
        // rows are scaffolding, not data.
        ingredients: filled.map<IngredientInput>((row) => ({
          ingredientName: row.ingredientName.trim(),
          quantity: Number(row.quantity),
          unit: row.unit.trim() || 'g',
        })),
      }
      if (existing) await updateRecipe(existing.id, body)
      else await createRecipe(body)
      await onSaved()
    } catch (err) {
      setSaveError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="card recipe-form" aria-label={existing ? 'Edit recipe' : 'New recipe'}>
      <h2 className="section-title">{existing ? `Edit “${existing.name}”` : 'New recipe'}</h2>

      <label className="form-field">
        <span className="field-label">Name</span>
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Tomato pasta"
          autoFocus
        />
      </label>

      <div className="form-row">
        <label className="form-field">
          <span className="field-label">Source (optional)</span>
          <input
            className="input"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="Grandma / a cookbook / a link"
          />
        </label>
      </div>

      <fieldset className="ingredients-fieldset">
        <legend className="field-label">Ingredients</legend>
        <p className="muted form-hint">
          Amounts are in <strong>grams</strong>. The app does no unit conversion anywhere, so a
          quantity in cups or spoons would make the nutrition maths wrong — the unit box is only a
          label.
        </p>
        <ul className="ingredient-inputs">
          {ingredients.map((row, index) => (
            <li key={index} className="ingredient-input-row">
              <input
                className="input"
                value={row.ingredientName}
                onChange={(e) => update(index, { ingredientName: e.target.value })}
                placeholder="Ingredient"
                aria-label={`Ingredient ${index + 1} name`}
              />
              <input
                className="input input-qty"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={row.quantity}
                onChange={(e) => update(index, { quantity: e.target.value })}
                placeholder="grams"
                aria-label={`Ingredient ${index + 1} amount in grams`}
              />
              <button
                type="button"
                className="btn btn-danger btn-icon"
                onClick={() => setIngredients((rows) => rows.filter((_, i) => i !== index))}
                aria-label={`Remove ingredient ${index + 1}`}
                disabled={ingredients.length === 1}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="btn"
          onClick={() => setIngredients((rows) => [...rows, emptyIngredient()])}
        >
          Add ingredient
        </button>
      </fieldset>

      <label className="form-field">
        <span className="field-label">Instructions (optional)</span>
        <textarea
          className="input textarea"
          rows={4}
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="How to make it."
        />
      </label>

      {existing && (
        <p className="muted form-hint">
          Saving replaces this recipe’s ingredient list entirely — the server does not merge.
        </p>
      )}

      {saveError && <ErrorState message={saveError} />}

      <div className="form-actions">
        <button type="button" className="btn" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={!canSave}>
          {saving ? 'Saving…' : existing ? 'Save changes' : 'Add recipe'}
        </button>
      </div>
    </section>
  )
}

// --------------------------------------------------------------------------
// "Cook from what I have"
// --------------------------------------------------------------------------

/**
 * GET /api/recipes/search is stricter than it sounds: it returns only recipes
 * whose *entire* ingredient list is covered by what you pass, not recipes that
 * merely overlap. With three ingredients listed the answer is usually nothing —
 * so the panel says so up front, rather than letting an empty result read as a
 * broken request.
 *
 * `rankBy=mealHistory` re-ranks by similarity to logged meals via ml-service,
 * and falls back silently to the default order when that service is down. There
 * is therefore nothing to handle for that case, and no way to tell from the
 * response whether the ranking actually applied.
 */
function SearchPanel() {
  const [ingredients, setIngredients] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [byHistory, setByHistory] = useState(false)
  const [results, setResults] = useState<Recipe[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pantryLoading, setPantryLoading] = useState(false)

  const add = (value: string) => {
    // Normalised to lowercase because the backend matches ingredient names
    // case-insensitively — keeping the chips lowercase makes the de-duplication
    // here agree with what the server will do.
    const name = value.trim().toLowerCase()
    if (name === '') return
    setIngredients((current) => (current.includes(name) ? current : [...current, name]))
    setDraft('')
  }

  const remove = (name: string) =>
    setIngredients((current) => current.filter((entry) => entry !== name))

  /** Seed the list from the pantry — the "what can I make tonight" case. */
  const fillFromPantry = async () => {
    setPantryLoading(true)
    setError(null)
    try {
      const items = await getInventory()
      const names = items
        .map((item) => (item.name ?? '').trim().toLowerCase())
        .filter((name) => name !== '')
      setIngredients((current) => Array.from(new Set([...current, ...names])))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setPantryLoading(false)
    }
  }

  const run = async () => {
    setSearching(true)
    setError(null)
    try {
      const response = await searchRecipes(ingredients, byHistory ? 'mealHistory' : undefined)
      setResults(response.results)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSearching(false)
    }
  }

  return (
    <section className="card inline-form" aria-label="Find recipes you can make">
      <div className="search-input-row">
        <label className="form-field inline-grow">
          <span className="field-label">Ingredients you have</span>
          <input
            className="input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // Enter adds a chip rather than searching: this is deliberately
              // not a <form>, so a stray Enter while listing ingredients cannot
              // fire a search against a half-typed list.
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault()
                add(draft)
              }
            }}
            placeholder="egg, then Enter"
            aria-label="Add an ingredient you have"
          />
        </label>
        <button
          type="button"
          className="btn"
          onClick={() => add(draft)}
          disabled={draft.trim() === ''}
        >
          Add
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => void fillFromPantry()}
          disabled={pantryLoading}
        >
          {pantryLoading ? 'Loading…' : 'Use my pantry'}
        </button>
      </div>

      {ingredients.length > 0 && (
        <ul className="chip-list" aria-label="Ingredients being searched">
          {ingredients.map((name) => (
            <li key={name}>
              <button
                type="button"
                className="chip"
                onClick={() => remove(name)}
                aria-label={`Remove ${name}`}
              >
                {name} <span aria-hidden="true">✕</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <label className="rank-toggle">
        <input
          type="checkbox"
          checked={byHistory}
          onChange={(e) => setByHistory(e.target.checked)}
        />
        <span>
          Order by what I usually eat
          <span className="muted form-hint rank-hint">
            Ranks by similarity to your logged meals. Needs some nutrition history and the
            recommendation service running; without either you simply get the normal order, with
            no error.
          </span>
        </span>
      </label>

      <p className="muted form-hint">
        A recipe comes back only when <strong>every one</strong> of its ingredients is in your
        list — so naming three things usually matches nothing. Add the staples you keep around
        too, or use the pantry button.
      </p>

      {error && <ErrorState message={error} />}

      <div className="form-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void run()}
          disabled={ingredients.length === 0 || searching}
        >
          {searching ? 'Searching…' : 'Find recipes'}
        </button>
      </div>

      {results !== null &&
        (results.length === 0 ? (
          <EmptyState
            title="Nothing matches yet"
            body="No recipe is fully covered by that list. Add the staples you have on hand — oil, salt, flour — and try again: one missing ingredient is enough to exclude a recipe."
          />
        ) : (
          <div>
            <h3 className="section-title">{pluralise(results.length, 'recipe')} you can make</h3>
            <ul className="recipe-list">
              {results.map((recipe) => (
                <li key={recipe.id}>
                  <SearchResultCard recipe={recipe} />
                </li>
              ))}
            </ul>
          </div>
        ))}
    </section>
  )
}

/**
 * Search returns the Recipe entity, which has no ingredients getter — so the
 * ingredient list is fetched per recipe, and only when one is actually opened.
 */
function SearchResultCard({ recipe }: { recipe: Recipe }) {
  const [detail, setDetail] = useState<RecipeDetailResponse | null>(null)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const toggle = async () => {
    const next = !open
    setOpen(next)
    if (!next || detail !== null) return
    try {
      setDetail(await getRecipe(recipe.id))
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <article className="card recipe-card">
      <header className="recipe-card-header">
        <button
          type="button"
          className="recipe-title"
          onClick={() => void toggle()}
          aria-expanded={open}
        >
          <span>{recipe.name ?? 'Untitled'}</span>
          <span className="muted recipe-sub">{recipe.source ?? 'tap for ingredients'}</span>
        </button>
      </header>

      {open && (
        <div className="recipe-body">
          {error ? (
            <ErrorState message={error} />
          ) : detail === null ? (
            <LoadingState label="Loading ingredients…" />
          ) : (
            <>
              <ul className="ingredient-list">
                {detail.ingredients.map((ing) => (
                  <li key={ing.id} className="ingredient-row">
                    <span>{ing.ingredientName}</span>
                    <span className="muted">{formatGrams(ing.quantity)}</span>
                  </li>
                ))}
              </ul>
              {detail.instructions && <p className="recipe-instructions">{detail.instructions}</p>}
            </>
          )}
        </div>
      )}
    </article>
  )
}
