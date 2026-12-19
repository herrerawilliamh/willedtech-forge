#Requires -Version 5.1
<#
.SYNOPSIS
  Aceptación de punta a punta de Forge local (hitos 1, 2 y 3): biblioteca, plantillas y paquetes forge-paquete-v1 en un curso de Author.

.DESCRIPTION
  Imprime una bandera por paso (PASO=PASS|FAIL) y FORGE_LOCAL_VERIFIED=YES solo si todas son PASS.
    1. CTR_CHECKS: npm ci, typecheck, lint, test y build en node:24 (los node_modules del repo son de Linux).
    2. NODE20: dist/ arranca en node:20.19 y responde /api/health.
    3. CURSO: curso desechable con el generador de Author (bin\create-openclass-uniminuto-revealjs.mjs).
    4. EXPORT: Forge en el host con FORGE_BIBLIOTECA temporal; crea el proyecto y lo exporta por la API.
    5. EXPORT_HTML: crea preguntas-acept desde la plantilla preguntas (defecto de GET /api/plantillas) y lo exporta sin PNG;
       forge.json debe decir tipo interactivo.
    6. AUTHOR_ESTRUCTURA: pega las dos líneas (diagrama y preguntas) en la semana y ejecuta npm run test:estructura.
    7. SANDBOX: servidor de desarrollo del curso (puerto 8680) y captura con Chrome headless de la diapositiva;
       PASS si la zona central tiene más de un color (el diagrama se ve dentro del iframe aislado).
    8. SANDBOX_HTML: igual sobre #/2 (preguntas). Además, la zona reservada (240x64 abajo a la derecha) solo tiene
       el fondo o los controles grises de Author: ningún píxel saturado (los botones de la plantilla son de color).
    9. IA_SIN_CLAVE: un segundo Forge (puertos 8670/8671, FORGE_IA_ALMACEN=memoria, sin clave): GET /api/ia/estado da
       configurada:false y POST /api/ia/crear da 409 ia_sin_clave. No gasta dinero, no toca la clave real y corre siempre.
   10. IA_REAL (solo con -ConIA): usa la clave ya guardada en el almacén de Windows, crea «Clasifica animales vertebrados
       e invertebrados» con la IA, lo exporta al curso (#/3) y lo captura igual que SANDBOX_HTML. Cuesta una llamada al modelo.
   11. LIMPIEZA: detiene solo los procesos que inició y borra la carpeta temporal.
  No toca %LOCALAPPDATA%\WillEdTech\ForgeLocal ni la biblioteca real de Documentos.
  Nota: el paso 1 corre en contenedor; después, dist/ y node_modules quedan compilados para Linux.
  Para el paso 4 en el host, dist/ debe existir (es JavaScript puro: sirve igual en Windows).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\acceptance\forge-local-acceptance.ps1
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\acceptance\forge-local-acceptance.ps1 -ConIA
#>
[CmdletBinding()]
param(
  [string]$Repo = '',
  [string]$Author = 'D:\Aplicaciones NO BORRAR\willedtech-author',
  [string]$Chrome = '',
  [switch]$SkipContainer,
  [switch]$ConIA
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $Repo) { $Repo = (Resolve-Path (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) '..\..')).Path }
$id = -join ((1..8) | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) })
$tmp = Join-Path ([IO.Path]::GetTempPath()) "forge-local-acc-$id"
$log = Join-Path ([IO.Path]::GetTempPath()) "forge-local-acceptance-$id.log"
$flags = [ordered]@{}
$procs = @()
$semana = $null
$ocupados = @(8660, 8661, 8670, 8671, 8680) | Where-Object { Get-NetTCPConnection -LocalPort $_ -State Listen -ErrorAction SilentlyContinue }
if ($ocupados) { Write-Output "ERROR: puertos ocupados: $($ocupados -join ', '). Ciérrelos: la prueba hablaría con otro Forge o con otro curso."; exit 1 }
New-Item -ItemType Directory -Path $tmp | Out-Null

function Flag([string]$name, [bool]$ok, [string]$detail = '') {
  $flags[$name] = if ($ok) { 'PASS' } else { 'FAIL' }
  $line = "$name=$($flags[$name])"; if ($detail) { $line += "  # $detail" }
  Write-Host $line; Add-Content -Path $log -Value $line
}
function Run([string]$file, [string[]]$argv, [string]$cwd) {
  Push-Location $cwd
  # En PS 5.1 con 'Stop', cualquier línea en stderr de un programa nativo (p. ej. avisos de npm) aborta el script.
  $ErrorActionPreference = 'Continue'
  try { & $file @argv *>> $log; return ($LASTEXITCODE -eq 0) } finally { Pop-Location }
}
function Wait-Http([string]$url, [int]$seconds = 30) {
  for ($i = 0; $i -lt $seconds; $i++) {
    try { $r = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2; if ($r.StatusCode -eq 200) { return $true } } catch { }
    Start-Sleep -Seconds 1
  }
  return $false
}
function New-TestPng([string]$fg, [string]$bg) {
  # PNG RGB 640x360 con cuadrícula: el validador del servidor lo acepta y la captura tiene varios colores.
  $code = "const z=require('zlib');const fg=JSON.parse(process.argv[1]),bg=JSON.parse(process.argv[2]);const w=640,h=360;" +
    "const ch=(t,d)=>{const l=Buffer.alloc(4);l.writeUInt32BE(d.length);const td=Buffer.concat([Buffer.from(t,'latin1'),d]);const c=Buffer.alloc(4);c.writeUInt32BE(z.crc32(td));return Buffer.concat([l,td,c]);};" +
    "const ih=Buffer.alloc(13);ih.writeUInt32BE(w,0);ih.writeUInt32BE(h,4);ih[8]=8;ih[9]=2;const raw=Buffer.alloc(h*(1+w*3));" +
    "for(let y=0;y<h;y++)for(let x=0;x<w;x++)raw.set(((x>>5)+(y>>5))%2?fg:bg,y*(1+w*3)+1+x*3);" +
    "process.stdout.write(Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),ch('IHDR',ih),ch('IDAT',z.deflateSync(raw)),ch('IEND',Buffer.alloc(0))]).toString('base64'));"
  return (& node -e $code $fg $bg)
}

function Test-Slide([string]$chromeExe, [string]$url, [string]$shot, [string]$profile) {
  # Captura 1280x720 de una diapositiva: se ve (más de un color al centro) y la zona reservada no tiene píxeles de color.
  Run $chromeExe @('--headless=new', "--user-data-dir=$profile", '--disable-gpu', '--hide-scrollbars', '--window-size=1280,720', '--virtual-time-budget=8000', "--screenshot=$shot", $url) $tmp | Out-Null
  for ($i = 0; $i -lt 45 -and -not (Test-Path $shot); $i++) { Start-Sleep -Seconds 1 }
  Start-Sleep -Seconds 3
  if (-not (Test-Path $shot)) { return @{ ok = $false; detalle = 'sin captura' } }
  Add-Type -AssemblyName System.Drawing
  $bmp = [Drawing.Bitmap]::FromFile($shot); $colors = @{}; $saturados = 0
  for ($x = 320; $x -lt 960; $x += 16) { for ($y = 180; $y -lt 540; $y += 16) { $colors[$bmp.GetPixel($x, $y).ToArgb()] = 1 } }
  for ($x = $bmp.Width - 240; $x -lt $bmp.Width; $x += 2) { for ($y = $bmp.Height - 64; $y -lt $bmp.Height; $y += 2) {
    $c = $bmp.GetPixel($x, $y)
    $sat = [Math]::Max([Math]::Max($c.R, $c.G), $c.B) - [Math]::Min([Math]::Min($c.R, $c.G), $c.B)
    if ($sat -gt 48) { $saturados++ }
  } }
  $bmp.Dispose()
  return @{ ok = ($colors.Count -gt 1) -and ($saturados -eq 0); detalle = "colores centro=$($colors.Count); píxeles de color en la zona reservada=$saturados" }
}

try {
  # 1. Compilación y pruebas en contenedor
  if ($SkipContainer) { Flag 'CTR_CHECKS' $true 'omitido (-SkipContainer)' } else {
    $ok = Run 'docker' @('run', '--rm', '-v', "${Repo}:/app", '-w', '/app', 'node:24-bookworm-slim', 'sh', '-c',
      'npm ci && npm run typecheck && npm run lint && npx vitest run && npm run build') $Repo
    Flag 'CTR_CHECKS' $ok
  }

  # 2. dist/ en Node 20.19 (en el mismo contenedor)
  if ($SkipContainer) { Flag 'NODE20' $true 'omitido (-SkipContainer)' } else {
    $probe = 'node dist/server/server/main.js & node scripts/acceptance/health-probe.mjs'
    $ok = Run 'docker' @('run', '--rm', '-v', "${Repo}:/app", '-w', '/app', '-e', 'FORGE_BIBLIOTECA=/tmp/b', 'node:20.19-bookworm-slim', 'sh', '-c', $probe) $Repo
    Flag 'NODE20' $ok
  }

  # 3. Curso desechable de Author
  $curso = Join-Path $tmp 'curso'
  $gen = Join-Path $Author 'bin\create-openclass-uniminuto-revealjs.mjs'
  $ok = (Test-Path $gen) -and (Run 'node' @($gen, $curso, '--name', 'Aceptación Forge', '--weeks', '1', '--install') $tmp)
  Flag 'CURSO' ($ok -and (Test-Path (Join-Path $curso 'openclass.config.json')))

  # 4. Forge en el host + exportación por la API
  $env:FORGE_BIBLIOTECA = Join-Path $tmp 'bib'
  $env:FORGE_APP_PORT = '8660'; $env:FORGE_RUN_PORT = '8661'
  $forge = Start-Process -FilePath 'node' -ArgumentList 'dist\server\server\main.js' -WorkingDirectory $Repo -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $tmp 'forge.out.txt') -RedirectStandardError (Join-Path $tmp 'forge.err.txt')
  $procs += $forge
  $linea = $null
  $lineaHtml = $null
  $lineaIA = $null
  if (Wait-Http 'http://localhost:8660/api/health') {
    $h = @{ Origin = 'http://localhost:8660' }
    $crear = ConvertTo-Json @{ id = 'acept'; titulo = 'Aceptación'; fuente = 'graph TD;A-->B' }
    Invoke-RestMethod -Method Post -Uri 'http://localhost:8660/api/proyectos' -Headers $h -ContentType 'application/json; charset=utf-8' `
      -Body ([Text.Encoding]::UTF8.GetBytes($crear)) | Out-Null
    $body = ConvertTo-Json @{ curso = $curso; descripcion = 'Diagrama de aceptación'
      claro = (New-TestPng '[233,84,32]' '[255,255,255]'); oscuro = (New-TestPng '[255,180,0]' '[20,22,26]') }
    $r = Invoke-RestMethod -Method Post -Uri 'http://localhost:8660/api/proyectos/acept/exportar' -Headers $h `
      -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
    $linea = $r.linea
    $manifest = Join-Path $curso 'public\actividades\forge-acept\forge.json'
    Flag 'EXPORT' ((Test-Path $manifest) -and ((Get-Content $manifest -Raw | ConvertFrom-Json).contrato -eq 'forge-paquete-v1'))

    # 5. Recurso HTML desde la plantilla de preguntas (sin PNG)
    try {
      $pl = (Invoke-RestMethod -Uri 'http://localhost:8660/api/plantillas').plantillas | Where-Object { $_.id -eq 'preguntas' }
      $crearHtml = ConvertTo-Json -Depth 10 @{ id = 'preguntas-acept'; titulo = 'Preguntas de aceptación'; plantilla = 'preguntas'; valores = $pl.defecto }
      Invoke-RestMethod -Method Post -Uri 'http://localhost:8660/api/proyectos' -Headers $h -ContentType 'application/json; charset=utf-8' `
        -Body ([Text.Encoding]::UTF8.GetBytes($crearHtml)) | Out-Null
      $bodyHtml = ConvertTo-Json @{ curso = $curso; descripcion = 'Preguntas de repaso con retroalimentación' }
      $rh = Invoke-RestMethod -Method Post -Uri 'http://localhost:8660/api/proyectos/preguntas-acept/exportar' -Headers $h `
        -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($bodyHtml))
      $lineaHtml = $rh.linea
      $mh = Join-Path $curso 'public\actividades\forge-preguntas-acept\forge.json'
      $html = Join-Path $curso 'public\actividades\forge-preguntas-acept\index.html'
      $okHtml = (Test-Path $mh) -and ((Get-Content $mh -Raw | ConvertFrom-Json).tipo -eq 'interactivo') -and
        -not ((Get-Content $html -Raw -Encoding UTF8).Contains('forge-sonda'))
      Flag 'EXPORT_HTML' $okHtml
    } catch {
      Add-Content -Path $log -Value $_.ToString()
      Flag 'EXPORT_HTML' $false $_.Exception.Message
    }
  } else {
    Get-Content (Join-Path $tmp 'forge.out.txt'), (Join-Path $tmp 'forge.err.txt') -ErrorAction SilentlyContinue | Add-Content -Path $log
    Flag 'EXPORT' $false 'Forge no respondió en http://localhost:8660 (salida de Forge en el registro)'
  }

  # 9. IA sin clave: otro Forge con la clave solo en memoria (vacía) y otros puertos; la clave real no se lee ni se toca.
  $env:FORGE_IA_ALMACEN = 'memoria'; $env:FORGE_APP_PORT = '8670'; $env:FORGE_RUN_PORT = '8671'
  $env:FORGE_BIBLIOTECA = Join-Path $tmp 'bib-sin-clave'
  $forge2 = Start-Process -FilePath 'node' -ArgumentList 'dist\server\server\main.js' -WorkingDirectory $Repo -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $tmp 'forge2.out.txt') -RedirectStandardError (Join-Path $tmp 'forge2.err.txt')
  $procs += $forge2
  Remove-Item Env:FORGE_IA_ALMACEN, Env:FORGE_APP_PORT, Env:FORGE_RUN_PORT -ErrorAction SilentlyContinue
  $env:FORGE_BIBLIOTECA = Join-Path $tmp 'bib'
  $okSin = $false; $detSin = ''
  if (Wait-Http 'http://localhost:8670/api/health') {
    $estado = Invoke-RestMethod -Uri 'http://localhost:8670/api/ia/estado'
    $cuerpo = ConvertTo-Json @{ id = 'ia-sin-clave'; titulo = 'Sin clave'; tipo = 'interactivo'; descripcion = 'Un recurso cualquiera' }
    $codigo = 0
    try {
      Invoke-WebRequest -UseBasicParsing -Method Post -Uri 'http://localhost:8670/api/ia/crear' -Headers @{ Origin = 'http://localhost:8670' } `
        -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($cuerpo)) | Out-Null
      $codigo = 200
    } catch { if ($_.Exception.Response) { $codigo = [int]$_.Exception.Response.StatusCode } }
    $okSin = ($estado.configurada -eq $false) -and ($codigo -eq 409)
    $detSin = "configurada=$($estado.configurada); crear=$codigo"
  } else { $detSin = 'el Forge sin clave no respondió en http://localhost:8670' }
  if ($forge2 -and -not $forge2.HasExited) { & taskkill /PID $forge2.Id /T /F *> $null }
  Flag 'IA_SIN_CLAVE' $okSin $detSin

  # 10. IA real (solo con -ConIA): usa la clave guardada en el almacén de Windows. Cuesta una llamada al modelo.
  if ($ConIA -and $linea) {
    try {
      $h = @{ Origin = 'http://localhost:8660' }
      $ia = ConvertTo-Json @{ id = 'ia-acept'; titulo = 'Vertebrados e invertebrados'; tipo = 'interactivo'; descripcion = 'Clasifica animales vertebrados e invertebrados' }
      Invoke-RestMethod -Method Post -Uri 'http://localhost:8660/api/ia/crear' -Headers $h -TimeoutSec 360 `
        -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($ia)) | Out-Null
      $bodyIA = ConvertTo-Json @{ curso = $curso; descripcion = 'Clasificación de animales generada con IA' }
      $ri = Invoke-RestMethod -Method Post -Uri 'http://localhost:8660/api/proyectos/ia-acept/exportar' -Headers $h `
        -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($bodyIA))
      $lineaIA = $ri.linea
    } catch {
      Add-Content -Path $log -Value $_.ToString()
      Flag 'IA_REAL' $false $_.Exception.Message
    }
  }

  # 6. Verificación de Author: diagrama como segunda diapositiva y preguntas como tercera
  $semana = Get-ChildItem (Join-Path $curso 'semanas') -Filter '*_semana1.md' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($linea -and $semana) {
    $md = [IO.File]::ReadAllText($semana.FullName)
    $i = $md.IndexOf("`n---")
    $slide = "`n---`n`n## Aceptación`n$linea`n`nNotes:`nRecurso de Forge forge-acept."
    if ($lineaHtml) { $slide += "`n---`n`n## Preguntas`n$lineaHtml`n`nNotes:`nRecurso de Forge forge-preguntas-acept." }
    if ($lineaHtml -and $lineaIA) { $slide += "`n---`n`n## Clasificación (IA)`n$lineaIA`n`nNotes:`nRecurso de Forge forge-ia-acept." }
    [IO.File]::WriteAllText($semana.FullName, $md.Insert($i, $slide), (New-Object Text.UTF8Encoding $false))
    Flag 'AUTHOR_ESTRUCTURA' (Run 'npm.cmd' @('run', 'test:estructura') $curso)
  } else { Flag 'AUTHOR_ESTRUCTURA' $false 'sin línea o sin semana' }

  # 7 y 8. Capturas del iframe aislado de Author
  if (-not $Chrome) {
    $Chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
      "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
  }
  if ($semana -and $Chrome) {
    $dev = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'npx vite --port 8680 --strictPort' -WorkingDirectory $curso -WindowStyle Hidden -PassThru
    $procs += $dev
    $nombre = [IO.Path]::GetFileNameWithoutExtension($semana.Name)
    $shot = Join-Path $tmp 'sandbox.png'
    if (Wait-Http "http://localhost:8680/semanas/$nombre/" 60) {
      # Perfil propio: con el Chrome del usuario abierto, el perfil por defecto delega en él y no hay captura.
      Run $Chrome @('--headless=new', "--user-data-dir=$(Join-Path $tmp 'chrome')", '--disable-gpu', '--hide-scrollbars', '--window-size=1280,720', '--virtual-time-budget=8000', "--screenshot=$shot", "http://localhost:8680/semanas/$nombre/#/1") $tmp | Out-Null
      # En Windows chrome.exe devuelve el control enseguida y escribe la captura después.
      for ($i = 0; $i -lt 45 -and -not (Test-Path $shot); $i++) { Start-Sleep -Seconds 1 }
      Start-Sleep -Seconds 3
      Add-Type -AssemblyName System.Drawing
      $ok = $false
      if (Test-Path $shot) {
        $bmp = [Drawing.Bitmap]::FromFile($shot); $colors = @{}
        for ($x = 320; $x -lt 960; $x += 16) { for ($y = 180; $y -lt 540; $y += 16) { $colors[$bmp.GetPixel($x, $y).ToArgb()] = 1 } }
        $bmp.Dispose(); $ok = $colors.Count -gt 1
      }
      if (Test-Path $shot) { Copy-Item $shot (Join-Path ([IO.Path]::GetTempPath()) "forge-local-sandbox-$id.png") }
      Flag 'SANDBOX' $ok

      # 8. Preguntas (#/2): se ve y deja libre la zona reservada de Author.
      $shot2 = Join-Path $tmp 'sandbox-html.png'
      $ok2 = $false; $detalle2 = ''
      if ($lineaHtml) {
        Run $Chrome @('--headless=new', "--user-data-dir=$(Join-Path $tmp 'chrome2')", '--disable-gpu', '--hide-scrollbars', '--window-size=1280,720', '--virtual-time-budget=8000', "--screenshot=$shot2", "http://localhost:8680/semanas/$nombre/#/2") $tmp | Out-Null
        for ($i = 0; $i -lt 45 -and -not (Test-Path $shot2); $i++) { Start-Sleep -Seconds 1 }
        Start-Sleep -Seconds 3
        if (Test-Path $shot2) {
          $bmp = [Drawing.Bitmap]::FromFile($shot2); $colors = @{}; $saturados = 0
          for ($x = 320; $x -lt 960; $x += 16) { for ($y = 180; $y -lt 540; $y += 16) { $colors[$bmp.GetPixel($x, $y).ToArgb()] = 1 } }
          # Zona reservada: 240x64 abajo a la derecha del lienzo de 1280x720.
          for ($x = $bmp.Width - 240; $x -lt $bmp.Width; $x += 2) { for ($y = $bmp.Height - 64; $y -lt $bmp.Height; $y += 2) {
            $c = $bmp.GetPixel($x, $y)
            $sat = [Math]::Max([Math]::Max($c.R, $c.G), $c.B) - [Math]::Min([Math]::Min($c.R, $c.G), $c.B)
            if ($sat -gt 48) { $saturados++ }
          } }
          $bmp.Dispose()
          $ok2 = ($colors.Count -gt 1) -and ($saturados -eq 0)
          $detalle2 = "colores centro=$($colors.Count); píxeles de color en la zona reservada=$saturados"
          Copy-Item $shot2 (Join-Path ([IO.Path]::GetTempPath()) "forge-local-sandbox-html-$id.png")
        } else { $detalle2 = 'sin captura' }
      } else { $detalle2 = 'sin línea del recurso HTML' }
      Flag 'SANDBOX_HTML' $ok2 $detalle2

      # 10 (captura). El recurso de la IA en #/3, con las mismas comprobaciones que SANDBOX_HTML.
      if ($ConIA -and -not $flags.Contains('IA_REAL')) {
        if ($lineaIA -and $lineaHtml) {
          $c3 = Test-Slide $Chrome "http://localhost:8680/semanas/$nombre/#/3" (Join-Path $tmp 'sandbox-ia.png') (Join-Path $tmp 'chrome3')
          if (Test-Path (Join-Path $tmp 'sandbox-ia.png')) { Copy-Item (Join-Path $tmp 'sandbox-ia.png') (Join-Path ([IO.Path]::GetTempPath()) "forge-local-sandbox-ia-$id.png") }
          Flag 'IA_REAL' $c3.ok $c3.detalle
        } else { Flag 'IA_REAL' $false 'sin línea del recurso de la IA' }
      }
    } else {
      Flag 'SANDBOX' $false 'el curso no respondió en http://localhost:8680 (¿puerto ocupado?)'
      Flag 'SANDBOX_HTML' $false 'el curso no respondió'
    }
  } else { Flag 'SANDBOX' $false 'sin Chrome o sin semana'; Flag 'SANDBOX_HTML' $false 'sin Chrome o sin semana' }
  if ($ConIA -and -not $flags.Contains('IA_REAL')) { Flag 'IA_REAL' $false 'no se llegó a capturar la diapositiva' }
} catch {
  Add-Content -Path $log -Value $_.ToString()
  Write-Host "ERROR: $($_.Exception.Message)"
} finally {
  # 11. Limpieza: solo lo que inició este script
  foreach ($p in $procs) { if ($p -and -not $p.HasExited) { & taskkill /PID $p.Id /T /F *> $null } }
  Remove-Item Env:FORGE_BIBLIOTECA -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  Flag 'LIMPIEZA' (-not (Test-Path $tmp))
}
$pasos = @('CTR_CHECKS', 'NODE20', 'CURSO', 'EXPORT', 'EXPORT_HTML', 'AUTHOR_ESTRUCTURA', 'SANDBOX', 'SANDBOX_HTML', 'IA_SIN_CLAVE', 'LIMPIEZA')
if ($ConIA) { $pasos += 'IA_REAL' }
$all = $pasos | ForEach-Object { $flags.Contains($_) -and $flags[$_] -eq 'PASS' }
Write-Host ("FORGE_LOCAL_VERIFIED=" + $(if ($all -notcontains $false) { 'YES' } else { 'NO' }))
Write-Host "Registro: $log"
if ($all -contains $false) { exit 1 }
