@echo off
setlocal
rem Iniciar Forge: arranca Forge sin ventana y deja su icono en la bandeja (junto al reloj),
rem con "Abrir Forge" y "Salir de Forge". Abre http://localhost:8620 (motor en http://127.0.0.1:8621).
rem Si ya esta abierto, solo abre el navegador. Nunca toca la biblioteca de Documentos\WillEdTech Forge.
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto sinnode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>20||(a===20&&b>=19)?0:1)"
if errorlevel 1 goto sinnode

if not exist "dist\server\server\main.js" (
  call :aviso "Forge no esta compilado. Abra una terminal en esta carpeta y ejecute: npm run build"
  exit /b 1
)

rem La primera vez crea el acceso directo "Forge", que abre Forge sin mostrar esta ventana.
if not exist "Forge.lnk" powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "scripts\bandeja\crear-acceso-directo.ps1" >nul
start "" powershell -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "scripts\bandeja\forge-bandeja.ps1"
exit /b 0

:sinnode
call :aviso "Instale Node.js 22 o superior desde https://nodejs.org"
exit /b 1

:aviso
powershell -NoProfile -NonInteractive -Command "Add-Type -AssemblyName PresentationFramework; [void][System.Windows.MessageBox]::Show('%~1', 'Forge')"
exit /b 0
