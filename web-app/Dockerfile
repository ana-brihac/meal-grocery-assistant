# Two targets:
#   dev  — the Vite dev server with HMR. What docker-compose runs locally.
#   prod — a static build served by nginx, for the VM deployment
#          (docs/deployment.md).
#
# Build the production image explicitly:
#   docker build --target prod -t pantry-web ./web-app

# --------------------------------------------------------------------------
FROM node:22-alpine AS deps
WORKDIR /app
# Copy manifests only, so `npm ci` is cached until dependencies actually change.
COPY package.json package-lock.json* ./
# `npm ci` needs a lockfile; fall back to `install` on first build before one
# has been committed.
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

# --------------------------------------------------------------------------
FROM node:22-alpine AS dev
WORKDIR /app
ENV NODE_ENV=development
COPY --from=deps /app/node_modules ./node_modules
# Source arrives via the compose bind mount; this copy just makes the image
# runnable on its own.
COPY . .
EXPOSE 5173
# --host binds 0.0.0.0 so the published port is reachable from the LAN
# (iPhone/iPad Safari), not only from inside the container.
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

# --------------------------------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# --------------------------------------------------------------------------
FROM nginx:1.27-alpine AS prod
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
