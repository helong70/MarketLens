param(
  [int]$Port = 5173,
  [switch]$RefreshData
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$DataFile = Join-Path $Root "public\data\stocks.json"
$LogFile = Join-Path $Root "server.log"
$ErrFile = Join-Path $Root "server.err.log"
$Url = "http://localhost:$Port"

function Test-PortListening {
  param([int]$Port)
  $connection = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  return $null -ne $connection
}

Set-Location $Root

Write-Host "Project: $Root"

if ($RefreshData -or -not (Test-Path $DataFile)) {
  Write-Host "Fetching stock data..."
  npm run fetch
} else {
  Write-Host "Using existing data: $DataFile"
}

if (Test-PortListening -Port $Port) {
  Write-Host "Server is already running on port $Port."
} else {
  Write-Host "Starting server on port $Port..."
  if (Test-Path $LogFile) { Remove-Item $LogFile -Force }
  if (Test-Path $ErrFile) { Remove-Item $ErrFile -Force }

  Start-Process `
    -FilePath "node" `
    -ArgumentList @("scripts/serve.mjs", "$Port") `
    -WorkingDirectory $Root `
    -RedirectStandardOutput $LogFile `
    -RedirectStandardError $ErrFile `
    -WindowStyle Hidden

  $deadline = (Get-Date).AddSeconds(15)
  while (-not (Test-PortListening -Port $Port)) {
    if ((Get-Date) -gt $deadline) {
      Write-Host "Server failed to start. Error log:"
      if (Test-Path $ErrFile) { Get-Content $ErrFile }
      exit 1
    }
    Start-Sleep -Milliseconds 300
  }
}

Write-Host "Opening $Url"
Start-Process $Url
Write-Host "Done."
