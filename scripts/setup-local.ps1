$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

foreach ($command in @("node", "npm", "docker", "flutter")) {
  if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
    throw "Missing prerequisite: $command. Install it once, then rerun this script."
  }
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

docker compose up -d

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
