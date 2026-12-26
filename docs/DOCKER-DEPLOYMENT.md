# Local Docker deployment

## Start the complete backend

From the repository root, optionally copy the example environment file and replace the example JWT secret before starting:

```bash
cp .env.example .env
# Set JWT_ACCESS_SECRET to a long random value.
docker compose up --build -d
```

Compose starts PostgreSQL, Redis, private MinIO storage, initializes the attachment bucket, builds the NestJS API, applies Prisma migrations, and waits for dependencies before starting the API. The local Compose default is `NODE_ENV=development` so localhost HTTP origins work on a developer machine; set `NODE_ENV=production` only with HTTPS CORS origins and unique non-example secrets. Compose credentials are configurable in the root `.env`: set `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB`; set `MINIO_ROOT_USER` and `MINIO_ROOT_PASSWORD`; and keep `S3_ACCESS_KEY`/`S3_SECRET_KEY` equal to the MinIO credentials used by the API. The Compose API uses `COMPOSE_DATABASE_URL`; keep its username, URL-encoded password, host (`postgres`), database and schema aligned with `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB`. `DATABASE_URL` is for running the API directly on the host. This explicit URL avoids breaking connection strings when production database passwords contain URL-reserved characters. For production, use a unique database password of at least 32 characters and percent-encode it in both database URLs.

- API: `http://localhost:3000/api/v1`
- Liveness: `http://localhost:3000/api/v1/health`
- Readiness: `http://localhost:3000/api/v1/health/ready`
- MinIO console: `http://localhost:9001`

The API container uses `http://minio:9000` for internal storage operations. Signed upload/download URLs use `S3_PUBLIC_ENDPOINT`, which must be reachable by the client. Set it in the root `.env` before Compose starts:
- Android emulator: set `S3_PUBLIC_ENDPOINT=http://10.0.2.2:9000` in the root `.env` file before starting Compose.
- Physical phone: set `API_BIND_ADDRESS=0.0.0.0` and `S3_BIND_ADDRESS=0.0.0.0` in the root `.env`, then set `S3_PUBLIC_ENDPOINT` to the development computer's LAN IP, e.g. `http://192.168.x.x:9000`. Keep the host firewall restricted to your trusted LAN. Database, Redis, and the MinIO console remain bound to loopback.
- Web/desktop on the same computer: `http://localhost:9000`.

For local development only, the compose file binds the API, database, Redis, MinIO and console to loopback by default and supplies example database, MinIO and JWT secrets. Only expose API and MinIO to a trusted LAN when testing from a physical phone; never expose database, Redis or the MinIO console. Before a shared deployment, replace every example secret, use HTTPS, restrict CORS origins, configure private persistent storage and backups, and use operator-managed credentials. Never expose the MinIO console or development credentials publicly.

The API image runs as the unprivileged `node` user. The Compose API service drops Linux capabilities, enables `no-new-privileges`, uses a read-only root filesystem with a bounded temporary filesystem, and limits process count. These are defense-in-depth defaults for the API container; they do not replace network isolation, host patching, secrets management, or an independently reviewed production deployment.

Stop services with `docker compose down`. Persistent database, Redis and MinIO volumes remain. Use `docker compose down -v` only when you intentionally want to erase all local data.

## Production attachment storage requirements

When `NODE_ENV=production` and `ATTACHMENTS_ENABLED=true`, startup requires unique non-default `S3_ACCESS_KEY` and `S3_SECRET_KEY` values plus valid HTTPS `S3_ENDPOINT` and `S3_PUBLIC_ENDPOINT` URLs. The internal endpoint must also use TLS; do not use the local Compose HTTP endpoint for a production deployment. For Compose, configure `S3_INTERNAL_ENDPOINT` to the private HTTPS object-store endpoint and `S3_PUBLIC_ENDPOINT` to the HTTPS address reachable by clients. If file transfer is intentionally disabled, set `ATTACHMENTS_ENABLED=false`.
