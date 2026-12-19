# ADR 0005 · Proveedor de IA y manejo de la clave del docente

- **Estado:** aceptado (Forge local, hito 3)
- **Fecha:** 2026-12-18
- **Spec:** `docs/superpowers/specs/2026-12-17-forge-local-paquetes-design.md` §6.1 y §11

## Contexto
El modo IA genera un recurso HTML a partir de la descripción del docente. Forge corre en el PC del docente, sin servidor
propio ni cuentas: no puede pagar la IA por el docente ni guardar una clave compartida.

## Decisión
1. **Proveedor:** solo Anthropic en v1, con el SDK oficial `@anthropic-ai/sdk` (única dependencia nueva), detrás del tipo
   `GeneradorIA` (`src/server/ia/generador.ts`) para poder cambiarlo. Modelo `claude-opus-5-5` (`FORGE_IA_MODELO` lo cambia),
   pensamiento adaptativo, `effort: 'high'` explícito (su valor por defecto es `medium`), streaming con `max_tokens: 64000`,
   salida JSON con esquema (`output_config.format`) y `fallbacks: 'default'` (beta `server-side-fallback-2026-07-01`):
   si el modelo declina, la API reintenta en otro modelo dentro de la misma llamada y la versión guarda el modelo que respondió.
2. **Clave del docente:** la escribe una vez en «Configurar IA». El servidor local la guarda en `PasswordVault` de Windows
   (`src/server/ia/clave.ts`); a PowerShell entra por stdin, nunca como argumento. Ninguna ruta la devuelve: `GET /api/ia/estado`
   solo dice si está configurada. El registro de Fastify redacta `clave` y las cabeceras de autorización (`LOG_REDACT`).
   Se crea un cliente del SDK por llamada, así la clave no queda guardada en el módulo. Los errores del proveedor se traducen a
   códigos propios (`ia_*`) sin conservar su mensaje.
3. **Qué sale hacia Anthropic:** la descripción (1 a 4000 caracteres), el HTML vigente si se piden cambios, los errores del
   intento anterior y las instrucciones fijas de Forge (`src/server/ia/instrucciones.ts`). Nunca rutas del disco ni datos de
   estudiantes (Forge no tiene). La interfaz lo avisa junto al campo de la descripción.
4. **Lo generado es código no confiable:** antes de guardarse pasa por `buildHtmlPackage` (CSP del paquete) y
   `validatePackage`. Si falla, un solo reintento con los errores; si vuelve a fallar, 422 `ia_invalido` y no se guarda nada.
   Después rige todo lo del hito 2: vista previa con sonda antes de enviar y el riesgo residual del ADR 0003.
5. **Cancelación y tiempo:** cerrar la conexión (botón «Cancelar» o cerrar la pestaña) aborta la llamada con `AbortSignal`;
   a los 5 minutos se corta y se responde `ia_no_disponible`. En ambos casos no se guarda nada.
6. **Forma `ia`:** la versión guarda `{ forma: 'ia', descripcion, modelo }`. Como el código, nunca vuelve a plantilla
   (`ya_es_codigo`); pedir cambios sobre una plantilla exige la misma confirmación que «Pasar a código». Editar a mano un
   recurso de la IA lo deja como `codigo`.

## Consecuencias
- El costo es del docente y depende de su cuenta de Anthropic; sin clave, plantillas y código siguen igual.
- Fuera de Windows (desarrollo) la clave solo vive en memoria y se pierde al cerrar Forge.
- Ninguna prueba automática llama a la API real: el generador se prueba con un `fetch` falso inyectado en el SDK y las rutas
  con un generador falso. La llamada real solo la hace `IA_REAL` de la aceptación con `-ConIA`.
- La validación es estática (expresiones regulares); la barrera real sigue siendo la CSP del paquete y el sandbox de Author.
