FROM node:22-bookworm-slim AS build
WORKDIR /workspace/apps/api

COPY apps/api/package.json ./
RUN npm install --no-audit --no-fund

COPY apps/api/ ./
RUN npx prisma generate && npm run build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY --from=build /workspace/apps/api/package.json ./package.json
COPY --from=build /workspace/apps/api/node_modules ./node_modules
COPY --from=build /workspace/apps/api/dist ./dist
COPY --from=build /workspace/apps/api/prisma ./prisma

EXPOSE 3000
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && node dist/main"]
