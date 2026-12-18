# Crea el acceso directo «Forge» (en esta carpeta y en el Escritorio) que abre Forge sin ninguna ventana.
# Un .cmd siempre muestra consola; el acceso directo lanza la bandeja con conhost --headless, que no la muestra.
$ErrorActionPreference = 'Stop'
$raiz = Split-Path (Split-Path $PSScriptRoot)
$bandeja = Join-Path $PSScriptRoot 'forge-bandeja.ps1'
$icono = Join-Path $PSScriptRoot 'forge.ico'

$shell = New-Object -ComObject WScript.Shell
foreach ($dir in @($raiz, [Environment]::GetFolderPath('Desktop'))) {
  $lnk = $shell.CreateShortcut((Join-Path $dir 'Forge.lnk'))
  $lnk.TargetPath = Join-Path $env:SystemRoot 'System32\conhost.exe'
  $lnk.Arguments = "--headless powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$bandeja`""
  $lnk.WorkingDirectory = $raiz
  $lnk.IconLocation = "$icono,0"
  $lnk.Description = 'Forge by WillEdTech'
  $lnk.Save()
  Write-Output "Acceso directo: $(Join-Path $dir 'Forge.lnk')"
}
