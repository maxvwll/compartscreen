[CmdletBinding()]
param(
    [string]$BuildDir = (Join-Path $PSScriptRoot '../desktop-app/src-tauri/target/release'),
    [string]$OutputDir = (Join-Path $PSScriptRoot '../release-assets')
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$version = (Get-Content (Join-Path $root 'desktop-app/src-tauri/tauri.conf.json') -Raw | ConvertFrom-Json).version
$prefix = "CompartScreen-$version-Windows-x64"
$setups = @(Get-ChildItem (Join-Path $BuildDir 'bundle/nsis') -Filter "*_${version}_x64-setup.exe")
if ($setups.Count -ne 1) { throw "Esperado um instalador NSIS x64 da versao $version." }
$stage = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString()))
try {
    $out = New-Item -ItemType Directory -Path $OutputDir -Force
    Copy-Item (Join-Path $BuildDir 'compartscreen.exe') (Join-Path $stage.FullName 'CompartScreen.exe')
    Get-ChildItem $BuildDir -File -Filter '*.dll' | Copy-Item -Destination $stage.FullName
    foreach ($name in 'LICENSE', 'THIRD-PARTY-NOTICES.txt') {
        Copy-Item (Join-Path $root $name) $stage.FullName
    }
    $portable = Join-Path $out.FullName "$prefix-Portable.zip"
    $setup = Join-Path $out.FullName "$prefix-Setup.exe"
    Compress-Archive -Path (Join-Path $stage.FullName '*') -DestinationPath $portable -Force
    Copy-Item $setups[0].FullName $setup -Force
    $sums = foreach ($file in $portable, $setup) {
        (Get-FileHash $file -Algorithm SHA256).Hash.ToLowerInvariant() + '  ' + [IO.Path]::GetFileName($file)
    }
    $sums | Set-Content (Join-Path $out.FullName "SHA256SUMS-$version.txt") -Encoding ascii
} finally {
    Remove-Item -LiteralPath $stage.FullName -Recurse -Force
}
