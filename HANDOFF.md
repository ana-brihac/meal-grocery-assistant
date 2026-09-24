# Handoff: meal-grocery-assistant

## Purpose

A grocery-receipt-to-nutrition tracker with meal planning. Upload a receipt photo → it's OCR'd
(Gemini) and parsed into inventory items and ingredient prices. Separately, log what you ate → the
app looks up nutrition facts (USDA FoodData Central, cached locally, with a Gemini fallback for
misses) and lets you pull date-range summaries of nutrition and spending, combined into one
dashboard endpoint.

On top of that:

- **Recipes** — search for recipes fully makeable from a list of ingredients, log a recipe eaten
  (sums nutrition across its ingredients, scaled by servings), and add/edit recipes at runtime.
  `GET /api/recipes/search?rankBy=mealHistory` re-ranks results by embedding similarity to your
  logged meal history, computed by the Python `ml-service` (sentence-transformers); it falls back
  to the default ingredient-count ordering if `ml-service` is unavailable.
- **Ingredient prices** — a price catalog fed by receipt uploads, manual entry
  (`POST /api/prices`), or an OCR'd shelf price-tag photo (`POST /api/prices/from-photo`).
- **Meal plans** — `POST /api/mealplan/generate` builds a week of slots (breakfast / lunch / dinner
  / a sub-200-kcal healthy treat by default) so each day's calories land within ±100 kcal of the
  target, protein/fiber clear ~90% of target, and the whole plan stays under the weekly budget. The
  layout is customisable: `days` + `mealTypes` for a uniform grid, or `dayPlans`
  (`[{dayIndex, meals}]`) to skip a meal on one day / vary it day to day. Plans are persisted; you
  can browse history, swap a single meal, and reuse a past plan for a new week. `mealPrepBatchSize`
  (a preference) lets one cooked recipe cover 2–3 consecutive same-meal slots (never across a day
  that skips that meal).
- **Grocery lists** — `POST /api/grocerylist/generate` turns a chosen plan into a shopping list:
  aggregate its ingredients, drop what's already in inventory, price the rest. Ingredients with no
  usable price are still listed and named in the response's `missingPrices` (with a `reason`:
  `NO_PRICE_ON_FILE` or `NEEDS_GRAMS_PER_ITEM`) so the client can prompt the user to fill them in;
  it's recomputed on every grocery-list response, so it clears as prices are added.

## Architecture at a glance

- **`web-app/`** — React + TypeScript (Vite) SPA, the only client. Runs in any browser: laptop,
  iPhone, iPad. Its dev server proxies `/api` to `java-backend`, so the browser sees one origin and
  there is no CORS config anywhere in the project. Responsive across three layouts (bottom tabs /
  icon rail / sidebar) chosen by viewport width, never user-agent. Two screens are built — the
  grocery checklist and the meal plan; Pantry, Nutrition and Recipes are placeholders. Runs on
  `:5173`. See [`web-app/README.md`](web-app/README.md).
- **`java-backend/`** — Spring Boot 3.3.4 (Java 21) REST API. Does essentially all the real work:
  receipts, inventory, nutrition, spending, dashboard, recipes, ingredient prices, meal plans,
  grocery lists. Runs on `:8080`.
- **`ml-service/`** — Python/FastAPI. Hosts one real feature: `POST /recommendations`, which embeds
  candidate recipes and meal history with sentence-transformers (`all-MiniLM-L6-v2`) and ranks
  candidates by cosine similarity. Still has the legacy `/ping` route. Containerized — `ml-service/Dockerfile`
  bakes the model into the image and preloads it at startup; it comes up with the rest of the stack
  via `docker compose`. See [`docs/ml-service.md`](docs/ml-service.md).
- **Postgres 16** — schema is hand-written SQL under `db/init/`, no migration tool. Runs on
  `:5432`.

All four services run together with `docker compose up --build` (Postgres + `ml-service` +
`java-backend` + `web-app`, health-gated startup, API keys from a repo-root `.env`) — then open
**http://localhost:5173**. Running the backend directly with `mvn spring-boot:run` against
`docker compose up -d postgres` is still fine for iterating on Java. Full VM deployment (nginx + HTTPS): [`docs/deployment.md`](docs/deployment.md).

```
browser (:5173 web-app) → /api/* → java-backend        # same origin, so no CORS

receipt image → java-backend → Gemini (OCR) → inventory_items + ingredient_price
nutrition log → java-backend → USDA FoodData Central (cached, Gemini fallback) → nutrition_info / nutrition_log
recipe search → java-backend → recipes / recipe_ingredients (CSV on startup, or POST/PUT /api/recipes)
   rankBy=mealHistory ↓
                  java-backend → ml-service POST /recommendations (sentence-transformers)
meal plan     → java-backend → MealPlanOptimizer (nutrition + ingredient_price) → meal_plan / meal_plan_slot
grocery list  → java-backend → aggregate slots − inventory → grocery_list_item
                       ↓
                  Postgres (pantrydb)
```

Full detail: [`docs/architecture.md`](docs/architecture.md).

## Getting started

Whole stack in containers:

```
# create .env in the repo root with USDA_API_KEY and OCR_API_KEY (see .env.example / docs/setup.md)
docker compose up --build            # Postgres + ml-service + java-backend + web-app
```

Then open **http://localhost:5173**. From a phone or tablet on the same Wi-Fi, use
`http://<your-LAN-IP>:5173` — `web-app` binds `0.0.0.0` for exactly that, and Safari's
**Share ▸ Add to Home Screen** turns it into a full-screen icon. Never expose `5173` on a public
server; `docs/deployment.md` covers serving the static build behind nginx instead.

Or run just the backend against a containerized Postgres (handy while editing Java):

```
docker compose up -d postgres
cd java-backend
export USDA_API_KEY=...     # mvn spring-boot:run doesn't read .env automatically
export OCR_API_KEY=...
export ML_SERVICE_BASE_URL=http://localhost:8000   # only if you also run ml-service locally
mvn spring-boot:run
```

Verify with:

```
curl -X POST http://localhost:8080/api/nutrition/log \
  -H "Content-Type: application/json" \
  -d '{"userId":1,"itemName":"banana","quantityGrams":118}'
```

A `201` means Postgres, the schema, and the USDA integration are all working. Full setup detail,
including a caveat about reusing an old Postgres volume: [`docs/setup.md`](docs/setup.md).

For recipes, add `java-backend/src/main/resources/data/recipes.csv` (see `RecipeDataLoader.java`
for the column format) before starting the backend, then:

```
curl "http://localhost:8080/api/recipes/search?ingredients=<name>&ingredients=<name>"
```

Add `&rankBy=mealHistory` to re-rank by meal-history similarity — this needs `ml-service` running.
It comes up automatically with `docker compose up`; to run it standalone,
`cd ml-service && uvicorn app.main:app --port 8000` after `pip install -r requirements.txt` into a
venv. If it's down the search still succeeds, just with the default ordering.

To try meal planning: seed a few prices (`POST /api/prices` or a receipt upload), then
`POST /api/mealplan/generate` with `{"weekStartDate":"2026-09-01"}`, then
`POST /api/grocerylist/generate` with the returned plan id.

See `docs/testing.md` for the full manual verification checklist, and `docs/ml-service.md` for the
recommendation service.

## Where to go next

| Doc | Covers |
|---|---|
| [`web-app/README.md`](web-app/README.md) | The React client — running it, layout, the backend behaviours that shape its UI |
| [`docs/architecture.md`](docs/architecture.md) | Services, package layout, data flows, conventions |
| [`docs/setup.md`](docs/setup.md) | Prerequisites, env vars, running the full stack locally |
| [`docs/backend-api.md`](docs/backend-api.md) | Every endpoint, request/response shapes, error handling, the async receipt pipeline |
| [`docs/database.md`](docs/database.md) | Tables, schema-validation gotchas, the entity/column type pairing rule |
| [`docs/testing.md`](docs/testing.md) | What `mvn test` actually covers (and doesn't), manual verification checklist |
| [`docs/third-party-integrations.md`](docs/third-party-integrations.md) | USDA FoodData Central and Gemini — endpoints, config, known rough edges |
| [`docs/known-issues.md`](docs/known-issues.md) | Open issues, recently-fixed bugs worth knowing about, TODOs |
| [`docs/ml-service.md`](docs/ml-service.md) | The Python `ml-service` — the recommendation endpoint, how it's called, how to run it |

## Recent changes (2026-09-24)

- **The client is now a web app; `ios-app/` is gone.** The SwiftUI scaffold needed a Mac and Xcode
  to build, which put it permanently out of reach. It was replaced by `web-app/` — React +
  TypeScript + Vite — which runs in any browser on a laptop, phone, or tablet. Little was lost:
  every iOS screen was still a placeholder. What carried over was the design work, not the code —
  the endpoint inventory, the date/money/error decisions, and the Pantry Dusk palette. The Swift
  originals are in git history (commits `0df3440`, `dced74c`).
- **No CORS config exists, and the backend needed no changes to serve a browser.** `web-app`'s dev
  server (and nginx in production) proxies `/api` to `java-backend`, so the browser only ever talks
  to one origin. `java-backend` keeps its `127.0.0.1:8080` binding untouched.
- **One unrelated backend bug did have to be fixed**, found by actually running the stack: USDA
  answers `400` to any ingredient name containing Lucene query syntax, and six names in
  `recipes.csv` have a `/` or parentheses. That 400 fell through to a **500**, and with no
  per-ingredient isolation it **failed the whole week's meal-plan generation** — so the grocery list
  was unreachable. `NutritionApiClient.sanitizeQuery` now strips those characters from the outbound
  query (not the cache key), and `getOrFetchNutritionInfo` isolates a per-name failure into the
  existing Gemini-fallback path. A real USDA outage still surfaces as a 502. `mvn test` is now
  **220** (`+12`).
- **Verified end to end against the live stack**, not just typechecked: plan generation went from a
  500 to a 22-slot plan, a 71-item grocery list, and a tick that persisted to Postgres.
- **The grocery checklist is the first real screen** — the point of the whole app: tick items off
  while standing in the shop. Toggles are optimistic with rollback, because every `PATCH` returns
  the whole list and a round trip per tap is painful on supermarket signal. Regenerate sits behind
  a confirmation that spells out the consequence, since regenerating is delete-then-insert and
  **wipes every tick**. A minimal Meal Plan screen ships with it, because a list needs a plan id.
- **Responsive by width, never user-agent** — bottom tab bar under 640px, icon rail to 1023px,
  sidebar beyond. Touch-target sizing keys off `(pointer: coarse)` and hover off `(hover: hover)`,
  so a touchscreen laptop gets both right. Safe-area insets keep the tab bar off the iPhone home
  indicator, and a web manifest makes Add to Home Screen open it full-screen.
- **CI gained a third job** — `npm ci`, `tsc --noEmit`, `vite build`. The typecheck is the real
  check: the TS DTO types are hand-maintained against the Java records, so a renamed Java field
  surfaces as a type error instead of a runtime `undefined`.
- Still unbuilt: Pantry, Nutrition, and Recipes are placeholder screens. Every API-client function
  they need is already written and typed — see the table at the end of `web-app/README.md`.

## Recent changes (2026-09-10)

- **Meal-plan layout is customisable per day.** `POST /api/mealplan/generate` now takes an
  optional `dayPlans` — `[{dayIndex (0-based), meals: [...] }]` — alongside the flat
  `days` + `mealTypes`. When present it wins; when absent the flat form is expanded into the same
  per-day structure (`MealPlanService.buildLayout`). Use it to skip a meal on one day (restaurant
  night) or vary the set day to day. `400` on a null/negative or duplicate `dayIndex`, or a day
  with no meals. Meal names are case-insensitive.
- **A daily "healthy treat" slot.** `TREAT` is now the 4th meal in the default set
  (`BREAKFAST, LUNCH, DINNER, TREAT`). It's an ordinary slot for the calorie band + macro floors,
  except its recipe must come in under `MealPlanOptimizer.TREAT_MAX_CALORIES` (200 kcal); treat
  columns are filled first so the light-recipe pool isn't eaten by the main meals.
- **Per-meal-type calorie proportions.** `MealPlanOptimizer.MEAL_CALORIE_FRACTION` (B : TREAT :
  L : D ≈ 300 : 100 : 600 : 600, normalised) scales a day's calorie / protein / fiber targets to
  the meals it actually has — a full day is unchanged (1.0), a day that skips dinner is judged
  against ~62% instead of always warning "below target". The scorer also aims each slot at its own
  share (light breakfast, bigger dinner). Applied in `selectPlan`, `dayWithinTargets`,
  `reoptimiseSlot`, `worstSlot`.
- **Optimizer batch-fill fix.** The chosen recipe (including a least-bad fallback that overshoots
  a tight day) is now always placed in its own slot — the calorie-ceiling guard only limits how
  far a meal-prep batch forward-fills, never the pick's own slot. Previously a fallback could be
  silently dropped, leaving a slot empty.
- **`mvn test` is now 208** (`+12`: per-day layout validation, treat cap, sparse grid, batch
  gap-break, proportional-target scaling); `pytest` still 16.

## Recent changes (2026-09-08)

- **Full stack is containerized.** `docker compose up --build` brings up Postgres, `ml-service`,
  and `java-backend` together — health-gated startup (`java-backend` waits for Postgres's
  `pg_isready`), API keys substituted from a repo-root `.env` (see `.env.example`), `db/init/`
  mount and `pantry_pg_data` volume unchanged. `java-backend/Dockerfile` is a multi-stage Maven →
  slim-JRE build; `ml-service/Dockerfile` bakes `all-MiniLM-L6-v2` into the image and preloads it
  at startup. `java-backend` is published on `127.0.0.1:8080` (reach it through a reverse proxy on
  a server — see [`docs/deployment.md`](docs/deployment.md), a full Oracle Cloud VM + nginx +
  Let's Encrypt guide).
- **`rankBy=mealHistory` actually uses the ML signal now.** Two latent bugs made it silently fall
  back to the default ordering whenever any meal history existed: `MlServiceClient` serialized
  `logged_at` as a numeric array (Pydantic rejected it 422), and the first post-restart call
  cold-loaded the model past the 5s client timeout. Fixed (ISO-8601 serialization + startup model
  preload). New `db/init/008_users_seed.sql` seeds the default `users` id 1 row so
  `POST /api/nutrition/log {"userId":1}` works on a fresh volume.
- **`mvn test` is now 196** (added `MlServiceClientTest` request-body coverage); `pytest` still 16.

## Recent changes (2026-09-01)

- **Uniform response shape.** Controllers now return raw DTOs — the old `ApiResponse<T>
  {success, data, error}` envelope is gone. Errors are RFC 9457 `ProblemDetail`
  (`application/problem+json`) from `GlobalExceptionHandler`: `NotFoundException` → 404,
  `BadRequestException` → 400, `NutritionApiException` → 502, else → 500. `POST
  /api/receipts/upload` is now `202`; `POST /api/mealplan/generate` and
  `POST /api/grocerylist/generate` are `201`. See [`docs/backend-api.md`](docs/backend-api.md).
- **Test coverage + CI.** `mvn test` covers services, every controller, and a `@WebMvcTest`
  for error mapping; `pytest` is 16 (incl. a `TestClient` test of `POST /recommendations`).
  [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs both on every PR and on pushes to
  `main` / `ana-brihac/**`.

## If you only read one more thing

[`docs/known-issues.md`](docs/known-issues.md) — it lists what's actually rough or unfinished right
now (an unwired `AsyncConfig`, silent failure paths in receipt upload, the meal-plan optimizer's
untuned scoring weights, name-match-only inventory subtraction) so you don't have to rediscover any
of it the hard way.
