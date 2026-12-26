$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

function Invoke-Checked {
  param(
    [Parameter(Mandatory = $true)][string]$Command,
    [Parameter(Mandatory = $true)][string[]]$Arguments
  )
  & $Command @Arguments
  $exitCode = $LASTEXITCODE
  if ($exitCode -ne 0) {
    throw "$Command failed with exit code $exitCode."
  }
}

foreach ($command in @("node", "npm", "docker", "flutter")) {
  if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
    throw "Missing prerequisite: $command. Install it once, then rerun the script."
  }
}

$nodeMajor = [int](Invoke-Checked "node" @("-p", "Number(process.versions.node.split('.')[0])"))
if ($nodeMajor -lt 22) {
  throw "Node.js 22 or newer is required (found $(node --version))."
}
Invoke-Checked "docker" @("compose", "version")

$RootEnv = Join-Path $Root ".env"
if (-not (Test-Path $RootEnv)) {
  Copy-Item (Join-Path $Root ".env.example") $RootEnv
}

$envText = Get-Content $RootEnv -Raw
if ($envText -match "(?m)^JWT_ACCESS_SECRET=replace-with-a-random-secret-at-least-32-characters\s*$") {
  $secret = Invoke-Checked "node" @("-p", "require('node:crypto').randomBytes(48).toString('base64url')")
  $envText = [regex]::Replace($envText, "(?m)^JWT_ACCESS_SECRET=.*$", "JWT_ACCESS_SECRET=$secret")
  [System.IO.File]::WriteAllText($RootEnv, $envText, [System.Text.UTF8Encoding]::new($false))
}

# Nest and Prisma run from apps/api, so mirror the generated local-only config there.
$ApiEnv = Join-Path $Root "apps/api/.env"
Copy-Item $RootEnv $ApiEnv -Force

# Wait for PostgreSQL and Redis health checks before Prisma or API work starts.
Invoke-Checked "docker" @("compose", "up", "-d", "--wait", "--wait-timeout", "120", "postgres", "redis", "minio", "minio-init")

Push-Location (Join-Path $Root "apps/api")
try {
  Invoke-Checked "npm" @("install")
  Invoke-Checked "npx" @("prisma", "generate")
  Invoke-Checked "npx" @("prisma", "migrate", "deploy")
  Invoke-Checked "npm" @("run", "build")
  Invoke-Checked "npm" @("test", "--", "--runInBand")
} finally {
  Pop-Location
}

Push-Location (Join-Path $Root "apps/mobile")
try {
  # The repository keeps shared Dart source only; generate missing native/web runners.
  Invoke-Checked "flutter" @("create", "--platforms=android,ios,web,windows,macos,linux", ".")
  Invoke-Checked "flutter" @("pub", "get")
  Invoke-Checked "flutter" @("analyze")
  Invoke-Checked "flutter" @("test")
} finally {
  Pop-Location
}

Write-Host ""
Write-Host "Chat local setup is complete."
Write-Host "Local services: PostgreSQL :5432 | Redis :6379 | MinIO :9000"
Write-Host "Start the API: cd apps/api; npm run start:dev"
Write-Host "Run the app: cd apps/mobile; flutter run -d chrome"
Write-Host "No third-party account or API key was used."
