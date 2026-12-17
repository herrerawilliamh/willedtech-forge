# Aceptación de Forge local (hito 1)

Procedimiento de punta a punta desde Windows. Usa Docker Desktop solo para compilar y probar
(los `node_modules` del repositorio son de Linux) y para comprobar que `dist/` arranca en Node 20.19.
No toca `%LOCALAPPDATA%\WillEdTech\ForgeLocal` ni la biblioteca real de Documentos.

```powershell
cd "D:\Aplicaciones NO BORRAR\willedtech-forge"
powershell -ExecutionPolicy Bypass -File scripts\acceptance\forge-local-acceptance.ps1
```

| Bandera | Qué comprueba |
|---|---|
| `CTR_CHECKS` | `npm ci`, typecheck, lint, Vitest y build en `node:24-bookworm-slim`. |
| `NODE20` | `node dist/server/server/main.js` en `node:20.19-bookworm-slim` responde `/api/health`. |
| `CURSO` | Curso desechable con `bin\create-openclass-uniminuto-revealjs.mjs` de Author (`-Author` para otra ruta). |
| `EXPORT` | Forge en el host con `FORGE_BIBLIOTECA` temporal; crea `acept` y lo exporta por la API con `Origin: http://localhost:8620`. |
| `AUTHOR_ESTRUCTURA` | La línea `oc-l-web` pegada en la semana 1; `npm run test:estructura` del curso termina en 0. |
| `SANDBOX` | Captura de Chrome headless (1280×720) de la diapositiva; la zona central tiene más de un color. |
| `LIMPIEZA` | Solo se detienen los procesos que inició el script y se borra la carpeta temporal. |

`FORGE_LOCAL_VERIFIED=YES` solo si todas son PASS. Registro en `%TEMP%\forge-local-acceptance-<id>.log`.

## Comprobación manual
1. Doble clic en `Iniciar Forge.cmd` (pide `npm run build` si falta `dist/`). Abre `http://localhost:8620`.
2. Crear un diagrama, «Guardar» y «Enviar a un curso». Elegir o pegar la carpeta del curso y escribir la descripción.
3. Copiar la línea, pegarla en una semana de Author y ver el diagrama en `http://localhost:8600`, en modo claro y oscuro.
4. Enviar otra vez: la versión anterior queda en `<curso>\respaldos\forge-<id>-v<n>\`.

## Resultado en el daemon de Crew44 (2026-12-17)
Sin Windows ni Docker: `NODE20` con `npx node@20.19.0` (PASS), `CURSO`, `EXPORT` (y re-exportación con respaldo),
`validatePackage` del paquete exportado, `AUTHOR_ESTRUCTURA` (PASS) y `SANDBOX` en Chromium de Salitas, claro y oscuro (PASS):
la CSP del paquete con `'self'` no impide ver las imágenes `data:` en el origen opaco del iframe de Author.
El script `.ps1`, `Iniciar Forge.cmd` y la comprobación manual con Chrome del host quedan NO_VERIFICADO hasta correrlos en Windows.
