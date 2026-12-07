# Relvista on a plain server: a Node build of the same app that runs on Cloudflare Workers.
# Used by docker-compose.yml; see docs in README ("Self-hosting with Docker").
ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# `build` keeps the full node_modules: the migrate and scheduler services run from this stage.
FROM deps AS build
COPY . .
# Public values are inlined into the browser bundle, so they are build arguments, not runtime settings.
ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_SUPPORT_EMAIL
ARG NEXT_PUBLIC_GA_MEASUREMENT_ID
ARG CRM_BUILD_SHA
ENV RELVISTA_STANDALONE=1 NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY} \
    NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL} \
    NEXT_PUBLIC_SUPPORT_EMAIL=${NEXT_PUBLIC_SUPPORT_EMAIL} \
    NEXT_PUBLIC_GA_MEASUREMENT_ID=${NEXT_PUBLIC_GA_MEASUREMENT_ID} \
    CRM_BUILD_SHA=${CRM_BUILD_SHA}
RUN npx next build

FROM node:${NODE_VERSION}-bookworm-slim AS app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 \
    RELVISTA_SELF_HOSTED=true RELVISTA_ATTACHMENTS_DIR=/data/attachments
RUN mkdir -p /data/attachments && chown -R node:node /data
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
