#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

for command in node npm docker flutter; do
  command -v "$command" >/dev/null 2>&1 || {
    echo "Missing prerequisite: $command. Install it once, then rerun this script." >&2
    exit 1
  }
done

if [[ ! -f .env ]]; then
  cp .env.example .env
fi

if grep -q '^JWT_ACCESS_SECRET=replace-with-a-random-secret-at-least-32-characters$' .env; then
  SECRET="$(node -p "require('node:crypto').randomBytes(48).toString('base64url')")"
  sed -i.bak "s|^JWT_ACCESS_SECRET=.*|JWT_ACCESS_SECRET=$SECRET|" .env
  rm -f .env.bak
fi

# Nest and Prisma run from apps/api, so mirror local-only config there.
cp .env apps/api/.env

docker compose up -d

(
  cd apps/api
  npm install
  npx prisma generate
  npx prisma migrate deploy
  npm run build
  npm test -- --runInBand
)

(
  cd apps/mobile
  flutter pub get
  flutter analyze
  flutter test
)

echo
echo "Chat local setup is complete."
echo "Local services: PostgreSQL :5432 | Redis :6379 | MinIO :9000"
echo "Start the API: cd apps/api && npm run start:dev"
echo "Run the app: cd apps/mobile && flutter run -d chrome"
echo "No third-party account or API key was used."
