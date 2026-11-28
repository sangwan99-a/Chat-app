# Local development

## Prerequisites

- Git
- Docker Desktop / Docker Engine with Compose
- Node.js 22 LTS and npm
- Flutter stable SDK (with Android, iOS and Web toolchains as appropriate)

## Infrastructure

1. Copy `.env.example` to `.env`.
2. Start local dependencies:

   ```bash
   docker compose up -d
   ```

3. PostgreSQL is available on `localhost:5432`, Redis on `localhost:6379`, and MinIO on `localhost:9000` (console: `localhost:9001`).

The credentials in the Compose file are local-development-only. Replace them for any shared or deployed environment.

## API

The API workspace is under `apps/api`.

```bash
cd apps/api
npm install
npm run start:dev
```

Health check: `GET http://localhost:3000/health`.

Before running the API, generate the Prisma client and apply migrations after the schema is finalized:

```bash
npx prisma generate
npx prisma migrate dev
```

## Flutter client

The Flutter source is under `apps/mobile`. From that directory run:

```bash
flutter pub get
flutter run -d chrome
```

For native targets, configure the platform toolchain and run on an emulator or device.

## Important

Never commit `.env`, credentials, private keys, production data or unencrypted user content. This scaffold is an initial development foundation, not a production deployment.
