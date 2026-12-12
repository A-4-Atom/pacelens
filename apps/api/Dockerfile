FROM node:22-alpine AS builder
RUN corepack enable

WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/tsconfig.json packages/core/tsconfig.build.json packages/core/
COPY apps/api/package.json apps/api/tsconfig.json apps/api/tsconfig.build.json apps/api/

RUN pnpm install --frozen-lockfile --filter @pacelens/api...

COPY packages/core/src packages/core/src
COPY apps/api/src apps/api/src

RUN pnpm --filter @pacelens/core build && pnpm --filter @pacelens/api build
RUN pnpm --filter @pacelens/api --prod deploy /app/deploy

FROM node:22-alpine AS runner
ENV NODE_ENV=production
WORKDIR /app
COPY --from=builder /app/deploy ./
EXPOSE 3001
USER node
CMD ["node", "dist/server.js"]
