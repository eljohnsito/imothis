# Mini servidor local para la tienda (no necesita Node ni Python).
# Uso: powershell -ExecutionPolicy Bypass -File serve.ps1   (o doble clic en iniciar.bat)
param([int]$Port = 5173)

$root = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\') + '\'
$mime = @{
  '.html' = 'text/html; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
  '.js' = 'text/javascript; charset=utf-8'; '.json' = 'application/json; charset=utf-8'
  '.jpg' = 'image/jpeg'; '.jpeg' = 'image/jpeg'; '.png' = 'image/png'; '.webp' = 'image/webp'
  '.avif' = 'image/avif'; '.gif' = 'image/gif'; '.svg' = 'image/svg+xml'; '.ico' = 'image/x-icon'
  '.woff2' = 'font/woff2'; '.mp4' = 'video/mp4'
}

# Primero intenta abrirse a la red WiFi (para verla en el celular). Necesita el permiso
# de una sola vez: netsh http add urlacl url=http://+:PUERTO/ ...  (ver README).
# Si no hay permiso, sigue funcionando solo en esta laptop.
$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add("http://+:$Port/")
$lan = $true
try {
  $listener.Start()
} catch {
  $lan = $false
  $listener = [System.Net.HttpListener]::new()
  $listener.Prefixes.Add("http://localhost:$Port/")
  $listener.Start()
}

Write-Host "Tienda corriendo en http://localhost:$Port  (cierra esta ventana para detener)"
if ($lan) {
  $ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
    Select-Object -ExpandProperty IPAddress
  foreach ($ip in $ips) { Write-Host "En el celular (mismo WiFi): http://${ip}:$Port" }
} else {
  Write-Host "Solo visible en esta laptop. Para verla en el celular, revisa el README."
}

try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $res = $ctx.Response
    try {
      $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath.TrimStart('/'))
      if ([string]::IsNullOrEmpty($rel)) { $rel = 'index.html' }
      $full = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $rel))
      if ([IO.Directory]::Exists($full)) {
        if (-not $ctx.Request.Url.AbsolutePath.EndsWith('/')) {
          $res.Redirect($ctx.Request.Url.AbsolutePath + '/')
          $res.OutputStream.Close()
          continue
        }
        $full = [IO.Path]::Combine($full, 'index.html')
      }
      if (-not $full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or -not [IO.File]::Exists($full)) {
        $res.StatusCode = 404
        $bytes = [Text.Encoding]::UTF8.GetBytes('404')
      } else {
        $ext = [IO.Path]::GetExtension($full).ToLower()
        if ($mime.ContainsKey($ext)) { $res.ContentType = $mime[$ext] } else { $res.ContentType = 'application/octet-stream' }
        $res.Headers['Cache-Control'] = 'no-cache'
        $bytes = [IO.File]::ReadAllBytes($full)
      }
      $res.ContentLength64 = $bytes.Length
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
    } catch {
      try { $res.StatusCode = 500 } catch {}
    } finally {
      try { $res.OutputStream.Close() } catch {}
    }
  }
} finally {
  $listener.Stop()
}
