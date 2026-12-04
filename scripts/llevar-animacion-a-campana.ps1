<#
.SYNOPSIS
  Lleva una pieza animada al QR de su campaña (lo llama el animador de Flujo AR: «Llevar al QR de la campaña…»).

.DESCRIPTION
  Toma lo que exportó el animador en <Proyecto>\05_EXPORTAR\ y deja en models\<Campaña>\<Pieza>\:
    <Pieza>.glb          animado y comprimido (texturas de 2048 px como máximo, JPEG y Draco). No se unen objetos
                         ni se centra: eso rompería la animación (el animador ya la dejó centrada y en el piso)
    <Pieza>.usdz         el de Blender, animado, para iPhone
    <Pieza>.pasos.json   los pasos del armado (nombre, texto, inicio y fin): el visor pone con ellos los botones
                         de paso a paso
  Después actualiza colecciones.json. Si la pieza ya estaba en la campaña como estática, la reemplaza
  (el original de Rhino sigue en _original\).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\llevar-animacion-a-campana.ps1 -Proyecto "001_ANIMACIÓN\01_EXH_DORIA" -Campana "NUEVO"
#>
param(
  [Parameter(Mandatory = $true)][string]$Proyecto,   # carpeta del animador (con animacion.json)
  [Parameter(Mandatory = $true)][string]$Campana,    # carpeta de la campaña en models\
  [int]$MaxTextura = 2048,
  [int]$CalidadJpeg = 85
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
$GltfTransform = '@gltf-transform/cli@4.5.1'
$Raiz = Split-Path -Parent $PSScriptRoot
$Utf8 = New-Object Text.UTF8Encoding $false

function Ejecutar($argumentos) {
  & npx --yes $GltfTransform @argumentos
  if ($LASTEXITCODE -ne 0) { throw "Falló gltf-transform: $($argumentos -join ' ')" }
}

try {
  $Campana = $Campana.Trim()
  if (-not $Campana -or $Campana -match '[\\/:*?"<>|]' -or $Campana.StartsWith('_') -or $Campana.StartsWith('.')) { throw "Nombre de campaña no válido: '$Campana'." }
  $Proyecto = (Resolve-Path $Proyecto).Path
  $receta = [IO.File]::ReadAllText((Join-Path $Proyecto 'animacion.json'), [Text.Encoding]::UTF8) | ConvertFrom-Json
  $pieza = $receta.pieza
  $glb = Join-Path $Proyecto "05_EXPORTAR\GLB\${pieza}_ANIM.glb"
  $usdz = Join-Path $Proyecto "05_EXPORTAR\USDZ\${pieza}_ANIM.usdz"
  $rutaResumen = Join-Path $Proyecto '05_EXPORTAR\resumen.json'
  foreach ($f in $glb, $usdz, $rutaResumen) {
    if (-not (Test-Path -LiteralPath $f)) { throw "Falta $f. Genera la animación primero." }
  }

  $destino = Join-Path $Raiz "models\$Campana\$pieza"
  New-Item -ItemType Directory -Force $destino | Out-Null
  $temp = Join-Path $env:TEMP ("anim-campana-" + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force $temp | Out-Null
  try {
    Write-Host "@@PROGRESO Comprimiendo la pieza animada"
    Ejecutar @('resize', $glb, "$temp\r.glb", '--width', $MaxTextura, '--height', $MaxTextura)
    $analisis = node (Join-Path $PSScriptRoot 'analizar-glb.js') $glb | ConvertFrom-Json
    if (@($analisis.transparentes).Count -gt 0) { Copy-Item "$temp\r.glb" "$temp\j.glb" }
    else { Ejecutar @('jpeg', "$temp\r.glb", "$temp\j.glb", '--formats', 'png', '--quality', $CalidadJpeg) }
    Ejecutar @('draco', "$temp\j.glb", "$temp\d.glb")
    Copy-Item "$temp\d.glb" (Join-Path $destino "$pieza.glb") -Force
    Copy-Item -LiteralPath $usdz (Join-Path $destino "$pieza.usdz") -Force
  }
  finally {
    Remove-Item $temp -Recurse -Force -ErrorAction SilentlyContinue
  }

  # Los pasos tal como los escribió el animador (UTF-8, sin pasar por ConvertFrom-Json para no dañar tildes)
  [IO.File]::WriteAllText((Join-Path $destino "$pieza.pasos.json"), [IO.File]::ReadAllText($rutaResumen, [Text.Encoding]::UTF8), $Utf8)

  Write-Host "@@PROGRESO Actualizando la lista de campañas"
  node (Join-Path $PSScriptRoot 'generar-colecciones.js') | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo actualizar colecciones.json.' }
  $colecciones = [IO.File]::ReadAllText((Join-Path $Raiz 'colecciones.json'), [Text.Encoding]::UTF8) | ConvertFrom-Json
  $pagina = ''
  foreach ($c in $colecciones.PSObject.Properties) {
    if ($c.Value.carpeta -ne $Campana) { continue }
    $m = @($c.Value.modelos) | Where-Object { $_.nombre -eq $pieza } | Select-Object -First 1
    if ($m) { $pagina = "index.html?coleccion=$($c.Name)&pieza=$($m.id)" }
  }
  $pesoGlb = '{0:N1} MB' -f ((Get-Item -LiteralPath (Join-Path $destino "$pieza.glb")).Length / 1MB)
  $pesoUsdz = '{0:N1} MB' -f ((Get-Item -LiteralPath (Join-Path $destino "$pieza.usdz")).Length / 1MB)
  Write-Host "@@PESO GLB $pesoGlb · USDZ $pesoUsdz"
  Write-Host "@@OK $pagina"
}
catch {
  Write-Host "@@ERROR $($_.Exception.Message)"
  exit 1
}
