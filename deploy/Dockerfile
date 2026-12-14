# One image: the game server plus the built client, on port 2567.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/rules/package.json ./packages/rules/
COPY packages/client/package.json ./packages/client/
COPY packages/server/package.json ./packages/server/
COPY packages/launcher-mock/package.json ./packages/launcher-mock/
RUN npm ci

FROM deps AS build
COPY packages ./packages
ARG VITE_BASE=/play/mtg-mockup/
ENV VITE_BASE=${VITE_BASE}
RUN cd packages/client && npx vite build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=2567 \
    CLIENT_DIR=/app/client \
    DATA_DIR=/data
COPY package.json package-lock.json* ./
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/packages/client/dist ./client
COPY packages ./packages
RUN mkdir -p /data && addgroup -S game && adduser -S game -G game && chown -R game:game /data /app
USER game
EXPOSE 2567
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:2567/health > /dev/null || exit 1
CMD ["npx", "tsx", "packages/server/src/index.ts"]
