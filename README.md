# meal-grocery-assistant

A meal planning and grocery spend tracker. Upload a grocery receipt, get it OCR'd and parsed into
inventory items, track nutrition and spending against it, and generate weekly meal plans that stay
within your calorie / protein / fiber targets and weekly budget — plus the shopping list to make
them.

## Stack

- **web-app** — React + TypeScript (Vite) single-page app. The only client, and it runs in any
  browser: laptop, phone, or tablet. It proxies `/api` to `java-backend`, so the browser sees a
  single origin and no CORS configuration exists anywhere in this project. See
  `web-app/README.md`.
- **java-backend** — Spring Boot 3.3.4 (Java 21) REST API. Owns receipts, inventory, nutrition,
  spending, recipes, ingredient prices, meal plans, and grocery lists. Talks to the USDA FoodData
  Central API for nutrition lookups, to Gemini for receipt OCR / price-tag OCR / a last-resort
  nutrition estimate, and to `ml-service` for recipe recommendations.
- **ml-service** — Python / FastAPI. Hosts `POST /recommendations`: ranks candidate recipes by
  sentence-transformers embedding similarity to the user's logged meal history. Containerized
  (`ml-service/Dockerfile` bakes the model in and preloads it at startup); comes up with the rest
  of the stack. See `docs/ml-service.md`.
- **Postgres 16** — primary datastore, schema-managed via the SQL scripts in `db/init`.

All four services run together with `docker compose up --build` — then open
**http://localhost:5173**. On a phone or tablet on the same Wi-Fi, use `http://<your-LAN-IP>:5173`
and add it to the home screen for a full-screen app. Deploying to a VM behind nginx + HTTPS:
`docs/deployment.md`.

## Project layout

```
web-app/        React + TypeScript client (see web-app/README.md)
java-backend/   Spring Boot API (see src/main/java/com/yourname/mealassistant)
ml-service/     Python / FastAPI — recipe recommendation endpoint
db/init/        Postgres schema, applied on first container start
docs/           Architecture and setup notes
```

## Setup

1. Create a `.env` file in the repo root (`cp .env.example .env`, then fill in real values):

   ```
   USDA_API_KEY=your_usda_api_key_here
   OCR_API_KEY=your_gemini_api_key_here
   ```

   `USDA_API_KEY` is a FoodData Central key (get one at https://fdc.nal.usda.gov/api-key-signup, or use
   `DEMO_KEY` for light manual testing — it's rate-limited to a handful of requests per hour).
   `OCR_API_KEY` is a Gemini API key, used for receipt parsing, shelf price-tag OCR, and the
   fallback nutrition estimate when USDA has no match for an ingredient.

2. Add a recipe dataset at `java-backend/src/main/resources/data/recipes.csv` (one row per
   ingredient — see `RecipeDataLoader.java` for the exact column format). The app boots without it,
   but recipe search and meal-plan generation have nothing to work with until it's present. It loads
   automatically on the first backend startup, once (won't reload or duplicate on later restarts —
   clear the `recipes` / `recipe_ingredients` tables to re-import). Recipes can also be added and
   edited at runtime via `POST` / `PUT /api/recipes`.

3. Bring up the stack:

   ```
   docker compose up --build
   ```

   Postgres + `ml-service` + `java-backend` (on `127.0.0.1:8080`) + `web-app` (on `:5173`, which
   is the one you open). On first boot Postgres applies
   every script in `db/init/` (`001_init_schema.sql` through `008_users_seed.sql`). If you're
   reusing an older `pantry_pg_data` volume, new scripts won't rerun — apply them by hand or
   recreate the volume with `docker compose down -v` (see `docs/setup.md`).

   To iterate on the backend outside a container, run `docker compose up -d postgres` and then
   `mvn spring-boot:run` from `java-backend/` (export `USDA_API_KEY` / `OCR_API_KEY` — `mvn` doesn't
   read `.env`).

## API

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/receipts/upload` | POST (multipart `file`) | Upload a receipt image; OCR'd and parsed asynchronously into inventory + ingredient prices |
| `/api/inventory` | GET / POST | List / add inventory items |
| `/api/nutrition/log` | POST | Log a food item + quantity (grams) eaten by a user |
| `/api/nutrition/log-recipe` | POST | Log a recipe eaten (`recipeId`, `servings`) — one nutrition log row per ingredient, scaled by servings |
| `/api/nutrition/summary` | GET (`userId`, `from`, `to` as ISO datetimes) | Aggregated macros over a date range |
| `/api/nutrition/calendar` | GET (`start`, `end` as ISO dates) | Per-day macro breakdown, one entry per calendar day (zero-log days included) |
| `/api/spending/summary` | GET (`userId`, `from`, `to` as ISO dates) | Total receipt spend over a date range |
| `/api/dashboard/summary` | GET (`userId`, `from`, `to` as ISO dates) | Combined nutrition + spending summary |
| `/api/preferences` | GET / PUT | Read / update daily calorie-protein-fiber targets, weekly budget, and meal-prep batch size (single-user, one row) |
| `/api/recipes/search` | GET (`ingredients`, repeated; optional `rankBy=mealHistory`) | Recipes fully makeable from the given ingredients — every ingredient the recipe needs must be in the list. `rankBy=mealHistory` re-ranks by meal-history similarity via `ml-service`, falling back to the default order if it's unavailable |
| `/api/recipes` | GET / POST | List all recipes with ingredients / create a recipe |
| `/api/recipes/{id}` | GET / PUT | Fetch / edit a recipe (PUT replaces the ingredient list wholesale) |
| `/api/prices` | GET / POST | List the ingredient price catalog / add a price manually (`itemName`, `price`, `pricingMode` `PER_ITEM`\|`PER_KG`, optional `gramsPerItem`) |
| `/api/prices/from-photo` | POST (multipart `file`) | OCR a shelf price tag and add it to the catalog |
| `/api/mealplan/generate` | POST (`weekStartDate`, optional `days` / `mealTypes` / `servingsPerMeal`, or `dayPlans` for a per-day layout) | Generate a plan for the week that fits the stored targets and budget |
| `/api/mealplan` | GET | Plan history, newest first |
| `/api/mealplan/{id}` | GET | One plan with its slots |
| `/api/mealplan/{id}/slots/{slotId}/replace` | POST | Swap one meal for another that still fits the rest of the plan |
| `/api/mealplan/{id}/select` | POST (`weekStartDate`) | Reuse a past plan for a week — clones it and re-checks it against current targets |
| `/api/grocerylist/generate` | POST (`mealPlanId`) | Aggregate a plan's ingredients, subtract inventory, price the rest; response `missingPrices` names any ingredient with no usable price |
| `/api/grocerylist/{mealPlanId}` | GET | The current grocery list for a plan (incl. `missingPrices`, recomputed each call) |
| `/api/grocerylist/items/{itemId}` | PATCH (`purchased`) | Check an item off while shopping |

## Meal planning

`POST /api/mealplan/generate` builds a week of slots — breakfast / lunch / dinner / a healthy
**treat** by default — from the recipe pool. `MealPlanOptimizer` picks recipes so each day's
calories land within ±100 kcal of `dailyCalorieTarget`, each day clears ~90% of the protein and
fiber targets, and the whole plan stays under `weeklyBudget`. Per-recipe nutrition comes from
`NutritionService` (USDA-backed, with a Gemini fallback for ingredients USDA can't match);
per-recipe cost comes from the `ingredient_price` catalog. Where a figure can't be resolved the
plan is returned anyway, flagged `nutritionIncomplete` / `costIncomplete`, with warnings listing
which days are off.

The layout is customisable. `days` + `mealTypes` set a uniform grid; `dayPlans` — a list of
`{dayIndex, meals}` — sets it per day, so you can drop dinner on a restaurant night or run a
different set on the weekend. When a day skips a meal, its calorie/protein/fiber targets scale down
with it (via a reference split — breakfast : treat : lunch : dinner ≈ 300 : 100 : 600 : 600), so a
partial day is judged fairly instead of always warning "below target"; a full day is unchanged. The
treat is an ordinary slot for that maths, except its recipe must come in under 200 kcal
(`MealPlanOptimizer.TREAT_MAX_CALORIES`).

Set `mealPrepBatchSize` (via `PUT /api/preferences`) to 2 or 3 to let one cooked recipe cover that
many consecutive same-meal-type slots — cook once, eat it a few times. A batch never carries across
a day that skips that meal.

`POST /api/grocerylist/generate` then turns a chosen plan into a shopping list: it sums every
ingredient across the plan's recipes, drops anything already in inventory (name match only — no
unit reconciliation), and prices the remainder from the catalog. Any ingredient it can't price is
still listed (with a null cost) and also named in the response's `missingPrices` array, each with a
`reason` — `NO_PRICE_ON_FILE` (add one via `POST /api/prices`) or `NEEDS_GRAMS_PER_ITEM` (a
`PER_ITEM` price exists but has no `gramsPerItem` to convert grams to a unit count). `missingPrices`
is recalculated on every grocery-list response, so it shrinks as prices are added and the list is
refetched — no regenerate needed.

## Testing

Unit tests (mocked repositories / API clients, no external services needed):

```
cd java-backend
mvn test
```

`ml-service` tests (needs its venv + `pip install -r requirements.txt`; first run downloads the
embedding model):

```
cd ml-service
pytest -q
```

Manual / integration check against a real stack:

1. Start Postgres and the backend as above.
2. Log an item and confirm real macros come back:
   ```
   curl -X POST http://localhost:8080/api/nutrition/log \
     -H "Content-Type: application/json" \
     -d '{"userId":1,"itemName":"banana","quantityGrams":118}'
   ```
3. Log the same item again, then check `nutrition_info` has a single row for it (cache hit, no
   repeat USDA call) while `nutrition_log` has two entries.
4. Log a noisy name (e.g. `"Milk 1L Almond"`) and confirm it normalizes to a sane cache key (`milk
   almond`) instead of creating a duplicate `nutrition_info` row per variant.
5. Seed a few prices (`POST /api/prices`, or upload a receipt), then
   `POST /api/mealplan/generate` with a `weekStartDate` and check the returned slots, totals, and
   warnings. Then `POST /api/grocerylist/generate` with the plan id.
6. Connect to Postgres directly (`psql -U postgres -d pantrydb`) and inspect the tables to confirm
   persistence, not just 200 responses.

Note: USDA's `DEMO_KEY` is shared and rate-limited (roughly 30 requests/hour); a burst of manual
testing can trip a `502 Bad Gateway` ("USDA API Rate Limit Exceeded") — that's the app's
rate-limit handling working as intended, not a bug. Use a personal API key for anything beyond
light spot-checking.
