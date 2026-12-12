FROM node:22-alpine AS builder
RUN corepack enable

WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/tsconfig.json packages/core/tsconfig.build.json packages/core/
COPY apps/functions/package.json apps/functions/tsconfig.json apps/functions/tsconfig.build.json apps/functions/

RUN pnpm install --frozen-lockfile --filter @pacelens/functions...

COPY packages/core/src packages/core/src
COPY apps/functions/src apps/functions/src

RUN pnpm --filter @pacelens/core build && pnpm --filter @pacelens/functions build
RUN pnpm --filter @pacelens/functions --prod deploy /app/deploy

FROM mcr.microsoft.com/azure-functions/node:4-node22
ENV AzureWebJobsScriptRoot=/home/site/wwwroot \
    AzureFunctionsJobHost__Logging__Console__IsEnabled=true

WORKDIR /home/site/wwwroot
COPY --from=builder /app/deploy ./
COPY apps/functions/host.json ./host.json
