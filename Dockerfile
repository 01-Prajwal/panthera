# --- build: compile server and web UI ---
FROM node:22-alpine AS build
WORKDIR /app
COPY server/package*.json server/
RUN npm ci --prefix server
COPY web/package*.json web/
RUN npm ci --prefix web
COPY server server
COPY web web
RUN npm run build --prefix web && npm run build --prefix server

# --- runtime: production deps, compiled JS and static UI only ---
FROM node:22-alpine
ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/data/assets.db \
    RULES_PATH=/app/rules.json \
    STATIC_DIR=/app/public
WORKDIR /app
COPY server/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/server/dist dist
COPY --from=build /app/web/dist public
COPY server/rules.json docker-entrypoint.sh ./
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:3000/api/health || exit 1
ENTRYPOINT ["./docker-entrypoint.sh"]
