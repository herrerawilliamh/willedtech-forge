@echo off
setlocal
rem Iniciar Forge: abre Forge local en http://localhost:8620 (motor en http://127.0.0.1:8621).
rem Si ya esta abierto, solo abre el navegador. Nunca toca la biblioteca de Documentos\WillEdTech Forge.
cd /d "%~dp0"
set "FORGE_URL=http://localhost:8620"

where node >nul 2>nul
if errorlevel 1 goto sinnode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>20||(a===20&&b>=19)?0:1)"
if errorlevel 1 goto sinnode

if not exist "dist\server\server\main.js" (
  echo Forge no esta compilado. Abra una terminal en esta carpeta y ejecute: npm run build
  pause
  exit /b 1
)

call :salud
if not errorlevel 1 goto abrir

echo Iniciando Forge...
start "Forge" /min node "dist\server\server\main.js"
for /l %%i in (1,1,30) do (
  call :salud
  if not errorlevel 1 goto abrir
  timeout /t 1 /nobreak >nul
)
echo Forge no respondio en %FORGE_URL%. Revise la ventana minimizada "Forge".
pause
exit /b 1

:abrir
start "" "%FORGE_URL%"
exit /b 0

:salud
node -e "fetch('%FORGE_URL%/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
exit /b %errorlevel%

:sinnode
echo Instale Node.js 22 o superior desde https://nodejs.org
pause
exit /b 1
