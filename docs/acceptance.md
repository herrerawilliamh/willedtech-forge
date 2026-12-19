# Aceptación de Forge local (hitos 1, 2 y 3)

Procedimiento de punta a punta desde Windows. Usa Docker Desktop solo para compilar y probar
(los `node_modules` del repositorio son de Linux) y para comprobar que `dist/` arranca en Node 20.19.
No toca `%LOCALAPPDATA%\WillEdTech\ForgeLocal` ni la biblioteca real de Documentos.

```powershell
cd "D:\Aplicaciones NO BORRAR\willedtech-forge"
powershell -ExecutionPolicy Bypass -File scripts\acceptance\forge-local-acceptance.ps1
# Con una llamada real al modelo (cuesta dinero; usa la clave ya guardada en «Configurar IA»):
powershell -ExecutionPolicy Bypass -File scripts\acceptance\forge-local-acceptance.ps1 -ConIA
```

| Bandera | Qué comprueba |
|---|---|
| `CTR_CHECKS` | `npm ci`, typecheck, lint, Vitest y build en `node:24-bookworm-slim`. |
| `NODE20` | `node dist/server/server/main.js` en `node:20.19-bookworm-slim` responde `/api/health`. |
| `CURSO` | Curso desechable con `bin\create-openclass-uniminuto-revealjs.mjs` de Author (`-Author` para otra ruta). |
| `EXPORT` | Forge en el host con `FORGE_BIBLIOTECA` temporal; crea `acept` y lo exporta por la API con `Origin: http://localhost:8620`. |
| `EXPORT_HTML` | Crea `preguntas-acept` desde la plantilla `preguntas` (`defecto` de `GET /api/plantillas`) y lo exporta sin PNG; `forge.json` dice `tipo: interactivo` y el `index.html` no lleva la sonda. |
| `AUTHOR_ESTRUCTURA` | Las líneas `oc-l-web` (diagrama y preguntas) pegadas en la semana 1; `npm run test:estructura` del curso termina en 0. |
| `SANDBOX` | Captura de Chrome headless (1280×720) de la diapositiva `#/1`; la zona central tiene más de un color. |
| `SANDBOX_HTML` | Captura de `#/2` (preguntas): la zona central tiene más de un color y la zona reservada (240×64 abajo a la derecha) no tiene píxeles de color (solo fondo o los controles grises de Author). |
| `IA_SIN_CLAVE` | Un segundo Forge en `8630`/`8631` con `FORGE_IA_ALMACEN=memoria` (clave vacía, sin leer ni tocar la real): `GET /api/ia/estado` da `configurada:false` y `POST /api/ia/crear` da 409. Corre siempre y no gasta dinero. |
| `IA_REAL` | Solo con `-ConIA`. Crea «Clasifica animales vertebrados e invertebrados» con la IA, lo exporta, lo pega como `#/3` y lo captura con las mismas comprobaciones que `SANDBOX_HTML`. |
| `LIMPIEZA` | Solo se detienen los procesos que inició el script y se borra la carpeta temporal. |

`FORGE_LOCAL_VERIFIED=YES` solo si todas son PASS. Registro en `%TEMP%\forge-local-acceptance-<id>.log`.

## Comprobación manual
1. Doble clic en `Iniciar Forge.cmd` (pide `npm run build` si falta `dist/`). Abre `http://localhost:8620`.
2. Crear un diagrama, «Guardar» y «Enviar a un curso». Elegir o pegar la carpeta del curso y escribir la descripción.
3. Copiar la línea, pegarla en una semana de Author y ver el diagrama en `http://localhost:8600`, en modo claro y oscuro.
4. Enviar otra vez: la versión anterior queda en `<curso>\respaldos\forge-<id>-v<n>\`.
5. «Nuevo recurso» → «Preguntas con retroalimentación»: agregar 3 preguntas, «Guardar», esperar «Lista para Author» en la vista y enviarla a un curso.
6. «Nuevo recurso» → «Código HTML»: pegar `<script src="https://cdn.jsdelivr.net/npm/x"></script>`, «Guardar» y ver que la vista
   marca la URL bloqueada y que «Enviar» queda desactivado (si se fuerza, el servidor responde con la URL en el error).
7. Abrir un péndulo, «Pasar a código» (confirmar), cambiar un color en el editor, «Guardar» y ver el cambio en la vista.
8. Botón «IA» del encabezado: sin clave dice «La IA no está configurada» y la tarjeta «Pedírselo a la IA» aparece desactivada.
   Pegar la clave de Anthropic y «Guardar»: el campo se vacía y el botón «IA» queda marcado.
9. «Nuevo recurso» → «Pedírselo a la IA»: describir «un juego de arrastrar conceptos al ciclo del agua» y «Generar».
   Mientras genera se ve «Generando… puede tardar 1 a 3 minutos» y «Cancelar». Al terminar, la vista previa muestra el recurso.
10. Con el recurso abierto, «Pedir cambios a la IA»: pedir un botón de reinicio. Queda una versión nueva.
    Repetir y pulsar «Cancelar» a mitad: «Generación cancelada.» y no aparece versión nueva.
11. En un péndulo, «Pedir cambios a la IA» pide la misma confirmación que «Pasar a código»; después ya no hay formulario.

## Resultado en el daemon de Crew44 (2026-12-17)
Sin Windows ni Docker: `NODE20` con `npx node@20.19.0` (PASS), `CURSO`, `EXPORT` (y re-exportación con respaldo),
`validatePackage` del paquete exportado, `AUTHOR_ESTRUCTURA` (PASS) y `SANDBOX` en Chromium de Salitas, claro y oscuro (PASS):
la CSP del paquete con `'self'` no impide ver las imágenes `data:` en el origen opaco del iframe de Author.
El script `.ps1`, `Iniciar Forge.cmd` y la comprobación manual con Chrome del host quedan NO_VERIFICADO hasta correrlos en Windows.

## Resultado del hito 2 en el daemon de Crew44 (2026-12-18)
Vitest (plantillas, biblioteca, exportación HTML, vista con sonda, estado de la vista), typecheck, lint y build en PASS.
`EXPORT_HTML`, `SANDBOX_HTML`, la comprobación manual y la sonda en un Chromium real quedan NO_VERIFICADO:
la vista previa necesita `localhost:8620`/`127.0.0.1:8621` (las guardas de Host no se relajan) y el script corre en Windows.

## Resultado del hito 3 en el daemon de Crew44 (2026-12-18)
Vitest (clave, generador con un `fetch` falso en el SDK, rutas de la IA con un generador falso, cliente web), typecheck, lint y build en PASS.
Ninguna prueba llama a la API real. `IA_SIN_CLAVE`, `IA_REAL`, el `PasswordVault` real y la comprobación manual 8 a 11 quedan
NO_VERIFICADO: necesitan Windows (y, para `IA_REAL`, la clave de William).
