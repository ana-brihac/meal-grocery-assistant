import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Page } from '../layout/AppShell'
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback'
import {
  addInventoryItem,
  addPrice,
  addPriceFromPhoto,
  errorMessage,
  getInventory,
  getPrices,
  uploadReceipt,
} from '../api/client'
import type { InventoryItem } from '../types/inventory'
import type { IngredientPrice, PriceTagPhotoResponse } from '../types/groceryList'
import type { PricingMode } from '../types/common'
import { formatGrams, formatMoney, pluralise } from '../format'
import { formatShortDate, parseIsoDate, todayIso } from '../api/dates'
import './pantry.css'

/**
 * Two catalogues live here rather than on separate tabs: what you have
 * (inventory_items) and what things cost (ingredient_price). They are different
 * tables, but both answer "what does the planner know about my shelves", and a
 * sixth entry in the nav would crowd the phone tab bar for a screen used far
 * less often than the checklist.
 *
 * The sub-tab is in the URL (?tab=prices) so the grocery list can deep-link
 * straight to the price form for an ingredient it could not cost — see the
 * `?tab=prices&name=...` link in GroceryListScreen.
 */
type Tab = 'items' | 'prices'

export function PantryScreen() {
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'prices' ? 'prices' : 'items'

  const setTab = (next: Tab) => {
    const updated = new URLSearchParams(params)
    if (next === 'items') {
      updated.delete('tab')
      updated.delete('name')
    } else {
      updated.set('tab', next)
    }
    // replace, so flipping sub-tabs does not pile up back-button entries.
    setParams(updated, { replace: true })
  }

  return (
    <Page
      title="Pantry"
      subtitle={tab === 'items' ? 'What you already have' : 'What things cost'}
      wide
    >
      <div className="stack">
        <div className="segmented" role="group" aria-label="Pantry section">
          <button
            type="button"
            aria-pressed={tab === 'items'}
            className="segment"
            onClick={() => setTab('items')}
          >
            Items
          </button>
          <button
            type="button"
            aria-pressed={tab === 'prices'}
            className="segment"
            onClick={() => setTab('prices')}
          >
            Prices
          </button>
        </div>

        {tab === 'items' ? <ItemsTab /> : <PricesTab prefillName={params.get('name')} />}
      </div>
    </Page>
  )
}

// ==========================================================================
// Items — inventory_items
// ==========================================================================

function ItemsTab() {
  const [items, setItems] = useState<InventoryItem[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true)
    setError(null)
    try {
      setItems(await getInventory(signal))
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

  // Expiring soonest first, then everything undated by name. That is the order
  // which answers "what do I need to use up".
  const sorted = useMemo(() => {
    if (!items) return []
    return [...items].sort((a, b) => {
      if (a.expiryDate && b.expiryDate) return a.expiryDate.localeCompare(b.expiryDate)
      if (a.expiryDate) return -1
      if (b.expiryDate) return 1
      return (a.name ?? '').localeCompare(b.name ?? '')
    })
  }, [items])

  return (
    <>
      <ReceiptUploadCard onUploaded={() => void load()} />
      <AddItemForm onAdded={() => void load()} />

      {loading && !items ? (
        <LoadingState label="Loading your pantry…" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : sorted.length === 0 ? (
        <EmptyState
          title="Nothing in the pantry"
          body="Add something by hand above, or photograph a receipt and let it fill itself in. The grocery list subtracts whatever is here, so anything you leave out just gets bought twice."
        />
      ) : (
        <section aria-label="Pantry items">
          <h2 className="section-title">{pluralise(sorted.length, 'item')}</h2>
          <ul className="pantry-list">
            {sorted.map((item) => (
              <li key={item.id}>
                <ItemRow item={item} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

/** null when there is no expiry, otherwise whole days from today (negative = past). */
function daysUntil(expiry: string | null): number | null {
  if (!expiry) return null
  const today = parseIsoDate(todayIso()).getTime()
  const then = parseIsoDate(expiry).getTime()
  return Math.round((then - today) / 86_400_000)
}

function ItemRow({ item }: { item: InventoryItem }) {
  const days = daysUntil(item.expiryDate)
  // "Soon" is three days: long enough to plan a meal around, short enough that
  // flagging it is a prompt rather than ambient colour.
  const state = days === null ? 'none' : days < 0 ? 'expired' : days <= 3 ? 'soon' : 'fresh'

  return (
    <article className={`card pantry-row pantry-row-${state}`}>
      <div className="pantry-row-main">
        <span className="pantry-name">{item.name ?? 'Unnamed item'}</span>
        <span className="muted pantry-meta">
          {/* inventory_items has no unit column, so a bare number is all the
              server knows — do not dress it up as grams. */}
          {item.quantity === null ? 'quantity unknown' : `× ${item.quantity}`}
          {item.price !== null && ` · ${formatMoney(item.price)}`}
          {/* `receipt` is a nested object on receipt-sourced rows and null on
              hand-added ones. Only its presence is read here, so this stays
              correct whatever shape Jackson gives the lazy association. */}
          {item.receipt && ' · from a receipt'}
        </span>
      </div>
      {item.expiryDate && (
        <span className={`pantry-expiry pantry-expiry-${state}`}>
          {state === 'expired'
            ? `expired ${formatShortDate(item.expiryDate)}`
            : days === 0
              ? 'use today'
              : `${pluralise(days ?? 0, 'day')} left`}
        </span>
      )}
    </article>
  )
}

function AddItemForm({ onAdded }: { onAdded: () => void }) {
  const [name, setName] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const canSave = name.trim() !== '' && quantity.trim() !== '' && !saving

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await addInventoryItem({ name: name.trim(), quantity: Number(quantity) })
      setName('')
      setQuantity('1')
      onAdded()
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
      aria-label="Add a pantry item"
    >
      <div className="inline-form-row">
        <label className="form-field inline-grow">
          <span className="field-label">Item</span>
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Olive oil"
          />
        </label>
        <label className="form-field inline-qty">
          <span className="field-label">Quantity</span>
          <input
            className="input input-qty"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </label>
        <button type="submit" className="btn btn-primary inline-submit" disabled={!canSave}>
          {saving ? 'Adding…' : 'Add'}
        </button>
      </div>
      <p className="muted form-hint">
        The grocery list matches pantry items to recipe ingredients <strong>by name only</strong>{' '}
        — amounts are never reconciled, because inventory has no unit. So name things the way a
        recipe would: “chicken breast”, not “chicken from the big shop”.
      </p>
      {error && <ErrorState message={error} />}
    </form>
  )
}

/**
 * POST /api/receipts/upload is 202 fire-and-forget: it returns before OCR runs,
 * there is nothing to poll, and a downstream failure is only logged server-side.
 * So this confirmation deliberately does not claim success — it says what is
 * actually true (it was accepted) and what is not knowable (whether it worked).
 */
function ReceiptUploadCard({ onUploaded }: { onUploaded: () => void }) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const send = async (file: File) => {
    setBusy(true)
    setError(null)
    setAccepted(false)
    try {
      await uploadReceipt(file, file.name || 'receipt.jpg')
      setAccepted(true)
      onUploaded()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
      // Clear the input, so photographing the same receipt twice still fires a
      // change event.
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  return (
    <section className="card upload-card" aria-label="Upload a receipt">
      <div className="upload-main">
        <div>
          <h2 className="section-title upload-title">Photograph a receipt</h2>
          <p className="muted form-hint">
            It is read in the background and turned into pantry items and prices.
          </p>
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => fileInput.current?.click()}
          disabled={busy}
        >
          {busy ? 'Sending…' : 'Choose photo'}
        </button>
        <input
          ref={fileInput}
          className="sr-only"
          type="file"
          accept="image/*"
          /* On a phone this offers the camera directly; a laptop ignores it. */
          capture="environment"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void send(file)
          }}
        />
      </div>

      {accepted && (
        <div className="banner banner-info">
          <span style={{ flex: 1 }}>
            Sent. The server took it but reads it afterwards, and there is nothing to check on —
            items and prices turn up here a little later, or quietly don’t. Refresh in a minute;
            if nothing shows up, add it by hand.
          </span>
        </div>
      )}
      {error && <ErrorState message={error} />}
    </section>
  )
}

// ==========================================================================
// Prices — ingredient_price
// ==========================================================================

function PricesTab({ prefillName }: { prefillName: string | null }) {
  const [prices, setPrices] = useState<IngredientPrice[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true)
    setError(null)
    try {
      setPrices(await getPrices(signal))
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
    if (!prices) return []
    const q = filter.trim().toLowerCase()
    const rows = q ? prices.filter((p) => (p.itemName ?? '').toLowerCase().includes(q)) : prices
    return [...rows].sort((a, b) => (a.itemName ?? '').localeCompare(b.itemName ?? ''))
  }, [prices, filter])

  return (
    <>
      <AddPriceForm prefillName={prefillName} onSaved={() => void load()} />
      <PriceTagUploadCard onSaved={() => void load()} />

      {loading && !prices ? (
        <LoadingState label="Loading prices…" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : !prices || prices.length === 0 ? (
        <EmptyState
          title="No prices on file"
          body="Until something is priced, grocery lists show “—” for every cost and the planner cannot hold a week to a budget. Add the handful of things you buy every week and both start working."
        />
      ) : (
        <section aria-label="Ingredient prices">
          <h2 className="section-title">{pluralise(prices.length, 'price')}</h2>
          <input
            className="input price-filter"
            type="search"
            placeholder="Filter by name…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label="Filter prices"
          />
          <ul className="pantry-list">
            {visible.map((price) => (
              <li key={price.id}>
                <PriceRow price={price} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

function PriceRow({ price }: { price: IngredientPrice }) {
  // A PER_ITEM row with no gramsPerItem cannot be costed at all — the backend
  // reports it as NEEDS_GRAMS_PER_ITEM. Flag it here, where it can be fixed.
  const unusable = price.pricingMode === 'PER_ITEM' && price.gramsPerItem === null

  return (
    <article className={`card pantry-row${unusable ? ' pantry-row-soon' : ''}`}>
      <div className="pantry-row-main">
        <span className="pantry-name">{price.itemName ?? 'Unnamed'}</span>
        <span className="muted pantry-meta">
          {price.pricingMode === 'PER_KG' ? 'per kg' : 'per item'}
          {price.gramsPerItem !== null && ` · ${formatGrams(price.gramsPerItem)} each`}
          {price.source && ` · ${price.source.toLowerCase().replace(/_/g, ' ')}`}
          {unusable && ' · needs a weight per item before it can be used'}
        </span>
      </div>
      <span className="pantry-price">
        {formatMoney(price.price)}
        {/* previousPrice is only set once a price has actually moved. */}
        {price.previousPrice !== null && price.previousPrice !== price.price && (
          <span className="muted pantry-was"> was {formatMoney(price.previousPrice)}</span>
        )}
      </span>
    </article>
  )
}

function AddPriceForm({
  prefillName,
  onSaved,
}: {
  prefillName: string | null
  onSaved: () => void
}) {
  const [itemName, setItemName] = useState(prefillName ?? '')
  const [price, setPrice] = useState('')
  const [pricingMode, setPricingMode] = useState<PricingMode>('PER_KG')
  const [gramsPerItem, setGramsPerItem] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  const canSave = itemName.trim() !== '' && price.trim() !== '' && !saving

  const save = async () => {
    setSaving(true)
    setError(null)
    setSaved(null)
    try {
      const result = await addPrice({
        itemName: itemName.trim(),
        price: Number(price),
        pricingMode,
        // Only meaningful for PER_ITEM; sending it with PER_KG would store a
        // number the costing never reads.
        gramsPerItem:
          pricingMode === 'PER_ITEM' && gramsPerItem.trim() !== '' ? Number(gramsPerItem) : null,
      })
      setSaved(result.itemName ?? itemName.trim())
      setItemName('')
      setPrice('')
      setGramsPerItem('')
      onSaved()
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
      aria-label="Add a price"
    >
      <h2 className="section-title upload-title">Add a price</h2>

      <div className="price-form-grid">
        <label className="form-field">
          <span className="field-label">Ingredient</span>
          <input
            className="input"
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            placeholder="chicken breast"
            autoFocus={prefillName !== null}
          />
        </label>

        <label className="form-field">
          <span className="field-label">Price</span>
          <input
            className="input input-qty"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="0.00"
          />
        </label>

        <label className="form-field">
          <span className="field-label">Priced</span>
          <select
            className="input"
            value={pricingMode}
            onChange={(e) => setPricingMode(e.target.value as PricingMode)}
          >
            <option value="PER_KG">per kg</option>
            <option value="PER_ITEM">per item</option>
          </select>
        </label>

        {/* Recipe quantities are grams, so a per-item price is uncostable until
            the app knows what one item weighs. Asked for only when it applies. */}
        {pricingMode === 'PER_ITEM' && (
          <label className="form-field">
            <span className="field-label">Grams each</span>
            <input
              className="input input-qty"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={gramsPerItem}
              onChange={(e) => setGramsPerItem(e.target.value)}
              placeholder="e.g. 60 for an egg"
            />
          </label>
        )}
      </div>

      <p className="muted form-hint">
        {pricingMode === 'PER_ITEM'
          ? 'Recipes measure in grams, so a per-item price needs a weight per item to be usable. Saved without one it is still stored, but every cost that uses it stays blank.'
          : 'Per kg is the easier one to get right — it is usually what the shelf label shows.'}{' '}
        Saving an ingredient that already has a price replaces it, keeping the old one as history.
      </p>

      {saved && (
        <div className="banner banner-info">
          <span style={{ flex: 1 }}>
            Saved “{saved}”. Grocery lists recompute costs on every load, so just refresh the
            list — no need to rebuild it.
          </span>
        </div>
      )}
      {error && <ErrorState message={error} />}

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={!canSave}>
          {saving ? 'Saving…' : 'Save price'}
        </button>
      </div>
    </form>
  )
}

/**
 * POST /api/prices/from-photo, unlike the receipt upload, is synchronous — the
 * price is already stored when it returns. `rawOcrText` comes back so a misread
 * can be seen and corrected in the form above.
 */
function PriceTagUploadCard({ onSaved }: { onSaved: () => void }) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<PriceTagPhotoResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const send = async (file: File) => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const response = await addPriceFromPhoto(file, file.name || 'price-tag.jpg')
      setResult(response)
      if (response.saved) onSaved()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  return (
    <section className="card upload-card" aria-label="Read a price from a photo">
      <div className="upload-main">
        <div>
          <h2 className="section-title upload-title">Photograph a shelf label</h2>
          <p className="muted form-hint">Read and saved straight away, unlike a receipt.</p>
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => fileInput.current?.click()}
          disabled={busy}
        >
          {busy ? 'Reading…' : 'Choose photo'}
        </button>
        <input
          ref={fileInput}
          className="sr-only"
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void send(file)
          }}
        />
      </div>

      {result && (
        <div className={`banner ${result.saved ? 'banner-info' : 'banner-warning'}`}>
          <div style={{ flex: 1 }}>
            {result.saved ? (
              <>
                Read “{result.itemName}” at {formatMoney(result.price)}{' '}
                {result.pricingMode === 'PER_ITEM' ? 'per item' : 'per kg'} — saved. Wrong? Type
                over it in the form above; saving replaces it.
              </>
            ) : (
              <>Could not make a price out of that photo. Enter it in the form above instead.</>
            )}
            {result.rawOcrText && (
              <details className="ocr-details">
                <summary>What it actually read</summary>
                <pre className="ocr-text">{result.rawOcrText}</pre>
              </details>
            )}
          </div>
        </div>
      )}
      {error && <ErrorState message={error} />}
    </section>
  )
}
