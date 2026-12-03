# Crea una copia .zip de la tienda en _backups\ y deja solo las 5 mas recientes.
# Uso: powershell -ExecutionPolicy Bypass -File backup.ps1 [-Label texto]
# Para volver a una version: descomprime el .zip y reemplaza los archivos de la carpeta.
param([int]$Keep = 5, [string]$Label = '')

Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = $PSScriptRoot
$dir = Join-Path $root '_backups'
New-Item -ItemType Directory -Force $dir | Out-Null

$stamp = Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'
$suffix = ''
if ($Label) { $suffix = '_' + ($Label -replace '[^A-Za-z0-9_-]', '-') }
$zip = Join-Path $dir ("imothis_" + $stamp + $suffix + '.zip')

$tmp = Join-Path ([IO.Path]::GetTempPath()) ('imothis_bk_' + [guid]::NewGuid())
New-Item -ItemType Directory $tmp | Out-Null
Get-ChildItem $root -Force |
  Where-Object { $_.Name -notin @('_backups', '.git', '.claude') } |
  Copy-Item -Destination $tmp -Recurse -Force
[IO.Compression.ZipFile]::CreateFromDirectory($tmp, $zip)
Remove-Item $tmp -Recurse -Force

Get-ChildItem $dir -Filter 'imothis_*.zip' |
  Sort-Object Name -Descending |
  Select-Object -Skip $Keep |
  Remove-Item -Force

Write-Host ("Respaldo creado: " + $zip)
Get-ChildItem $dir -Filter 'imothis_*.zip' | Sort-Object Name -Descending | ForEach-Object { "  " + $_.Name }
