# Deployment

How to run the full stack (Postgres + `ml-service` + `java-backend` + the `web-app` bundle) on a
single always-on VM, behind an nginx reverse proxy with HTTPS.

This guide targets the **Oracle Cloud Infrastructure (OCI) Always Free** tier because it gives you a
genuinely always-on machine with enough RAM to run all three containers plus a
`sentence-transformers` model. Nothing here is OCI-specific except the "Provision the VM" and
"Cloud-side firewall" sections — the rest applies to any Ubuntu host.

---

## 0. What you'll end up with

```
                    Internet
                       │  :80 / :443
                       ▼
             ┌───────────────────┐
             │  nginx (host)     │   TLS (Let's Encrypt) + basic auth
             └────┬─────────┬────┘
        /  ───────┘         └────────  /api/  ──┐
        ▼                                       ▼
  /var/www/pantry                proxy_pass http://127.0.0.1:8081
  (web-app static bundle)                       │
                                                ▼
   ┌───────────────────────────────────────────────┐
   │  docker compose  (bridge network)             │
   │                                               │
   │   java-backend ──► ml-service (ml-service:8000)│
   │        │                                      │
   │        ▼                                      │
   │     postgres  (pantry_pg_data volume)         │
   └───────────────────────────────────────────────┘
```

- Only nginx is exposed to the internet (ports 80/443). Postgres and `ml-service` are never
  published on a host port; `java-backend` is published only on `127.0.0.1:8081` (loopback), so the
  only way in from outside is through nginx.
- The three containers talk to each other over the compose bridge network by service name
  (`postgres`, `ml-service`, `java-backend`).
- The app and the API share one origin (`/` and `/api/` on the same host), which is why the browser
  never makes a cross-origin request and `java-backend` carries no CORS configuration. Keep it that
  way when changing this config.
- **`web-app`'s dev server (port 5173) must not be exposed on a server.** It is a development tool,
  and it bypasses nginx — so TLS and the password with it. On the VM you serve the static build
  instead (step 8), and `docker-compose.prod.yml` keeps the dev server from starting at all
  (step 7).
- **The app has no authentication of its own**, so nginx basic auth is the only thing standing
  between the internet and your data (and your Gemini key). Step 8 sets it up; it is not optional.

---

## 1. Provision the VM (Oracle Cloud Always Free)

1. Create an OCI account and sign in to the Console.
2. **Compute → Instances → Create instance.**
   - **Image:** Canonical Ubuntu 24.04 (or 22.04).
   - **Shape:** `VM.Standard.A1.Flex` (Ampere / ARM). The Always Free allowance is up to 4 OCPU and
     24 GB RAM across all your A1 instances — 2 OCPU / 12 GB is plenty for this stack and leaves
     headroom. (The older `VM.Standard.E2.1.Micro` AMD micro shape is also Always Free but its 1 GB
     RAM is too small once the embedding model loads.)
   - **SSH keys:** upload your public key — you'll need the matching private key to connect.
   - **Networking:** let it create a new VCN and subnet, and make sure the instance gets a **public
     IPv4 address**.
3. Note the instance's **public IP** once it boots.
4. Point a DNS **A record** for your domain (e.g. `pantry.example.com`) at that public IP. HTTPS
   issuance in step 9 needs the name to resolve before you start.

   **You need a hostname, not just the IP** — Let's Encrypt will not issue a certificate for a bare
   IP address. If you don't own a domain, a free [DuckDNS](https://duckdns.org) subdomain
   (`something.duckdns.org`, pointed at the public IP from its dashboard) works with certbot's HTTP
   challenge exactly like any other name. Check it resolves before step 9:
   `nslookup something.duckdns.org`.

> **ARM note:** the A1 shape is `aarch64`. All four base images used here
> (`postgres:16`, `python:3.12-slim`, `maven:3.9-eclipse-temurin-21`, `eclipse-temurin:21-jre-jammy`)
> are multi-arch and pull an arm64 variant automatically, and the CPU-only PyTorch wheel the
> `ml-service` image installs has an `aarch64` build. Because the images are **built on the VM
> itself** (`docker compose build`), architecture takes care of itself — you don't need buildx or
> cross-compilation. Building `java-backend` downloads the full Maven dependency set the first time
> and the `ml-service` build downloads PyTorch (~200 MB) plus bakes the ~80 MB embedding model, so
> the first `docker compose build` on a fresh VM takes a while; subsequent builds reuse the layer
> cache.

---

## 2. Connect and update

```bash
ssh ubuntu@<public-ip>
sudo apt-get update && sudo apt-get -y upgrade
```

---

## 3. Install Docker Engine + Compose plugin

Use Docker's official apt repository (the `docker.io` package in Ubuntu's own repo is older and
ships Compose v1):

```bash
sudo apt-get -y install ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
  https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt-get update
sudo apt-get -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# run docker without sudo (log out / back in afterwards for it to take effect)
sudo usermod -aG docker $USER
```

Verify:

```bash
docker version
docker compose version      # expect v2.x ("compose plugin"), invoked as `docker compose`
```

> This repo's files say `docker-compose` (the v1 hyphenated binary) in a few places for historical
> reasons. On the VM use `docker compose` (space). The compose file itself is compatible with both.

---

## 4. Get the code and configure secrets

```bash
sudo apt-get -y install git
git clone <your-repo-url> meal-grocery-assistant
cd meal-grocery-assistant

cp .env.example .env
nano .env        # fill in real values — see below
```

`.env` must contain (see `.env.example` for the annotated template):

| Variable        | What it is                                                                 |
|-----------------|---------------------------------------------------------------------------|
| `OCR_API_KEY`   | Gemini API key — receipt OCR, price-tag OCR, fallback nutrition estimate. |
| `USDA_API_KEY`  | USDA FoodData Central key (`DEMO_KEY` works for light testing only).      |

`.env` is gitignored — it never gets committed. `docker compose` reads it automatically from the
project directory for `${VAR}` substitution in `docker-compose.yml`, and passes `OCR_API_KEY` /
`USDA_API_KEY` through to the `java-backend` container as environment variables. The compose file
uses `${OCR_API_KEY:?...}` / `${USDA_API_KEY:?...}`, so `docker compose up` fails fast with a clear
message if either is missing or empty.

Database credentials are **not** in `.env` — Postgres runs only on the internal compose network with
the default `postgres` / `postgres` / `pantrydb` values baked into `docker-compose.yml`, and is
never reachable from outside the host. If you want to change them, edit the `postgres` service
environment and the `SPRING_DATASOURCE_*` values in `docker-compose.yml` together.

### Optional: recipe dataset

Recipe search and meal-plan generation need `java-backend/src/main/resources/data/recipes.csv`
(see `RecipeDataLoader.java` for the column format). It's loaded into the DB once on the first
backend startup. If you add it after the stack is already running, restart the backend:
`docker compose restart java-backend`.

---

## 5. How the services are published

`docker-compose.yml` plus the `docker-compose.prod.yml` overlay (step 7) are set up for this:

- **`java-backend`** publishes `127.0.0.1:8081:8080` — loopback only, and note the ports differ:
  the **host** side is 8081, the container still listens on 8080. `curl http://127.0.0.1:8081/api/inventory`
  works **on the VM** (and 8081 is what nginx must proxy to), but nothing on it is reachable from
  the internet even before the firewall rules below.
- **`ml-service`** uses `expose` (no host port) — reachable only from `java-backend` over the
  compose network.
- **`postgres`** publishes `5432:5432` in the base file, which is convenient for pointing a DB
  client at it over an SSH tunnel while developing. The `docker-compose.prod.yml` overlay
  un-publishes it (`ports: !reset []`), so on the VM it is internal-only like `ml-service`. The
  firewall never opens 5432 either way.
- **`web-app`** is in the base file as the Vite dev server on `0.0.0.0:5173`. The overlay assigns it
  an unreachable profile so it never starts on a server — see step 7, and the static bundle in
  step 8.

---

## 6. Firewall

Two layers have to agree: OCI's virtual firewall (security list / NSG) **and** the iptables rules
inside the Ubuntu instance. Oracle's Ubuntu image ships with a restrictive `INPUT` chain that
already blocks most inbound traffic, so you must open ports in *both* places.

### 6a. Cloud-side (OCI Console)

**Networking → Virtual Cloud Networks → your VCN → Security Lists → Default Security List →
Add Ingress Rules:**

| Source CIDR | Protocol | Dest. port | Purpose |
|-------------|----------|-----------|---------|
| `0.0.0.0/0` | TCP      | 80        | HTTP (redirects to HTTPS + ACME challenge) |
| `0.0.0.0/0` | TCP      | 443       | HTTPS |

Port 22 (SSH) is already allowed by the default rule. **Do not** add ingress rules for 8081, 8000,
or 5432 — those stay internal.

### 6b. Instance-side (iptables)

Oracle's Ubuntu image has an `INPUT` chain ending in a `REJECT` rule; new `ACCEPT` rules must be
inserted *before* it. Insert at an explicit position (the SSH rule is usually rule 5 or 6 — check
with `sudo iptables -L INPUT --line-numbers`):

```bash
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 7 -m state --state NEW -p tcp --dport 443 -j ACCEPT

# persist across reboots
sudo apt-get -y install netfilter-persistent iptables-persistent
sudo netfilter-persistent save
```

If you prefer `ufw`, first make sure its rules land ahead of Oracle's REJECT (they normally do once
`ufw` is enabled): `sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable`.

The container ports need **no** rules here — Docker's own iptables chains handle the compose bridge
network, and nothing is published beyond loopback after step 5.

---

## 7. Bring the stack up

### First: the server overlay (not optional)

`docker-compose.yml` is a **development** stack, and two of its services are actively wrong on a
public machine:

- **`web-app`** runs the Vite dev server bound to `0.0.0.0:5173`. That is a development tool
  published straight to the internet, reached *without* passing through nginx — so without TLS and
  without the basic-auth password. On the VM the frontend is the static bundle instead (step 8).
- **`postgres`** publishes `5432` on all interfaces. The firewall keeps it off the internet, but it
  has no reason to listen publicly at all.

`docker-compose.prod.yml` fixes both, and is committed to the repo. Point Compose at it by adding
one line to the VM's `.env` — Compose reads its own variables from there, so a bare
`docker compose up -d` then does the right thing and cannot be forgotten later:

```
COMPOSE_FILE=docker-compose.yml:docker-compose.prod.yml
```

Confirm it took effect before bringing anything up — `web-app` must **not** be listed:

```bash
docker compose config --services       # expect: ml-service, postgres, java-backend
```

If it is still listed, your Compose is not reading `COMPOSE_FILE`; pass both files by hand instead
(`docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build`). The overlay needs
Compose **v2.24+** for the `!reset` tag that un-publishes the Postgres port; `docker compose version`
on a current Docker install is well past that.

### Then bring it up

```bash
cd ~/meal-grocery-assistant
docker compose up -d --build
```

Watch it come up:

```bash
docker compose ps
docker compose logs -f java-backend      # Ctrl-C to stop following
```

Startup ordering is handled in `docker-compose.yml`:

- `postgres` has a `pg_isready` healthcheck; `java-backend` has `depends_on: postgres:
  { condition: service_healthy }`, so it won't start until the database accepts connections. On the
  **very first** start Postgres also runs every script in `db/init/` against the fresh
  `pantry_pg_data` volume — that's what creates the schema and seeds the default rows the app
  expects (`user_preference` id 1, `users` id 1). `java-backend` runs Hibernate with
  `ddl-auto: validate` and refuses to boot if the schema is missing or stale.
- `java-backend` depends on `ml-service` with `condition: service_started` only (not
  `service_healthy`) — `MlServiceClient` degrades gracefully to default recipe ordering if
  `ml-service` is down, so the backend must not block on it.

Health-check from the VM:

```bash
curl -fsS http://127.0.0.1:8081/api/inventory        # -> 200, JSON array (possibly [])
```

### Schema upgrades on an existing volume

`db/init/` scripts run **only** against an empty data directory. If you `git pull` a change that
adds a new script and the `pantry_pg_data` volume already exists, apply it by hand:

```bash
docker compose exec -T postgres psql -U postgres -d pantrydb < db/init/00X_whatever.sql
```

or, if you can afford to lose the data, recreate the volume: `docker compose down -v && docker compose up -d`.

---

## 8. nginx reverse proxy

Run nginx on the **host** (not in a container) so it owns 80/443 directly and certbot can manage it.

```bash
sudo apt-get -y install nginx
```

### Password-protect it first

**The app has no authentication of its own.** There is no Spring Security in `java-backend`, every
endpoint is open, and `CURRENT_USER_ID` is hardcoded to 1 in `web-app/src/api/config.ts`. On a
public URL that means anyone who finds it can read your data, wipe a half-finished grocery list, and
spend your Gemini key by POSTing photos to `/api/receipts/upload`.

One htpasswd file closes all of that:

```bash
sudo apt-get -y install apache2-utils
sudo htpasswd -c /etc/nginx/.htpasswd <your-username>     # prompts for a password
```

It is applied at **server level** in the config below, so it covers the app, `/api/`, the web
manifest and the icons together. No client-side change is needed: the browser caches the
credentials per origin and re-sends them on the app's own `fetch` calls, which are same-origin by
design.

Create `/etc/nginx/sites-available/pantry`:

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name pantry.example.com;

    # certbot writes ACME challenge files here; everything else -> HTTPS.
    # NOTE: no auth_basic anywhere in this server block. Let's Encrypt fetches
    # the challenge file unauthenticated, so password-protecting port 80 breaks
    # both issuance and every later renewal.
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location / { return 301 https://$host$request_uri; }
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name pantry.example.com;

    # placeholder certs until certbot swaps in real ones (step 9)
    ssl_certificate     /etc/ssl/certs/ssl-cert-snakeoil.pem;
    ssl_certificate_key /etc/ssl/private/ssl-cert-snakeoil.key;

    # The app has no login of its own — see "Password-protect it first" above.
    # At server level so it covers /, /api/, the manifest and the icons alike.
    auth_basic           "Pantry";
    auth_basic_user_file /etc/nginx/.htpasswd;

    # 25m to match web-app/nginx.conf, the app's own production config. iPhone
    # receipt photos are a few MB each.
    client_max_body_size 25m;      # receipt / price-tag image uploads

    # The web app's built assets. See "Serving the web app" below for how they
    # get here. Any unknown path is a client-side route, not a 404.
    root /var/www/pantry;
    index index.html;

    # Caching, mirroring web-app/nginx.conf (the `prod` image's own config).
    # Vite gives assets content-hashed filenames, so they are safe to cache
    # forever — but index.html must NOT be, or an installed phone app keeps
    # loading an old bundle and never sees a deploy.
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    location = /index.html {
        add_header Cache-Control "no-cache";
    }

    location / {
        try_files $uri $uri/ /index.html;
    }

    # The API, on the same origin as the app — which is why the browser never
    # makes a cross-origin request and the backend needs no CORS config.
    location /api/ {
        # 8081 is the HOST port docker-compose publishes; the container
        # listens on 8080. Pointing this at 8080 is a 502.
        proxy_pass http://127.0.0.1:8081;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;       # USDA/Gemini lookups on a cold cache can be slow
    }
}
```

### Serving the web app

`web-app` is published on `5173` for **local development only** — do not expose that port on a
server. On the VM, build the static bundle and let the host nginx serve it:

```bash
cd ~/meal-grocery-assistant/web-app
docker build --target build -t pantry-web-build .
# Copy the built assets out of the image into nginx's docroot.
sudo mkdir -p /var/www/pantry
docker create --name pantry-web-tmp pantry-web-build
sudo docker cp pantry-web-tmp:/app/dist/. /var/www/pantry/
docker rm pantry-web-tmp
sudo chown -R www-data:www-data /var/www/pantry
```

`deploy-web.sh` in the repo root wraps exactly that sequence (including cleaning up the temp
container when a copy fails, which otherwise makes the next run fail on the container name):

```bash
cd ~/meal-grocery-assistant
./deploy-web.sh
```

Re-run it after every frontend change — a `git pull` that touches `web-app/` is not live until you
do. The backend is separate: `docker compose up -d --build`.

The alternative is the `prod` Dockerfile target, which bakes the bundle into its own nginx image —
useful if you would rather run the frontend as a container behind the host nginx than copy files
onto the host. Its `nginx.conf` proxies `/api/` to `java-backend:8080` over the compose network.

Enable it and reload:

```bash
sudo ln -s /etc/nginx/sites-available/pantry /etc/nginx/sites-enabled/pantry
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

---

## 9. HTTPS with Let's Encrypt

```bash
sudo snap install --classic certbot
sudo ln -sf /snap/bin/certbot /usr/bin/certbot

sudo certbot --nginx -d pantry.example.com --redirect --agree-tos -m you@example.com --no-eff-email
```

If certbot adds its own `/.well-known/acme-challenge/` location to the **443** block, give that
one `auth_basic off;` — the basic-auth password would otherwise lock Let's Encrypt out of every
future renewal, and the certificate would silently expire in 90 days. The port-80 block above
already has no auth at all, which is what the initial issuance uses.

certbot edits the nginx config in place to point at the issued certificate and sets up renewal.
Verify auto-renewal is scheduled:

```bash
systemctl list-timers | grep certbot        # snap installs a systemd timer
sudo certbot renew --dry-run
```

Test from your laptop:

```bash
curl -fsS -u <your-username> https://pantry.example.com/api/inventory
```

Without `-u` that returns **401** — which is the point, and worth confirming too.

---

## 10. Day-to-day operations

| Task | Command (from `~/meal-grocery-assistant`) |
|---|---|
| Deploy a backend change | `git pull && docker compose up -d --build` |
| Deploy a frontend change | `git pull && ./deploy-web.sh` — the compose stack does **not** serve the app here, so a backend-only deploy leaves the phone on the old bundle |
| Tail logs | `docker compose logs -f java-backend ml-service` |
| Restart one service | `docker compose restart java-backend` |
| Stop everything (keep DB) | `docker compose down` |
| Stop and wipe the DB | `docker compose down -v` |
| DB shell | `docker compose exec postgres psql -U postgres -d pantrydb` |
| Disk usage | `docker system df` — prune old build layers with `docker builder prune` |
| Back up the DB | `docker compose exec -T postgres pg_dump -U postgres pantrydb | gzip > backup-$(date +%F).sql.gz` |

### Restore a backup

```bash
gunzip -c backup-YYYY-MM-DD.sql.gz | docker compose exec -T postgres psql -U postgres -d pantrydb
```

---

## 11. Hardening checklist

- **SSH:** disable password auth (`PasswordAuthentication no` in `/etc/ssh/sshd_config`), keep it
  key-only. Consider restricting the OCI ingress rule for port 22 to your own IP.
- **No unintended public ports:** `sudo ss -ltnp` should show `nginx` on 80/443, `sshd` on 22, and
  `docker-proxy` on `127.0.0.1:8081` (loopback). Nothing on **5173** (the Vite dev server),
  **8000** (`ml-service`) or **5432** (Postgres) may appear at all. If any of those three do, the
  `docker-compose.prod.yml` overlay is not in effect — see step 7.
- **The password is the only thing guarding the app.** It has no login of its own and
  `CURRENT_USER_ID` is hardcoded to 1, so it is strictly single-user: everyone who knows the
  htpasswd password shares one account's data. Treat that password as the whole security boundary,
  and don't reuse it elsewhere.
- **Unattended upgrades:** `sudo apt-get -y install unattended-upgrades` for automatic security
  patches.
- **`.env` permissions:** `chmod 600 .env`.
- **Image freshness:** periodically `docker compose build --pull` to pick up base-image security
  updates, then `docker compose up -d`.
- **Never put a credential in the git remote URL.** A token embedded in
  `https://user:TOKEN@github.com/...` is stored in plaintext in `.git/config` and travels with every
  clone. Use a read-only **deploy key** on the VM (`ssh-keygen -t ed25519`, add the public half to
  the repo's Deploy keys) and clone the SSH URL.
- **Secrets rotation:** if a key leaks, rotate it with the provider, update `.env`, and
  `docker compose up -d java-backend`. After rotating `OCR_API_KEY`, also delete any null-macro rows
  from `nutrition_info` so failed lookups retry (see `docs/setup.md`).
- **Postgres credentials:** the default `postgres`/`postgres` is acceptable only because the port is
  never exposed. If you publish it for any reason, change the password first.
