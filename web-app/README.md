# web-app — React client

The user-facing client for the `meal-grocery-assistant` backend. Runs in any browser: a laptop, an
iPhone, an iPad. Replaces the earlier SwiftUI `ios-app/` scaffold, which needed a Mac and Xcode to
build (its API decisions and colour system were ported here; see git history for the original).

## Running it

It comes up with the rest of the stack:

```
docker compose up --build       # postgres + ml-service + java-backend + web-app
```

Then open **http://localhost:5173**.

To use it on your phone or tablet, find your machine's LAN IP (`ipconfig` on Windows, `ip addr` on
Linux) and open `http://<that-ip>:5173` from a device on the same Wi-Fi. Windows will ask to allow
port 5173 through the firewall the first time — it has to be allowed or the phone cannot connect.

In Safari, **Share ▸ Add to Home Screen** installs it as an icon that opens full-screen with no
browser chrome.

### Without Docker

Node 22+:

```
cd web-app
npm install
npm run dev          # proxies /api to http://localhost:8080 by default
```

## How it talks to the backend

The dev server proxies `/api/*` to `java-backend` (`vite.config.ts`), and nginx does the same in
production (`nginx.conf`). The browser therefore only ever talks to one origin.

That is the point: **there is no CORS configuration anywhere in this project, and the backend needed
no changes at all.** `java-backend` stays bound to `127.0.0.1:8080` and is reached over the compose
network by service name. Keep it that way — pointing the browser straight at `:8080` would mean
adding CORS config to the backend for no benefit.

## Layout

```
web-app/
├── Dockerfile              dev target (Vite) and prod target (build -> nginx)
├── nginx.conf              production: serve the SPA, proxy /api
├── vite.config.ts          host binding, /api proxy, polling file-watch
├── public/                 manifest + icons for Add to Home Screen
└── src/
    ├── theme.css           Pantry Dusk palette, reset, shared primitives
    ├── format.ts           money / grams / macro display rules
    ├── api/
    │   ├── config.ts       same-origin base, single-tenant user id
    │   ├── dates.ts        yyyy-MM-dd helpers (see the timezone note below)
    │   └── client.ts       one function per endpoint + ApiError
    ├── types/              one file per DTO group, mirroring the Java records
    ├── layout/             AppShell: the responsive nav, and the Page wrapper
    ├── components/         Feedback: loading / error / empty / confirm
    ├── state/              activePlan: which plan the grocery list is shopping
    └── screens/
        ├── GroceryListScreen.tsx   built
        ├── MealPlanScreen.tsx      built
        └── PlaceholderScreens.tsx  Pantry, Nutrition, Recipes — not built yet
```

## Responsive behaviour

Three layouts, chosen by **viewport width only** — never by user-agent, so iPad Split View and a
resized laptop window behave correctly instead of the app guessing from the device name.

| | Phone (`<640px`) | iPad (`640–1023px`) | Laptop (`≥1024px`) |
|---|---|---|---|
| Navigation | Bottom tab bar | Left icon rail | Left sidebar with labels |
| Grocery list | One column | Two columns, prices panel beside | Same, wider |
| Meal plan | Day cards stacked | Auto-fill grid | Auto-fill grid |

Touch-target size keys off `(pointer: coarse)` rather than width, and hover styles off
`(hover: hover)`, so a touchscreen laptop gets both right. Safe-area insets (`viewport-fit=cover`)
keep the tab bar clear of the iPhone home indicator.

## Things the backend does that shape this UI

These are not arbitrary UI choices — each one exists because of a backend behaviour.

- **Regenerating a grocery list wipes every tick.** It is delete-then-insert per `meal_plan_id`
  (`docs/known-issues.md`). Losing a half-finished shop is a real cost, so regenerate sits behind a
  confirmation that names the consequence — except when the list is empty, where there is nothing
  to lose.
- **An empty list is ambiguous.** `GET /api/grocerylist/{id}` returns `items: []` both when no list
  has been generated and when inventory covered everything. The two are indistinguishable on the
  wire, so the empty state says both rather than guessing.
- **Every `PATCH` returns the whole list.** Ticking a box therefore costs a full round trip, which
  is slow on supermarket signal. Toggles are optimistic, reconciled against the response, and rolled
  back on failure. A sequence counter stops a slow earlier response from clobbering a newer tick.
- **Plan `warnings` are not persisted.** Only `generate` / `replaceSlot` / `selectForWeek` populate
  them, from the run that just happened; `GET` always returns `[]`. So they are held in component
  state after generating and shown once, with a note saying so.
- **`quantity` is what the recipes need, not what to buy.** Inventory subtraction is name-match-only
  with no amount reconciliation, so the figure is labelled as the recipe requirement.
- **`costIncomplete` means the total is a floor.** Shown as "at least", never as a total.
- **`missingPrices` is recomputed per response**, so adding a price and refreshing clears the entry.
  The UI says "refresh", not "rebuild" — rebuilding would cost the ticks for no reason.
- **Receipt upload is fire-and-forget** (`202`, before OCR runs, no status endpoint). Whatever
  builds the Pantry screen must not imply the items arrived.

## Conventions

- **Dates.** Backend `LocalDate` values are `yyyy-MM-dd` strings and stay strings. Never call
  `new Date("2026-09-01")` on one — that parses as UTC midnight and renders as the previous day west
  of UTC. Use `src/api/dates.ts`, which builds Dates from local parts. `LocalDateTime` values are
  offset-less wall-clock and also stay strings.
- **Money.** Java `BigDecimal` arrives as a JSON number, so it lands in a float. Round only at
  display time, via `formatMoney`.
- **Types are hand-maintained** against the Java DTOs, with the Java record shape recorded in a
  comment above each one. `npm run typecheck` is the only thing standing between a renamed Java
  field and a runtime `undefined`, which is why CI runs it.
- **No UI or state library.** React, the router, and CSS. Adding one should be a deliberate call.

## Still to build

Each has its API-client function already written and typed:

| Screen | Needs |
|---|---|
| Pantry | `getInventory`, `addInventoryItem`, `uploadReceipt` (file input — no camera API needed) |
| Nutrition | `getNutritionCalendar`, `logMeal`, `logRecipe` |
| Recipes | `searchRecipes` (optionally `rankBy: 'mealHistory'`), `getRecipes`, `createRecipe` |
| Prices | `getPrices`, `addPrice`, `addPriceFromPhoto` — reachable from the grocery list's missing-prices panel |

One open question, inherited from the iOS models: `InventoryItem.receipt` is typed as a nested
object because Jackson walks the lazy association, but that was never checked against a live
payload. Verify it when the Pantry screen gets built.

See `../docs/backend-api.md` for the full endpoint reference.
