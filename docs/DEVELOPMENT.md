# Local development

## Prerequisites

- Git
- Docker Desktop / Docker Engine with Compose
- Node.js 22 LTS and npm
- Flutter stable SDK (with Android, iOS and Web toolchains as appropriate)

## One-command local setup

The setup scripts generate the internal JWT signing secret locally, create ignored `.env` files, start PostgreSQL, Redis and MinIO (without starting the optional API container), install dependencies, apply migrations, build and test the API, and run Flutter analysis/tests. They do not create external accounts or require API keys.

Windows PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup-local.ps1
```

Linux/macOS:

```bash
bash scripts/setup-local.sh
```

Prerequisites: Git, Node.js 22+, npm, Docker with Compose, and Flutter stable. These tools are installed locally once; no cloud account is needed.

The scripts wait for PostgreSQL and Redis health checks before running migrations or tests. They also generate any missing Flutter platform runners locally. The scripts start PostgreSQL on `localhost:5432`, Redis on `localhost:6379`, and MinIO on `localhost:9000` (console: `localhost:9001`). The API connects to Redis at `REDIS_URL` and will not start if Redis is unavailable, because request throttling is shared through Redis. Compose credentials are for local development only and must be changed before any shared deployment.

## API

The API workspace is under `apps/api`.

```bash
cd apps/api
npm install
npm run start:dev
```

Liveness check: `GET http://localhost:3000/api/v1/health`. Readiness check: `GET http://localhost:3000/api/v1/health/ready`; it returns HTTP 503 unless both PostgreSQL and Redis are reachable. For a fully containerized API instead of the local Node process, use the [Docker deployment guide](DOCKER-DEPLOYMENT.md) and `docker compose up --build -d`.

Before running the API, generate the Prisma client and apply migrations after the schema is finalized:

```bash
npx prisma generate
npx prisma migrate dev
```

## Validation and CI status

Automatic GitHub Actions triggers are intentionally paused during the current MVP implementation phase. The workflow is retained for deliberate manual use, but do not assume that a push or pull request has run tests. No build or test result should be considered verified until the commands below (or the restored workflow) have actually completed successfully.

When validation is authorized, run API unit/integration tests and Flutter analysis/tests from a clean checkout, then perform platform compile checks for the targets being released. A green build does not replace testing on physical devices, signing/release configuration, secure-storage verification, deployment checks or an independent security review.

The Flutter test suite includes session-recovery coverage: a temporary network or server failure during token refresh must preserve locally stored credentials, while a definitive invalid/revoked refresh token clears the local session. This describes authored coverage, not a claim that tests have passed.

## Flutter client

The Flutter source is under `apps/mobile`. From that directory run:

```bash
flutter pub get
flutter run -d chrome
```

The repository stores the shared Dart source but does not check in generated platform runners. Generate all six runners before building or running a target:

```bash
flutter create --platforms=android,ios,web,windows,macos,linux .
```

The local setup scripts perform this generation automatically. Android/iOS require their respective SDK/toolchains; Windows, macOS and Linux desktop builds require the matching host operating system and toolchain. Generating a runner does not certify signing, secure-storage behavior, release packaging or E2EE.

## Important

Never commit `.env`, credentials, private keys, production data or unencrypted user content. This scaffold is an initial development foundation, not a production deployment.
