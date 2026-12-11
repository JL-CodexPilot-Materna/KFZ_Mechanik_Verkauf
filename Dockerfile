FROM docker.io/supabase/postgres:17.6.1.136 AS db
COPY --chmod=644 docker/db-roles.sql /docker-entrypoint-initdb.d/init-scripts/99-kfz-roles.sql

FROM docker.io/library/node:24-alpine AS build
WORKDIR /app
RUN npm install --global pnpm@11.25.0
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY src ./src
RUN pnpm build

FROM docker.io/library/postgres:17-alpine AS migrate
RUN apk add --no-cache curl jq openssl
COPY supabase/migrations /migrations
COPY --chmod=755 docker/migrate.sh /usr/local/bin/kfz-migrate
ENTRYPOINT ["/usr/local/bin/kfz-migrate"]

FROM docker.io/library/nginx:1.28-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=755 docker/40-runtime-config.sh /docker-entrypoint.d/
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
