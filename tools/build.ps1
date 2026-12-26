param([ValidateSet("Debug","Release")] [string]$Mode="Debug", [switch]$SkipWeb, [switch]$Restore, [string]$Destination="app")
$ErrorActionPreference="Stop"
$root=Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    $env:DOTNET_CLI_HOME=Join-Path $root 'work/dotnethome'
    $env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
    $env:DOTNET_NOLOGO='1'
    $dotnet=Join-Path $root 'work/dotnet/dotnet.exe'
    if (!(Test-Path -LiteralPath $dotnet)) { $dotnet='dotnet' }
    if (!$SkipWeb) {
        Push-Location web
        try {
            if ($Restore -or !(Test-Path node_modules)) {
                npm ci --prefer-offline --no-fund --no-audit
                if ($LASTEXITCODE -ne 0){throw 'npm ci failed'}
            }
            npm run build
            if ($LASTEXITCODE -ne 0) {throw 'UI build failed'}
        } finally {Pop-Location}
    }
    if ($Mode -eq "Debug") {
        & $dotnet build desktop -c Debug -p:RestoreLockedMode=true
    } else {
        & $dotnet publish desktop -c Release -r win-x64 --self-contained true -o $Destination -p:DebugType=None -p:DebugSymbols=false
    }
    if ($LASTEXITCODE -ne 0) {throw 'Desktop build failed'}
} finally {Pop-Location}
