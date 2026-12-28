// One function per backend endpoint (see docs/backend-api.md for the reference).
//
// Ported from the iOS client's APIClient.swift, keeping its contracts:
//  - Responses are raw DTOs. There is no {success, data, error} envelope; branch
//    on the HTTP status.
//  - Errors are RFC 9457 ProblemDetail (application/problem+json). `ApiError`
//    below carries a message that is already fit to show a user, preferring the
//    server's `detail`, then `title`, then a sensible default.
//  - No retries. A 502 (USDA down or rate-limited) surfaces as kind 'upstream'
//    and the UI offers "try again".
//
// TODO(auth): if auth is ever added, attach the header in `request()` — it is
// the single choke point every call passes through.

import { API_BASE, REQUEST_TIMEOUT_MS } from './config'
import type { InventoryItem, ItemRequest } from '../types/inventory'
import type { SpendingSummaryResponse, DashboardSummaryResponse } from '../types/receipt'
import type {
  LogMealRequest,
  LogRecipeRequest,
  NutritionSummaryResponse,
  DailyNutritionSummary,
} from '../types/nutrition'
import type { UserPreference } from '../types/preferences'
import type {
  RecipeSearchResponse,
  RecipeDetailResponse,
  RecipeUpsertRequest,
} from '../types/recipe'
import type {
  MealPlanResponse,
  MealPlanRequest,
  SelectPlanRequest,
  SlotReplacementRequest,
} from '../types/mealPlan'
import type {
  GroceryListResponse,
  GroceryListRequest,
  IngredientPrice,
  AddPriceRequest,
  PriceTagPhotoResponse,
} from '../types/groceryList'
import type { IsoDate } from '../types/common'

// --------------------------------------------------------------------------
// Errors
// --------------------------------------------------------------------------

/** RFC 9457 problem document, as rendered by GlobalExceptionHandler. */
export interface ProblemDetail {
  type?: string
  title?: string
  status?: number
  detail?: string
  instance?: string
}

export type ApiErrorKind =
  | 'notFound' // 404 — unknown plan / recipe / slot / grocery-list item
  | 'badRequest' // 400 — validation, unreadable upload, bad pricingMode
  | 'unauthorized' // 401/403 — the deployment's basic-auth password lapsed
  | 'upstream' // 502 — USDA 5xx or rate limit, via NutritionApiException
  | 'server' // 500 and other 5xx
  | 'unexpectedStatus' // any other non-2xx
  | 'timeout'
  | 'transport' // network unreachable, DNS, connection refused
  | 'decoding' // 2xx whose body was not the shape we expected

/**
 * Every failure this module can surface. `message` is user-facing — screens can
 * render it directly without translating anything.
 */
export class ApiError extends Error {
  readonly kind: ApiErrorKind
  readonly status: number | null
  readonly problem: ProblemDetail | null

  constructor(
    kind: ApiErrorKind,
    message: string,
    status: number | null = null,
    problem: ProblemDetail | null = null,
  ) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
    this.problem = problem
  }
}

/** Narrow an unknown caught value to something renderable. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error) return error.message
  return 'Something went wrong.'
}

function problemMessage(problem: ProblemDetail | null, fallback: string): string {
  return problem?.detail?.trim() || problem?.title?.trim() || fallback
}

async function readProblem(response: Response): Promise<ProblemDetail | null> {
  try {
    const text = await response.text()
    if (!text) return null
    return JSON.parse(text) as ProblemDetail
  } catch {
    return null
  }
}

async function toApiError(response: Response): Promise<ApiError> {
  const problem = await readProblem(response)
  const status = response.status
  switch (status) {
    case 404:
      return new ApiError('notFound', problemMessage(problem, 'Not found.'), status, problem)
    case 400:
      return new ApiError(
        'badRequest',
        problemMessage(problem, 'The request was rejected.'),
        status,
        problem,
      )
    // The backend itself has no auth — nothing in java-backend ever returns
    // these. On the deployed stack they come from nginx's basic auth
    // (docs/deployment.md step 8), whose cached credentials the browser drops
    // when the session ends. Without this arm it reads "Unexpected response
    // (HTTP 401)", which is a baffling thing to hit mid-shop.
    case 401:
    case 403:
      return new ApiError(
        'unauthorized',
        problemMessage(problem, 'Reload the page and enter the password again.'),
        status,
        problem,
      )
    case 502:
      return new ApiError(
        'upstream',
        problemMessage(problem, 'The nutrition service is unavailable. Try again shortly.'),
        status,
        problem,
      )
    default:
      if (status >= 500) {
        return new ApiError(
          'server',
          problemMessage(problem, 'The server ran into a problem.'),
          status,
          problem,
        )
      }
      return new ApiError(
        'unexpectedStatus',
        problemMessage(problem, `Unexpected response (HTTP ${status}).`),
        status,
        problem,
      )
  }
}

// --------------------------------------------------------------------------
// Transport
// --------------------------------------------------------------------------

type Query = Record<string, string | number | boolean | undefined | null | string[]>

function buildUrl(path: string, query?: Query): string {
  const url = new URL(`${API_BASE}${path}`, window.location.origin)
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null) continue
      // Repeated params (e.g. ?ingredients=a&ingredients=b) come through as arrays.
      if (Array.isArray(value)) {
        for (const entry of value) url.searchParams.append(key, entry)
      } else {
        url.searchParams.append(key, String(value))
      }
    }
  }
  return url.toString()
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  query?: Query
  json?: unknown
  body?: BodyInit
  signal?: AbortSignal
}

async function request(path: string, options: RequestOptions = {}): Promise<Response> {
  const { method = 'GET', query, json, body, signal } = options

  const headers: Record<string, string> = {}
  let payload: BodyInit | undefined = body
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(json)
  }

  // Compose the caller's signal (if any) with our own timeout, so an unmounting
  // screen and a slow server both abort cleanly.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  const onCallerAbort = () => controller.abort()
  signal?.addEventListener('abort', onCallerAbort)

  let response: Response
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      headers,
      body: payload,
      signal: controller.signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error // caller cancelled — let it propagate untouched
    if (controller.signal.aborted) {
      throw new ApiError('timeout', 'The server took too long to respond.')
    }
    throw new ApiError(
      'transport',
      'Could not reach the server. Check that the backend is running.',
    )
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onCallerAbort)
  }

  if (!response.ok) throw await toApiError(response)
  return response
}

async function requestJson<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await request(path, options)
  const text = await response.text()
  try {
    return JSON.parse(text) as T
  } catch {
    throw new ApiError(
      'decoding',
      'The server response did not match what the app expected.',
      response.status,
    )
  }
}

/** For endpoints that return 201/204 with an empty body. */
async function requestVoid(path: string, options: RequestOptions = {}): Promise<void> {
  await request(path, options)
}

function multipart(file: Blob, filename: string): FormData {
  const form = new FormData()
  // The Spring @RequestParam is named "file".
  form.append('file', file, filename)
  return form
}

// --------------------------------------------------------------------------
// Receipts
// --------------------------------------------------------------------------

/**
 * POST /api/receipts/upload — returns 202 with a PLAIN TEXT body, not JSON.
 *
 * Fire-and-forget: it returns before OCR even runs. There is no status endpoint,
 * webhook, or anything to poll, and a failure downstream is only logged
 * server-side. Parsed items show up in inventory and the price catalog later, or
 * silently never do. Tell the user that, rather than implying success.
 */
export async function uploadReceipt(file: Blob, filename = 'receipt.jpg'): Promise<string> {
  const response = await request('/api/receipts/upload', {
    method: 'POST',
    body: multipart(file, filename),
  })
  return response.text()
}

// --------------------------------------------------------------------------
// Inventory
// --------------------------------------------------------------------------

export function getInventory(signal?: AbortSignal): Promise<InventoryItem[]> {
  return requestJson<InventoryItem[]>('/api/inventory', { signal })
}

export function addInventoryItem(body: ItemRequest): Promise<InventoryItem> {
  return requestJson<InventoryItem>('/api/inventory', { method: 'POST', json: body })
}

// --------------------------------------------------------------------------
// Nutrition
// --------------------------------------------------------------------------

export function logMeal(body: LogMealRequest): Promise<void> {
  return requestVoid('/api/nutrition/log', { method: 'POST', json: body })
}

export function logRecipe(body: LogRecipeRequest): Promise<void> {
  return requestVoid('/api/nutrition/log-recipe', { method: 'POST', json: body })
}

/** `from` / `to` are LocalDateTime strings ("2026-08-01T00:00:00") — see dates.ts. */
export function getNutritionSummary(
  userId: number,
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<NutritionSummaryResponse> {
  return requestJson<NutritionSummaryResponse>('/api/nutrition/summary', {
    query: { userId, from, to },
    signal,
  })
}

/** NOTE: no userId param — the server sums across all users. */
export function getNutritionCalendar(
  start: IsoDate,
  end: IsoDate,
  signal?: AbortSignal,
): Promise<DailyNutritionSummary[]> {
  return requestJson<DailyNutritionSummary[]>('/api/nutrition/calendar', {
    query: { start, end },
    signal,
  })
}

// --------------------------------------------------------------------------
// Spending / dashboard
// --------------------------------------------------------------------------

export function getSpendingSummary(
  userId: number,
  from: IsoDate,
  to: IsoDate,
  signal?: AbortSignal,
): Promise<SpendingSummaryResponse> {
  return requestJson<SpendingSummaryResponse>('/api/spending/summary', {
    query: { userId, from, to },
    signal,
  })
}

export function getDashboardSummary(
  userId: number,
  from: IsoDate,
  to: IsoDate,
  signal?: AbortSignal,
): Promise<DashboardSummaryResponse> {
  return requestJson<DashboardSummaryResponse>('/api/dashboard/summary', {
    query: { userId, from, to },
    signal,
  })
}

// --------------------------------------------------------------------------
// Preferences
// --------------------------------------------------------------------------

export function getPreferences(signal?: AbortSignal): Promise<UserPreference> {
  return requestJson<UserPreference>('/api/preferences', { signal })
}

/** Omitting `mealPrepBatchSize` leaves the stored value alone, server-side. */
export function updatePreferences(body: UserPreference): Promise<UserPreference> {
  return requestJson<UserPreference>('/api/preferences', { method: 'PUT', json: body })
}

// --------------------------------------------------------------------------
// Recipes
// --------------------------------------------------------------------------

/**
 * Returns only recipes whose *entire* ingredient list is covered by
 * `ingredients`. `rankBy: 'mealHistory'` re-ranks via ml-service and falls back
 * silently to the default order if that service is down — this never fails for
 * that reason, so there is nothing extra to handle here.
 */
export function searchRecipes(
  ingredients: string[],
  rankBy?: 'mealHistory',
  signal?: AbortSignal,
): Promise<RecipeSearchResponse> {
  return requestJson<RecipeSearchResponse>('/api/recipes/search', {
    query: { ingredients, rankBy },
    signal,
  })
}

export function getRecipes(signal?: AbortSignal): Promise<RecipeDetailResponse[]> {
  return requestJson<RecipeDetailResponse[]>('/api/recipes', { signal })
}

export function getRecipe(id: number, signal?: AbortSignal): Promise<RecipeDetailResponse> {
  return requestJson<RecipeDetailResponse>(`/api/recipes/${id}`, { signal })
}

export function createRecipe(body: RecipeUpsertRequest): Promise<RecipeDetailResponse> {
  return requestJson<RecipeDetailResponse>('/api/recipes', { method: 'POST', json: body })
}

/** The ingredient list REPLACES the recipe's existing ingredients wholesale. */
export function updateRecipe(
  id: number,
  body: RecipeUpsertRequest,
): Promise<RecipeDetailResponse> {
  return requestJson<RecipeDetailResponse>(`/api/recipes/${id}`, { method: 'PUT', json: body })
}

// --------------------------------------------------------------------------
// Ingredient prices
// --------------------------------------------------------------------------

export function getPrices(signal?: AbortSignal): Promise<IngredientPrice[]> {
  return requestJson<IngredientPrice[]>('/api/prices', { signal })
}

export function addPrice(body: AddPriceRequest): Promise<IngredientPrice> {
  return requestJson<IngredientPrice>('/api/prices', { method: 'POST', json: body })
}

/** Synchronous, unlike the receipt upload — the price is saved when this returns. */
export function addPriceFromPhoto(
  file: Blob,
  filename = 'price-tag.jpg',
): Promise<PriceTagPhotoResponse> {
  return requestJson<PriceTagPhotoResponse>('/api/prices/from-photo', {
    method: 'POST',
    body: multipart(file, filename),
  })
}

// --------------------------------------------------------------------------
// Meal plans
// --------------------------------------------------------------------------

export function generateMealPlan(body: MealPlanRequest): Promise<MealPlanResponse> {
  return requestJson<MealPlanResponse>('/api/mealplan/generate', { method: 'POST', json: body })
}

/** Newest first. Note that `warnings` is always [] on these — it is not persisted. */
export function getMealPlanHistory(signal?: AbortSignal): Promise<MealPlanResponse[]> {
  return requestJson<MealPlanResponse[]>('/api/mealplan', { signal })
}

export function getMealPlan(id: number, signal?: AbortSignal): Promise<MealPlanResponse> {
  return requestJson<MealPlanResponse>(`/api/mealplan/${id}`, { signal })
}

/** Marks any grocery list already generated for this plan as stale. */
export function replaceMealPlanSlot(
  planId: number,
  slotId: number,
  body?: SlotReplacementRequest,
): Promise<MealPlanResponse> {
  return requestJson<MealPlanResponse>(`/api/mealplan/${planId}/slots/${slotId}/replace`, {
    method: 'POST',
    json: body ?? {},
  })
}

/** Clones this plan into a new SELECTED plan, re-checked against current targets. */
export function selectMealPlan(
  planId: number,
  body: SelectPlanRequest,
): Promise<MealPlanResponse> {
  return requestJson<MealPlanResponse>(`/api/mealplan/${planId}/select`, {
    method: 'POST',
    json: body,
  })
}

// --------------------------------------------------------------------------
// Grocery lists
// --------------------------------------------------------------------------

/**
 * DESTRUCTIVE. Generating full-replaces any existing list for the plan
 * (delete-then-insert), so every `purchased` tick is lost. Only call this behind
 * an explicit confirmation — losing a half-finished shop is a real cost.
 */
export function generateGroceryList(body: GroceryListRequest): Promise<GroceryListResponse> {
  return requestJson<GroceryListResponse>('/api/grocerylist/generate', {
    method: 'POST',
    json: body,
  })
}

export function getGroceryList(
  mealPlanId: number,
  signal?: AbortSignal,
): Promise<GroceryListResponse> {
  return requestJson<GroceryListResponse>(`/api/grocerylist/${mealPlanId}`, { signal })
}

/** Returns the whole refreshed list, not just the toggled item. */
export function setGroceryListItemPurchased(
  itemId: number,
  purchased: boolean,
): Promise<GroceryListResponse> {
  return requestJson<GroceryListResponse>(`/api/grocerylist/items/${itemId}`, {
    method: 'PATCH',
    query: { purchased },
  })
}
