FROM node:22-alpine AS builder
RUN corepack enable

ARG VITE_API_BASE_URL=http://127.0.0.1:3001
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}

WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/tsconfig.json packages/core/tsconfig.build.json packages/core/
COPY packages/ui/package.json packages/ui/tsconfig.json packages/ui/tsconfig.build.json packages/ui/
COPY apps/web/package.json apps/web/tsconfig.json apps/web/

RUN pnpm install --frozen-lockfile --filter @pacelens/web...

COPY packages/core/src packages/core/src
COPY packages/ui/src packages/ui/src
COPY fixtures fixtures
COPY apps/web/index.html apps/web/vite.config.ts apps/web/
COPY apps/web/public apps/web/public
COPY apps/web/src apps/web/src

RUN pnpm --filter @pacelens/core build && pnpm --filter @pacelens/ui build && pnpm --filter @pacelens/web build

FROM nginx:1.27-alpine AS runner
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 4173
