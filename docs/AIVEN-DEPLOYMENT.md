# Aiven PostgreSQL deployment

The API can use the Aiven PostgreSQL instance configured by the deployment template at `.env.aiven.example`.

## Connection settings

- Database: `defaultdb`
- Host: `pg-aa308e7-sahilsangwan20011-0ea3.h.aivencloud.com`
- Port: `20240`
- Username: `avnadmin`
- TLS: required (`sslmode=require`)

## Configure once per deployment environment

1. Rotate the database password if it has ever been shared in chat, logs, screenshots, or source control.
2. Copy the connection string from `.env.aiven.example` into the API service's environment settings as `DATABASE_URL`.
3. Replace only the password placeholder with the rotated password. Percent-encode URL-reserved characters in the password before inserting it into the URL.
4. Keep the value in the deployment platform's encrypted environment/secret store. Do not commit a real password or a populated `.env` file.
5. Deploy the API and verify its readiness endpoint.

The committed template contains the non-secret connection coordinates only. The password is intentionally not stored in Git. The local Docker Compose PostgreSQL configuration remains separate and unchanged; use `DATABASE_URL` for the hosted API deployment, not `COMPOSE_DATABASE_URL`.

Aiven may also provide a CA certificate for stricter certificate verification. If the deployment runtime is configured with that CA, use the provider's recommended certificate-verification settings rather than disabling TLS verification.
