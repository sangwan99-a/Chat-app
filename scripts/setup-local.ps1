$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

foreach ($command in @("node", "npm", "docker", "flutter")) {
  if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
    throw "Missing prerequisite: $command. Install it once, then rerun this script."
  }
}

$nodeMajor = [int](node -p "Number(process.versions.node.split('.')[0])")
if ($nodeMajor -lt 22) {
  throw "Node.js 22 or newer is required (found $(node --version))."
}
docker compose version | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw "Docker Compose v2 is required. Enable the Compose plugin, then rerun."
}

$RootEnv = Join-Path $Root ".env"
if (-not (Test-Path $RootEnv)) {
  Copy-Item (Join-Path $Root ".env.example") $RootEnv
}

$envText = Get-Content $RootEnv -Raw
if ($envText -match "(?m)^JWT_ACCESS_SECRET=replace-with-a-random-secret-at-least-32-characters\s*$") {
  $secret = node -p "require('node:crypto').randomBytes(48).toString('base64url')"
  $envText = [regex]::Replace($envText, "(?m)^JWT_ACCESS_SECRET=.*$", "JWT_ACCESS_SECRET=$secret")
  [System.IO.File]::WriteAllText($RootEnv, $envText, [System.Text.UTF8Encoding]::new($false))
}

# Nest and Prisma run from apps/api, so mirror the generated local-only config there.
$ApiEnv = Join-Path $Root "apps/api/.env"
Copy-Item $RootEnv $ApiEnv -Force

# Wait for PostgreSQL and Redis health checks before Prisma or API work starts.
docker compose up -d --wait --wait-timeout 120 postgres redis minio minio-init
if ($LASTEXITCODE -ne 0) { throw "Local containers did not become healthy." }

Push-Location (Join-Path $Root "apps/api")
try {
  npm install
  npx prisma generate
  npx prisma migrate deploy
  npm run build
  npm test -- --runInBand
} finally {
  Pop-Location
}

Push-Location (Join-Path $Root "apps/mobile")
try {
  # The repository keeps shared Dart source only; generate missing native/web runners.
  flutter create --platforms=android,ios,web,windows,macos,linux .
  if ($LASTEXITCODE -ne 0) { throw "Flutter platform generation failed." }
  flutter pub get
  flutter analyze
  flutter test
} finally {
  Pop-Location
}

Write-Host ""
Write-Host "Chat local setup is complete."
Write-Host "Local services: PostgreSQL :5432 | Redis :6379 | MinIO :9000"
Write-Host "Start the API: cd apps/api; npm run start:dev"
Write-Host "Run the app: cd apps/mobile; flutter run -d chrome"
Write-Host "No third-party account or API key was used."
