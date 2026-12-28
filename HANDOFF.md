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
  icon rail / sidebar) chosen by viewport width, never user-agent. All five screens are built —
  grocery checklist, meal plan, recipes, pantry (inventory + the ingredient-price catalogue) and
  nutrition (the week's logs + the targets editor). Runs on `:5173` locally, and as a static
  bundle behind nginx on the server.
  See [`web-app/README.md`](web-app/README.md).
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
curl -X POST http://localhost:8081/api/nutrition/log \
  -H "Content-Type: application/json" \
  -d '{"userId":1,"itemName":"banana","quantityGrams":118}'
```

A `201` means Postgres, the schema, and the USDA integration are all working. Full setup detail,
including a caveat about reusing an old Postgres volume: [`docs/setup.md`](docs/setup.md).

For recipes, add `java-backend/src/main/resources/data/recipes.csv` (see `RecipeDataLoader.java`
for the column format) before starting the backend, then:

```
curl "http://localhost:8081/api/recipes/search?ingredients=<name>&ingredients=<name>"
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

## Recent changes (2026-12-28)

- **The palette is light now — "Pantry Paper" replaces "Pantry Dusk".** Warm paper
  (`#f7f5f2`), near-black ink, and a single muted sage accent (`#4a6b5a`) carry the whole
  interface. The restraint is deliberate: nothing is coloured unless the colour *is* the
  information.
- **The by-name pastels are gone.** `--pink / --purple / --green / --yellow / --blue` had exactly
  one usage between them outside `theme.css` (the nutrition day bar, now the accent), so they were
  dropped rather than re-tinted. `--success` is now deliberately the same value as `--accent`:
  "done" is the one positive state the app reports, and a hue of its own carried no extra meaning.
- **Semantic colours are desaturated and dark enough to read as text on paper**, and appear only
  as small text, a thin edge, or a pale wash behind a banner — never a filled panel. The
  under-target nutrition bar changed from `--danger` to a neutral grey: most of a day is spent
  under the target, and colouring the ordinary state as a failure made the screen shout at you for
  having logged breakfast.
- **Controls were re-tuned for a light ground**, since several had been drawn for a dark one: cards
  lift with a soft shadow rather than a heavy border, inputs are filled boxes whose border appears
  only on focus, and the segmented switch is a white pill in a recessed track instead of a block of
  accent. The checked-checkbox pair (`--success` fill, `--on-accent` tick) still inverts correctly
  because `--on-accent` is now white.
- **Page titles are set in a system serif** (`--font-display`); body copy, numbers and every
  control stay in the system sans. No webfont is loaded — the app has to work on supermarket
  signal.
- **Browser chrome follows**: `theme-color`, `color-scheme`, the manifest colours and `icon.svg`
  are all light, and the iOS status bar went from `black-translucent` (white glyphs, unreadable on
  paper) to `default`. **`public/apple-touch-icon.png` is still the old dark icon** — it is a
  binary asset and was not regenerated.
- **58 healthy recipes added**, taking the catalogue from 49 to 107. They are written as single
  servings to match the existing data (median ~362 g), reuse 49 of their 58 ingredient names from
  the existing vocabulary so grocery aggregation and the price catalogue still match, and include
  about ten deliberately small ones (35–180 g) as candidates for the sub-200-kcal `TREAT` slot,
  which the optimizer previously had almost nothing to fill — the only genuinely treat-sized
  recipes on file were "Banana with Cinnamon" and a couple of near-misses, the rest of the "small"
  recipes being full meals like an omelette. They also cover gaps in the catalogue's range: there
  was no tofu, mushroom, kale, asparagus or barley recipe at all. Source is tagged `Healthy basics` so they can
  be found or removed as a group. They were POSTed to the running database **and** appended to
  `java-backend/src/main/resources/data/recipes.csv` — the loader skips entirely when
  `recipeRepository.count() > 0`, so the CSV alone would never have reached the existing database,
  and the database alone would never survive a fresh volume.

## Recent changes (2026-12-26)

- **Every screen in the nav is now real.** Pantry and Nutrition were the last two placeholders;
  both are built, which also closes the two gaps that made the rest of the app half-usable —
  there was **no UI for ingredient prices** (so every cost read "—" and the budget line never
  appeared) and **no UI for preferences** (so plans could only ever be built against the server's
  2000 kcal / 100 g / 30 g / 100 budget fallback).
- **`PantryScreen` holds two catalogues behind one sub-tab switch**: inventory items and the price
  catalogue. They are different tables, but a sixth nav entry would crowd the five-tab phone bar
  for a screen used far less than the checklist. The sub-tab is in the URL
  (`/inventory?tab=prices&name=<ingredient>`), which is what lets the grocery list deep-link
  straight to a prefilled price form — mid-shop, retyping an OCR'd ingredient name is exactly the
  step that gets skipped.
- **The two photo uploads are deliberately described differently**, because they behave
  differently. `POST /api/receipts/upload` is `202` fire-and-forget — it returns before OCR runs,
  nothing can be polled, and a downstream failure is only logged server-side — so its confirmation
  says the server *accepted* it and that there is nothing to check on, never that it worked.
  `POST /api/prices/from-photo` is synchronous, so that one does confirm a saved price and shows
  `rawOcrText` for correcting a misread.
- **`NutritionScreen` reads the calendar, not the summary.** `/log-recipe` writes rows with a null
  `userId` and `/api/nutrition/summary` filters by `userId`, so a week of logged recipes is visible
  in the calendar and invisible in the summary. The screen sums day totals from the calendar
  instead, and the week average is divided by the days that actually have logs — a week logged on
  three days is three days' worth, not "57% of target".
- **`RecipesScreen` gained a second mode, "Cook from what I have"** — `GET /api/recipes/search`,
  with a chip list seedable from the pantry in one tap and a `rankBy=mealHistory` toggle. The panel
  states up front that a recipe comes back only when *every* ingredient is covered, because
  otherwise an empty result from a three-ingredient list reads as a broken request. Search returns
  the bare `Recipe` entity (no ingredients getter), so a result fetches its own detail when opened.
- **Shared CSS primitives moved into `theme.css`.** `.stack` lived in `grocery.css`,
  `.section-title` in `mealplan.css`, the form classes in `recipes.css`. Vite CSS imports are
  global, so this worked only as long as every screen happened to be imported — a new screen
  importing just its own stylesheet inherited them by accident of load order. The segmented switch,
  the one-line add forms and the photo-upload cards now live there too, since more than one screen
  uses each.
- **Two responsive fixes, found by auditing rather than by running it.** Five tabs across a 320px
  phone leave ~64px each, and "Meal Plan" wrapped onto a second line there — breaking the fixed
  tab-bar height and making one tab taller than its neighbours; the phone bar now shows "Plan"
  while the accessible name stays "Meal Plan". The sub-tab switches also used `role="tab"` without
  any tabpanel, which is an incomplete pattern — a screen reader announces "tab, 1 of 2" and finds
  no panel. They are a pair of toggle buttons, so they use `aria-pressed` now.
- **Still open:** no offline support (a dropped connection mid-shop rolls a tick back rather than
  queueing it — the most valuable thing left for the shop case), no frontend tests beyond
  `tsc --noEmit`, no auth of any kind, and regenerating a grocery list still loses every tick.
  See [`docs/known-issues.md`](docs/known-issues.md).

## Recent changes (2026-10-21)

- **The stack is set up to deploy to an always-on server**, because the app's whole point is
  ticking items off while standing in a shop — and on a laptop at home it is unreachable exactly
  there. Target: an Oracle Cloud Always Free ARM VM, a free DuckDNS hostname, nginx with
  Let's Encrypt, reached from the phone over cellular.
  [`docs/deployment.md`](docs/deployment.md) is the step-by-step; what follows is what changed in
  the repo for it.
- **`docker-compose.prod.yml` (new) makes the base compose file safe to run on a server.** The base
  file is a *development* stack: `web-app` is the Vite dev server on `0.0.0.0:5173`, which on a
  public VM is a dev tool exposed to the internet **bypassing nginx — so TLS and the password with
  it**, and `postgres` publishes 5432 on all interfaces. The overlay parks `web-app` behind an
  unreachable profile and un-publishes Postgres (`ports: !reset []`). Setting
  `COMPOSE_FILE=docker-compose.yml:docker-compose.prod.yml` in the VM's `.env` means a bare
  `docker compose up -d` cannot forget it. Verify with `docker compose config --services`.
- **The deploy doc pointed nginx at the wrong port.** It proxied `/api/` to `127.0.0.1:8080`, but
  `docker-compose.yml` publishes the backend on **`127.0.0.1:8081`** (host 8081 → container 8080,
  changed to dodge the contended 8080). Every `curl` and the hardening checklist said 8080 too. As
  written, the deployment would have come up and 502'd on every API call.
- **nginx basic auth is now part of the deployment, not an afterthought.** The app has no
  authentication of *any* kind — no Spring Security, `CURRENT_USER_ID` hardcoded to 1 — so a public
  URL otherwise means anyone who finds it can read the data, wipe a grocery list, and spend the
  Gemini key via `POST /api/receipts/upload`. One htpasswd file at server level covers `/` and
  `/api/` alike. The port-80 block stays unauthenticated or ACME challenges fail, and certbot's own
  443 challenge location needs `auth_basic off;` or renewals silently die at 90 days.
- **`deploy-web.sh` (new).** On the VM the frontend is a static bundle in `/var/www/pantry`, not a
  container — so `git pull` does not update the served app. The script wraps the build-and-copy
  dance (and cleans up its temp container on failure, which otherwise breaks the next run).
- **Cache headers were missing from the server config.** `web-app/nginx.conf` has them but the host
  nginx config in the deploy doc did not, so an installed phone app would have cached `index.html`
  and never seen a deploy. Now mirrored: hashed `/assets/` immutable for a year, `index.html`
  `no-cache`.
- **`client.ts` handles 401/403.** Nothing in the backend returns them; they come from nginx when
  the browser's cached basic-auth credentials lapse. Previously that surfaced as "Unexpected
  response (HTTP 401)" — a baffling thing to hit mid-shop. Now it reads "Reload the page and enter
  the password again."
- **The Recipes screen landed** — list, filter, add, edit (`RecipesScreen.tsx`). It does not cover
  `GET /api/recipes/search` ("what can I make from these ingredients"), which is a separate mode.
- Still unbuilt: **Pantry**, **Nutrition**, and any UI for **ingredient prices** — so costs read
  "—" and the budget line stays hidden until prices are POSTed by hand. The checklist itself works
  with no prices at all, which is the part used in a shop.

## Recent changes (2026-09-24)

- **The client is now a web app; `ios-app/` is gone.** The SwiftUI scaffold needed a Mac and Xcode
  to build, which put it permanently out of reach. It was replaced by `web-app/` — React +
  TypeScript + Vite — which runs in any browser on a laptop, phone, or tablet. Little was lost:
  every iOS screen was still a placeholder. What carried over was the design work, not the code —
  the endpoint inventory, the date/money/error decisions, and the Pantry Dusk palette (itself
  replaced by the light Pantry Paper palette on 2026-12-28). The Swift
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
- Still unbuilt at the time: Pantry, Nutrition, and Recipes were placeholder screens (Recipes
  shipped later — see 2026-10-21). Every API-client function they need is already written and typed
  — see the table at the end of `web-app/README.md`.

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
