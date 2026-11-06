FROM node:22.23.4-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/sync/package.json apps/sync/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/server/package.json packages/server/package.json
ENV MONGOMS_DISABLE_POSTINSTALL=1
RUN npm ci --cache /app/.cache/npm
COPY . .
RUN npm run build

FROM node:22.23.4-alpine AS service
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app/package*.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/apps/api ./apps/api
COPY --from=build --chown=node:node /app/apps/sync ./apps/sync
COPY --from=build --chown=node:node /app/packages ./packages
USER node
EXPOSE 4000 4001
CMD ["node", "apps/api/dist/index.js"]

FROM nginx:1.28.0-alpine AS web
COPY infra/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
