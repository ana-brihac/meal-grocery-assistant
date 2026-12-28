#!/usr/bin/env bash
#
# Rebuild the web app's static bundle and publish it to nginx's docroot on the VM.
#
# Run this on the SERVER after every frontend change (a `git pull` that touches
# web-app/). The backend is a separate step: `docker compose up -d --build`.
#
#   ./deploy-web.sh
#
# Why a script: on the VM the frontend is NOT the container from
# docker-compose.yml — that is the Vite dev server, which must never run on a
# public machine (see docker-compose.prod.yml). Instead the bundle is built in a
# throwaway image and copied onto the host for nginx to serve. That is a
# five-command dance with a temp container to clean up, which is easy to get
# wrong by hand. See docs/deployment.md step 8.

set -euo pipefail

DOCROOT="${DOCROOT:-/var/www/pantry}"
IMAGE="pantry-web-build"
TMP_CONTAINER="pantry-web-tmp-$$"

cd "$(dirname "$0")/web-app"

# A failed `docker cp` must not leave the temp container behind, or the next run
# fails on the name.
cleanup() { docker rm -f "$TMP_CONTAINER" >/dev/null 2>&1 || true; }
trap cleanup EXIT

echo "==> Building the bundle (target: build)"
docker build --target build -t "$IMAGE" .

echo "==> Copying dist/ into $DOCROOT"
sudo mkdir -p "$DOCROOT"
docker create --name "$TMP_CONTAINER" "$IMAGE" >/dev/null
# Note the trailing /. — copies the CONTENTS of dist, not the directory itself.
sudo docker cp "$TMP_CONTAINER:/app/dist/." "$DOCROOT/"
sudo chown -R www-data:www-data "$DOCROOT"

# nginx serves these from disk and picks up new files immediately, so this is
# belt-and-braces (it drops any cached file handles) rather than required.
echo "==> Reloading nginx"
sudo nginx -t && sudo systemctl reload nginx

echo "==> Done. Hard-refresh the phone if it still shows the old build:"
echo "    index.html is sent no-cache, but an installed Add-to-Home-Screen app"
echo "    may need closing and reopening."
