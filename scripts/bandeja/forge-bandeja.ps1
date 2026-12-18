# Forge en la bandeja de Windows (junto al reloj), como Pulso y Reuniones en vivo.
# Arranca el servidor de Forge sin ventana, abre el navegador y deja un icono con «Abrir Forge» y «Salir».
# Lo lanza el acceso directo «Forge» (sin ventana) o «Iniciar Forge.cmd»; corre oculto. Al salir, detiene solo el Forge que arrancó él.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing

$raiz = Split-Path (Split-Path $PSScriptRoot)
$puerto = if ($env:FORGE_APP_PORT) { $env:FORGE_APP_PORT } else { '8620' }
$url = "http://localhost:$puerto"

function Test-Forge {
  try { (Invoke-WebRequest "$url/api/health" -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch { $false }
}
function Show-Aviso([string]$texto) {
  [void][System.Windows.Forms.MessageBox]::Show($texto, 'Forge')
}

# Lo que antes revisaba el .cmd: Node 20.19 o superior y Forge compilado.
$node = Get-Command node -ErrorAction SilentlyContinue
$okNode = $false
if ($node) { & node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>20||(a===20&&b>=19)?0:1)"; $okNode = $LASTEXITCODE -eq 0 }
if (-not $okNode) { Show-Aviso 'Instale Node.js 22 o superior desde https://nodejs.org'; exit 1 }
if (-not (Test-Path (Join-Path $raiz 'dist\server\server\main.js'))) {
  Show-Aviso 'Forge no está compilado. Abra una terminal en esta carpeta y ejecute: npm run build'
  exit 1
}

# Una sola bandeja por puerto: si ya hay una, solo se abre el navegador.
$creado = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\WillEdTechForgeBandeja-$puerto", [ref]$creado)
if (-not $creado) { Start-Process $url; exit 0 }

$proceso = $null
if (-not (Test-Forge)) {
  $log = Join-Path $env:TEMP 'willedtech-forge.log'
  $err = Join-Path $env:TEMP 'willedtech-forge-error.log'
  $proceso = Start-Process node -ArgumentList 'dist\server\server\main.js' -WorkingDirectory $raiz `
    -WindowStyle Hidden -PassThru -RedirectStandardOutput $log -RedirectStandardError $err
  $listo = $false
  for ($i = 0; $i -lt 30 -and -not $listo; $i++) {
    Start-Sleep -Seconds 1
    if ($proceso.HasExited) { break }
    $listo = Test-Forge
  }
  if (-not $listo) {
    if (-not $proceso.HasExited) { Stop-Process -Id $proceso.Id -Force }
    Show-Aviso "Forge no arrancó en $url. Revise $err"
    exit 1
  }
}
Start-Process $url

# Monograma de Forge: tinta oscura si la barra de tareas es clara, blanca si es oscura (SystemUsesLightTheme).
$claro = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize' -ErrorAction SilentlyContinue).SystemUsesLightTheme -eq 1
$png = New-Object System.Drawing.Bitmap (Join-Path $PSScriptRoot $(if ($claro) { 'forge-claro.png' } else { 'forge-oscuro.png' }))
$icono = New-Object System.Windows.Forms.NotifyIcon
$icono.Icon = [System.Drawing.Icon]::FromHandle($png.GetHicon())
$icono.Text = 'Forge by WillEdTech'

$salir = {
  $icono.Visible = $false   # sin esto queda un icono fantasma en la bandeja
  if ($proceso -and -not $proceso.HasExited) { Stop-Process -Id $proceso.Id -Force }
  [System.Windows.Forms.Application]::Exit()
}
$menu = New-Object System.Windows.Forms.ContextMenuStrip
[void]$menu.Items.Add('Abrir Forge', $null, { Start-Process $url })
[void]$menu.Items.Add('Salir de Forge', $null, $salir)
$icono.ContextMenuStrip = $menu
$icono.add_DoubleClick({ Start-Process $url })
$icono.Visible = $true

# Si el servidor se cae, la bandeja lo avisa y se cierra: no queda un icono que no abre nada.
if ($proceso) {
  $vigia = New-Object System.Windows.Forms.Timer
  $vigia.Interval = 3000
  $vigia.add_Tick({
    if ($proceso.HasExited) {
      $vigia.Stop()
      $icono.Visible = $false
      Show-Aviso 'Forge se detuvo. Vuelva a abrirlo con «Iniciar Forge».'
      [System.Windows.Forms.Application]::Exit()
    }
  })
  $vigia.Start()
}

[System.Windows.Forms.Application]::Run()
$mutex.ReleaseMutex()
