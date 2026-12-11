# Runs a repo command against the Cloud SQL database and Cloud Storage bucket, through the
# Cloud SQL Auth Proxy on 127.0.0.1:5433. Secrets come from Secret Manager and are never printed.
#
#   cloud-sql-proxy --address 127.0.0.1 --port 5433 gdp-event-uyb54g:asia-south1:aerion-db   (own terminal)
#   powershell -File scripts\cloud-db.ps1 migrate
#   powershell -File scripts\cloud-db.ps1 reset-demo
#   powershell -File scripts\cloud-db.ps1 restore <backup name|latest>   (from this machine's .backups;
#       set $env:BACKUP_KEY to the APP_ENCRYPTION_KEY of the machine that made the backup)
param([Parameter(Mandatory)][ValidateSet("migrate", "reset-demo", "restore")] [string]$Command, [string]$Name = "latest")
$ErrorActionPreference = "Continue"
$P = "gdp-event-uyb54g"
$secret = { param($n) (gcloud secrets versions access latest --secret=$n --project=$P 2>$null) -join "" }

$pw = & $secret "aerion-db-password"
if (-not $pw) { throw "Can't read the database password from Secret Manager. Run gcloud auth login first." }
$cloudUrl = "postgres://ebo:$pw@127.0.0.1:5433/ebo?sslmode=disable"
$env:S3_ENDPOINT = "https://storage.googleapis.com"
$env:S3_ACCESS_KEY = (gcloud run services describe aerion --region=asia-south1 --project=$P --format=json 2>$null | ConvertFrom-Json).spec.template.spec.containers[0].env | Where-Object { $_.name -eq "S3_ACCESS_KEY" } | ForEach-Object { $_.value }
$env:S3_SECRET_KEY = & $secret "aerion-s3-secret"
$env:S3_BUCKET_DOCUMENTS = "$P-aerion-docs"

switch ($Command) {
  "migrate" {
    $env:DATABASE_URL = $cloudUrl
    npx --yes pnpm@10.34.9 --filter @ebo/db migrate
  }
  "reset-demo" {
    $env:DATABASE_URL = $cloudUrl
    $env:DEMO_PASSWORD = & $secret "aerion-demo-password"
    $env:APP_ENCRYPTION_KEY = & $secret "aerion-encryption-key"
    $env:BETTER_AUTH_SECRET = & $secret "aerion-auth-secret"
    npx --yes pnpm@10.34.9 --filter @ebo/worker cli reset-demo
  }
  "restore" {
    # The backup is opened with the key it was sealed with; the target is a new, empty database.
    if ($env:BACKUP_KEY) { $env:APP_ENCRYPTION_KEY = $env:BACKUP_KEY }
    Remove-Item Env:S3_ENDPOINT, Env:S3_ACCESS_KEY, Env:S3_SECRET_KEY -ErrorAction SilentlyContinue  # backups are read from .backups
    $env:DATABASE_URL = "postgres://ebo:ebo@localhost:54329/ebo"
    npx --yes pnpm@10.34.9 --filter @ebo/worker cli restore $Name $cloudUrl
  }
}
