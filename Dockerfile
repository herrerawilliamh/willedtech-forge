# syntax=docker/dockerfile:1
# Forge by WillEdTech — imagen multi-etapa, se ejecuta sin root.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/migrations ./migrations
COPY --from=build --chown=node:node /app/package.json ./package.json
RUN mkdir -p /app/data/blobs && chown -R node:node /app/data
USER node
EXPOSE 8080 8081
CMD ["node", "dist/server/server/main.js"]
