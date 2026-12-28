# Testing

## Unit tests

```
cd java-backend
mvn test
```

All tests are JUnit 5 + Mockito with no Spring context (fast, no Postgres needed) — except
`ApiErrorMappingTest`, a single `@WebMvcTest` slice that verifies the real HTTP error status
codes. `mvn test` runs 220 tests.

**What's actually covered:**

- `NutritionServiceTest` (~13 tests) — cache hit/miss on `getOrFetchNutritionInfo` (incl. the
  Gemini fallback filling macros on a USDA miss), `logMeal` saves a log row, `logRecipe` saves one
  log row per ingredient scaled by servings and tagged with `recipeId` (plus the unknown-recipe-id
  error case), `computeRecipeNutrition` sums ingredient macros scaled by servings and flags
  `complete=false` when an ingredient has no calories, `getDailyBreakdown` populating
  `recipeId`/`recipeName`, `getSummary` totals (zero-logs case + a real multiplier calculation).
  Plus per-ingredient failure isolation: a USDA 400 for one name falls through to the AI estimate,
  caches a null-macro row when that fails too, and leaves `computeRecipeNutrition` returning a
  partial total flagged `complete=false` instead of throwing — while a `NutritionApiException`
  (USDA down or throttling) still propagates so it surfaces as a 502.
- `NutritionApiClientTest` (8 tests) — query sanitisation only (the HTTP path needs a live USDA
  endpoint). Every input is a real `recipes.csv` name USDA answered 400 to: slashes between
  alternatives, parenthesised qualifiers, and the rest of the Lucene metacharacter set. Also pins
  that hyphens survive (legitimate in food names) and that whitespace left by stripping is collapsed.
- `SpendingServiceTest` (3 tests) — zero receipts, summing multiple receipts, skipping a receipt
  with a null `totalAmount`.
- `RecipeServiceTest` (8 tests) — ingredients get lower-cased before querying, no-match returns an
  empty result (not null), result order follows whatever `RecipeRankingService` returns,
  `rankBy=mealHistory` routes to `rankByMealHistorySimilarity` with a fallback when it throws, and
  the CRUD path: `createRecipe` saves the recipe then the ingredient rows with the new id,
  `updateRecipe` replaces the ingredient list wholesale, unknown id throws.
- `RecipeRankingServiceTest` (2 tests) — fewest-ingredients-first ordering, empty candidates list.
  (`rankByMealHistorySimilarity` is exercised via `RecipeServiceTest` and `MlServiceClientTest`.)
- `MlServiceClientTest` (3 tests) — spins up a real `com.sun.net.httpserver.HttpServer` on a random
  port (no wiremock/mockwebserver dependency): one asserts a real `POST /recommendations`
  round-trip serializes the request and parses `{"results":[...]}`; one captures the request body
  and asserts `logged_at` is an ISO-8601 string, not the numeric array a plain `WebClient` would
  emit (which `ml-service` rejects `422`); the last asserts the 5-second timeout fires when the
  server hangs (so this class takes ~5s to run).
- `MealPlanOptimizerTest` (14 tests) — pure, no Spring. Every slot filled with distinct recipes and
  no warnings when a day is in band; weekly-budget cutoff skips an unaffordable recipe; a day that
  can't reach the calorie band comes back with a warning; empty candidates → empty plan + warnings;
  `mealPrepBatchSize=3` reuses one recipe across three consecutive same-meal slots;
  `selectReplacement` picks in-room / not-excluded, falls back to closest + warning, throws when
  every candidate is excluded. Plus: a sparse grid fills only each day's requested meals; a `TREAT`
  slot only takes a sub-200-kcal recipe (and warns + stays empty when none exists); a meal-prep
  batch breaks at a day that omits the meal; a day that skips meals is judged against a
  proportionally smaller calorie target (no spurious "below band"), while a full B/L/D/TREAT day
  still uses the full target.
- `IngredientPriceServiceTest` (15 tests) — receipt upsert: new row defaults to `PER_ITEM`/RECEIPT,
  name normalized before lookup, unchanged price doesn't touch change-tracking, changed price
  records `previousPrice` + `priceChangedAt`, a receipt upsert doesn't clobber a manual
  `pricing_mode`, null/zero price is skipped; `addManualPrice` sets mode + `gramsPerItem`, invalid
  mode throws; `estimateIngredientCost` for `PER_KG`, `PER_ITEM` with/without `gramsPerItem`, and
  no row; `addFromPhoto` OCRs with the price-tag prompt, parses, upserts, and rejects garbage.
  (`estimateCost` shares this code path — `estimateIngredientCost` delegates to it — so the same
  cases cover both; the gap-reason values are asserted in `GroceryListServiceTest`.)
- `GroceryListServiceTest` (6 tests) — Mockito, no Spring. `generateGroceryList` sums an
  ingredient's grams across slots (scaled by servings), drops names already in inventory, prices
  the remainder, and `deleteAll`s the previous list first; an ingredient with no price is kept with
  a null cost, flips `costIncomplete`, and is named in `missingPrices` with reason
  `NO_PRICE_ON_FILE`; a `PER_ITEM` price missing `gramsPerItem` yields reason `NEEDS_GRAMS_PER_ITEM`;
  inventory covering everything returns an empty list; `setPurchased` toggles the flag and returns
  the refreshed list; `getGroceryList` reports `stale` when any row is stale.

**Added in the testing-coverage pass** (`mvn test` is now 196 tests):

- `InventoryServiceTest`, `ReceiptParserTest` — were genuinely empty, now real. `ReceiptParserTest`
  leans on malformed / unexpected Gemini output (not-JSON, truncated, `null` literal,
  `items`-not-array, non-numeric quantity aborting mid-loop, bare fence not stripped, ...).
- `UserPreferenceServiceTest` — defaults fallback, single-row upsert, null-safe `mealPrepBatchSize`.
- `MealPlanServiceTest` — orchestration only (candidate build, target snapshot, layout defaults +
  flat `days`/`mealTypes` overrides + per-day `dayPlans` incl. its `400` validation, slot
  persistence, `replaceSlot` incl. the TREAT calorie-cap pool filter, `selectForWeek`); the
  algorithm stays `MealPlanOptimizerTest`'s job.
- `NutritionServiceTest` `getDailyBreakdown` cases — zero-log days, range bounds, null macros,
  recipe-name cache, rows `getSummary` filters out.
- `GroceryListServiceTest` persistence cases — delete-then-insert ordering, exact persisted row
  fields, regenerate drops `purchased`, cross-slot aggregation.
- One `*ControllerTest` per controller (direct-invocation, no MockMvc): status code, raw-DTO body
  shape, arg forwarding.
- `ApiErrorMappingTest` — the one `@WebMvcTest` in the module; asserts the real HTTP status codes
  and `application/problem+json` body from `GlobalExceptionHandler`.

Still not covered (needs a real Postgres, outside the no-Spring-context unit setup):
`RecipeDataLoader` and `RecipeRepository.findRecipesMakeableFrom` (custom `@Query` JPQL,
file/classpath reading).

CI: `.github/workflows/ci.yml` runs `mvn test` and `pytest` on every PR and on pushes to `main`
and `ana-brihac/**` branches.

## ml-service unit tests

```
cd ml-service
python -m venv .venv && source .venv/bin/activate   # if not already set up
pip install -r requirements.txt
pytest -q
```

`tests/test_recommendation_service.py` — 3 real tests: embedding output shape is consistent across
recipes of different length (this one loads the real `all-MiniLM-L6-v2` model), `recommend()` ranks
a candidate pointing the same direction as the history vector above one pointing the opposite way
(asserts both order and the cosine values), and an empty candidate list returns `[]`.

`tests/test_recommendations_endpoint.py` — 13 `TestClient` tests of `POST /recommendations`:
response-model shape, score-descending order over the wire, empty candidates / empty history,
five request-validation 422s, extra-field tolerance, the router's `except -> 500 {"detail": ...}`
mapping, and wrong-method 405. These monkeypatch the embedding layer, so they need no model
download; `httpx` (pinned in `requirements.txt`) is required for `TestClient`.

First run of the *service* tests is **slow** — cold `torch`/`transformers` import plus a one-time
~80 MB model download from Hugging Face (needs network). After that it's a few seconds. CI caches
the model under `~/.cache/huggingface` (`actions/cache`), so only the first CI run pays it.

## web-app (React client)

No test suite yet. `tsc --noEmit` is the real check, because the TypeScript DTO types are
hand-maintained against the Java records — a renamed Java field shows up as a type error rather
than a runtime `undefined`.

```
cd web-app
npm ci
npm run typecheck
npm run build
```

CI runs both on every PR and on pushes to `main` / `ana-brihac/**`.

### Manual verification

With the stack up (`docker compose up --build`), open http://localhost:5173.

1. **Reachable from a device.** `ipconfig` (Windows) for the LAN IP, then open
   `http://<that-ip>:5173` from a phone and a tablet on the same Wi-Fi. Windows prompts once for a
   firewall rule on 5173. In Safari, Share ▸ Add to Home Screen, then launch from the icon — it
   should open with no browser chrome.
2. **Responsive layout.** Drag a desktop window from narrow to wide: navigation should move bottom
   tab bar → icon rail → sidebar, with no layout jump and no horizontal scrollbar. On a phone,
   check the tab bar clears the home indicator and landscape isn't clipped by the notch. On a
   tablet, check portrait, landscape, and Split View at half width.
3. **Meal plan → grocery list.** Seed a few prices, generate a plan for a week, then "Shop this
   plan". Tick several items.
4. **Ticks are real, not just React state:**
   ```
   docker compose exec postgres psql -U postgres -d pantrydb -c 'select item_name, purchased from grocery_list_item;'
   ```
   Reload the page and confirm they survive.
5. **Optimistic rollback.** `docker compose stop java-backend`, then tap a checkbox: the tick
   should flip, then flip back, with an error shown — never stay ticked while the server disagrees.
6. **Checklist edge cases.** `costIncomplete` shows the total as "at least"; a `missingPrices`
   entry disappears after adding that price and hitting Refresh (no rebuild); swapping a plan slot
   flips the stale banner on; the rebuild confirmation actually says ticks will be lost.
7. **Keyboard.** On a laptop, tab to a row and press space — it should tick, with a visible focus
   ring.

## Integration / manual verification

There's no automated integration test suite (no Testcontainers, no `@SpringBootTest` against a real
Postgres). To verify the nutrition/spending stack actually works end-to-end, start the full stack
(see `docs/setup.md`) and:

1. **Log a real item and sanity-check the numbers**:
   ```
   curl -X POST http://localhost:8081/api/nutrition/log \
     -H "Content-Type: application/json" \
     -d '{"userId":1,"itemName":"banana","quantityGrams":118}'
   ```
   Expect `201`. Note: USDA returns the first search match, which is sometimes a branded/processed
   product rather than the generic food — see `docs/third-party-integrations.md`. Don't be alarmed
   by an implausible-looking calorie count for a raw ingredient; it's a data-quality quirk, not
   necessarily a broken request.

2. **Log the same item again** and check `nutrition_info` has exactly one row for it while
   `nutrition_log` has two — confirms caching (no repeat USDA call on the second request).

3. **Log a noisy name** (e.g. `"Milk 1L Almond"`) and confirm it normalizes to the same cache key
   regardless of casing/quantity tokens in the input (`milk almond`), and that repeated noisy
   variants don't create duplicate `nutrition_info` rows.

4. **Log an item nothing can match** (e.g. a nonsense string) — expect `201`. The lookup tries
   USDA, then a Gemini per-100g estimate; if both come back empty the `nutrition_info` row is
   saved with null macros, not a 500. (If USDA itself errors — 429/5xx — expect a clean `502`
   instead, via `NutritionApiException`.) A row cached with null macros is not retried — delete it
   to force a re-fetch.

5. **Hit the summary endpoints** and check the totals against what's actually in `nutrition_log` /
   `receipts` — the multiplier per log row is `quantity_grams / nutrition_info.base_quantity`.

6. **Check Postgres directly**:
   ```
   docker compose exec postgres psql -U postgres -d pantrydb -c 'select * from nutrition_info;'
   ```
   to confirm real persistence, not just 200-status theater.

## Recipes

`RecipeDataLoader` needs `java-backend/src/main/resources/data/recipes.csv` (see
`RecipeDataLoader.java` for the expected column format: one row per ingredient,
`recipe_name,instructions,source,ingredient_name,quantity,unit`, `quantity` in grams). Without that
file the app boots fine and `/api/recipes/search` just returns an empty list. The loader is a
no-op if `recipes` already has rows — clear `recipes` + `recipe_ingredients` to re-import. Recipes
can also be added/edited at runtime via `POST` / `PUT /api/recipes`.

Once the CSV is in place and the app has been started against a real Postgres (so
`RecipeDataLoader` has actually run):

1. **Search for recipes you can fully make**:
   ```
   curl "http://localhost:8081/api/recipes/search?ingredients=pasta&ingredients=olive+oil&ingredients=garlic&ingredients=tomatoes"
   ```
   Expect only recipes whose *entire* ingredient list is covered by the given list — a recipe
   needing one ingredient not listed here should NOT appear, even if the rest match (decided match
   rule, see `RecipeRepository.findRecipesMakeableFrom`).

2. **Log a recipe**:
   ```
   curl -X POST http://localhost:8081/api/nutrition/log-recipe \
     -H "Content-Type: application/json" \
     -d '{"recipeId":1,"servings":2.0}'
   ```
   Expect `201`. One `nutrition_log` row per `recipe_ingredients` row for that recipe, each with
   `quantity_grams` = that ingredient's `quantity` × servings, all sharing the same `recipe_id`,
   and `user_id` left `null` (see `docs/database.md`).

3. **Check the calendar view picks up the recipe link**:
   ```
   curl "http://localhost:8081/api/nutrition/calendar?start=2026-08-01&end=2026-08-31"
   ```
   Entries from step 2 should have `recipeId`/`recipeName` populated on that day; manually-logged
   entries (via `/api/nutrition/log`) should have both `null`.

## Meal planning + grocery lists

Needs `recipes.csv` loaded and at least a few `ingredient_price` rows for the budget constraint to
mean anything.

1. **Seed prices** — `POST /api/prices` with `{"itemName":"chicken breast","price":8.5,
   "pricingMode":"PER_KG"}`, or upload a receipt.
2. **Generate a plan**:
   ```
   curl -X POST http://localhost:8081/api/mealplan/generate \
     -H "Content-Type: application/json" -d '{"weekStartDate":"2026-09-01"}'
   ```
   Expect a plan id, one slot per (day, meal type), per-slot calorie/protein/fiber/cost
   contributions, `totalEstimatedCost` vs `budget`, and `warnings` for any day outside the calorie
   band or below the macro floors. `nutritionIncomplete` / `costIncomplete` flag partial data.
3. **Swap a slot** — `POST /api/mealplan/{id}/slots/{slotId}/replace`. The replacement should keep
   that day within its remaining calorie room; a grocery list already generated for the plan flips
   to `stale`.
4. **Reuse a plan** — `POST /api/mealplan/{id}/select` with a new `weekStartDate`. A new `SELECTED`
   plan appears in `GET /api/mealplan`; days that no longer fit the current targets get re-optimised.
5. **Grocery list** — `POST /api/grocerylist/generate` with `{"mealPlanId": <id>}`. Ingredients
   already in `inventory_items` (by name) are dropped; the rest are priced. `PATCH
   /api/grocerylist/items/{itemId}?purchased=true` checks one off. Any ingredient with no usable
   price comes back in `missingPrices` with a `reason` (`NO_PRICE_ON_FILE` /
   `NEEDS_GRAMS_PER_ITEM`); add the price via `POST /api/prices`, `GET /api/grocerylist/{id}` again,
   and confirm that entry has dropped out (it's recomputed per response, no regenerate needed).

## Recipe recommendations

Needs `ml-service` running — it comes up with `docker compose up`, or run it standalone with
`cd ml-service && uvicorn app.main:app --port 8000` — plus some `nutrition_log` history to rank
against (log a few meals first; on a fresh DB the `users` id 1 row from `db/init/008` must exist for
`POST /api/nutrition/log`).

1. **Default ranking** — `GET /api/recipes/search?ingredients=...` with no `rankBy` returns
   fewest-ingredients-first.

2. **`rankBy=mealHistory` re-orders by taste** — add `&rankBy=mealHistory`. Recipes closer to what's
   in `nutrition_log` should rise to the top. The response shape is identical (no score field is
   exposed) — only the order changes.

3. **Fallback when `ml-service` is down** — stop `ml-service` (`docker compose stop ml-service`, or
   kill `uvicorn`), repeat the `rankBy=mealHistory` request. It should still return `200` with
   results in the default fewest-ingredients order (within ~5s — the `MlServiceClient` timeout),
   **not** a 502 or a hang.

4. **Hit `ml-service` directly** — see `docs/ml-service.md` for a `POST /recommendations` curl and
   the expected ranked-list response.

## A note on the USDA DEMO_KEY

If you're testing with `USDA_API_KEY=DEMO_KEY` rather than a personal key, expect two kinds of
noise that are environmental, not bugs:

- Occasional `404`s or an HTML response instead of JSON — DEMO_KEY traffic is served from a
  multi-edge CDN and one edge has been observed serving stale/wrong responses; retrying usually
  clears it.
- A `502` / `"USDA API Rate Limit Exceeded"` after a burst of requests — DEMO_KEY is capped around
  30 requests/hour, shared across everyone using it. Get a personal key for anything beyond light
  spot-checking.
