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
Linux) and open `http://<that-ip>:5173` from a device on the same Wi-Fi.

In Safari, **Share ▸ Add to Home Screen** installs it as an icon that opens full-screen with no
browser chrome.

### The deployed app

Over Wi-Fi the LAN address above only works at home — in a shop the phone is on cellular and the
laptop is not on the internet, which is where the deployed copy comes in:

| | Local | Server |
|---|---|---|
| URL | `http://<LAN-IP>:5173` | `https://<name>.duckdns.org` *(fill in once provisioned)* |
| Frontend | Vite dev server, HMR | static bundle in `/var/www/pantry`, served by host nginx |
| Deploying a change | save the file | `git pull && ./deploy-web.sh` — **a pull alone does not update the served app** |
| Auth | none | nginx basic auth (the app itself still has none) |

Two consequences worth knowing before you touch anything there:

- **The dev server must never run on the server.** `docker-compose.prod.yml` enforces that; see
  [`../docs/deployment.md`](../docs/deployment.md) step 7.
- **The only thing guarding your data is one htpasswd password**, because the app has no login and
  `CURRENT_USER_ID` is hardcoded to 1 in `src/api/config.ts`. `client.ts` maps a 401/403 to
  "Reload the page and enter the password again", which is nginx talking, never the backend.

### On Windows, where Docker runs inside WSL2

Day to day this is one command and a browser — `docker compose up`, then open
**http://localhost:5173** in Windows. The whole stack lives on the WSL side, so nothing has to
cross the boundary and WSL stays invisible.

The friction only appears when something *does* cross it. Two cases will cost you an afternoon if
you hit them cold.

**Keep a WSL terminal open.** WSL2 shuts the VM down once nothing is holding it, and that stops
every container with it. Run `docker compose up` in a WSL window you leave open rather than
`docker compose up -d` from a one-shot `wsl.exe` call, or the stack will vanish moments later.

**A phone cannot reach NAT-mode WSL.** By default WSL2 sits behind its own virtual switch, so
`:5173` works from Windows `localhost` but is invisible to everything else on the Wi-Fi. Fix it
once, with `%USERPROFILE%\.wslconfig`:

```ini
[wsl2]
networkingMode=mirrored
dnsTunneling=true
```

then `wsl --shutdown`, and allow the port through both firewalls **from an elevated PowerShell**:

```powershell
New-NetFirewallRule -DisplayName "WSL web-app 5173" -Direction Inbound `
  -LocalPort 5173 -Protocol TCP -Action Allow

# Mirrored mode routes inbound traffic through the Hyper-V firewall as well.
New-NetFirewallHyperVRule -Name "WSL-web-app-5173" -DisplayName "WSL web-app 5173" `
  -Direction Inbound -VMCreatorId '{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}' `
  -Protocol TCP -LocalPorts 5173 -Action Allow
```

Mirrored networking needs Windows 11 22H2 (build 22621) or newer. To undo it, delete `.wslconfig`
and `wsl --shutdown` again.

**Port 8080.** Any other container publishing 8080 blocks `java-backend` from starting
("port is already allocated"). If it has `restart: always`, stopping it will not be enough — free
the port or change the host side of the mapping in `docker-compose.yml`.

### Without Docker (frontend only)

Node 22+, with the backend stack still running in Docker:

```
cd web-app
npm install
npm run dev          # proxies /api to http://localhost:8081 by default
```

`8081` is the host port `docker-compose.yml` publishes for `java-backend` (the container still
listens on 8080).

**This does not work on Windows when Docker runs inside WSL.** `java-backend` publishes on
`127.0.0.1:8081` — WSL's *own* loopback — which Windows cannot reach. Ports bound to `0.0.0.0`
inside WSL (Postgres, and `web-app` itself) are reachable from Windows; loopback-only ones are not.
Either run the frontend in the compose stack too (the default, and simplest — nothing has to cross
the WSL boundary), or change that mapping to `8081:8080`, accepting that it exposes the API beyond
the machine.

## How it talks to the backend

The dev server proxies `/api/*` to `java-backend` (`vite.config.ts`), and nginx does the same in
production (`nginx.conf`). The browser therefore only ever talks to one origin.

That is the point: **there is no CORS configuration anywhere in this project, and the backend needed
no changes to serve a browser client.** `java-backend` is reached over the compose network by
service name, and its host mapping stays on loopback (`127.0.0.1:8081` → container `8080`) purely
for direct curls. Keep it that way — pointing the browser straight at the backend port would mean
adding CORS config for no benefit.

(The backend did get one unrelated fix during this work: a USDA 400 that broke meal-plan
generation. See `docs/known-issues.md`.)

## Layout

```
web-app/
├── Dockerfile              dev target (Vite) and prod target (build -> nginx)
├── nginx.conf              production: serve the SPA, proxy /api
├── vite.config.ts          host binding, /api proxy, polling file-watch
├── public/                 manifest + icons for Add to Home Screen
└── src/
    ├── theme.css           Pantry Paper palette, reset, shared primitives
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
        ├── GroceryListScreen.tsx   the checklist — the screen used in a shop
        ├── MealPlanScreen.tsx       generate / browse / swap a week's plan
        ├── RecipesScreen.tsx        list, filter, add, edit + "cook from what I have"
        ├── PantryScreen.tsx         inventory and the ingredient-price catalogue
        └── NutritionScreen.tsx      the week's logs, logging, and the targets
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
- **Prices are optional, so money hides itself.** With nothing priced, every cost reads "—", the
  total is a meaningless 0.00, and a "no price on file" panel would just list every ingredient. So
  costs, the budget line and that panel only appear once at least one item is actually priced. The
  checklist — the part used in a shop — needs no prices at all.
- **`missingPrices` is recomputed per response**, so adding a price and refreshing clears the entry.
  The UI says "refresh", not "rebuild" — rebuilding would cost the ticks for no reason.
- **Receipt upload is fire-and-forget** (`202`, before OCR runs, no status endpoint), so the
  Pantry screen's confirmation says it was *accepted* and that there is nothing to check on —
  never that it worked. The shelf-label upload (`/api/prices/from-photo`) is the opposite: it is
  synchronous, so that one does confirm a saved price, and shows the raw OCR text for correcting
  a misread.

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

Every screen in the nav is now real; what is left is behaviour rather than blank screens.

- **No offline support.** Each tick needs the backend reachable. A dropped connection mid-shop
  rolls the tick back instead of queueing it — `localStorage` mirroring was considered and not
  built, and it is the most valuable thing left for the shop case.
- **No frontend tests.** `npm run typecheck` in CI is the only automated check. Because the DTO
  types are hand-maintained against the Java records, a renamed Java field does surface as a type
  error — but nothing verifies rendering or the optimistic-toggle logic.
- **No login.** There is no auth anywhere in the project; a deployment is guarded only by nginx
  basic auth, and everyone sharing the password shares one account's data. The header would attach
  at the `TODO(auth)` choke point in `client.ts`.
- **Regenerating a grocery list still loses every tick** — guarded by a confirmation, but the
  underlying delete-then-insert is unchanged. A backend fix that carried ticks across by item name
  would let the UI drop the warning.
- **`InventoryItem.receipt` is still unverified against a live payload.** It is typed as a nested
  object on the assumption Jackson walks the lazy association. `PantryScreen` reads only whether it
  is present ("from a receipt"), so the screen is correct either way — but the type is still a
  guess.

See `../docs/backend-api.md` for the full endpoint reference.
