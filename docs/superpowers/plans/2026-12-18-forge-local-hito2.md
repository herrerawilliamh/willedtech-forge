# Forge local · Hito 2 (plantillas y código) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El docente crea recursos `interactivo`/`simulacion` de dos formas: llenando el formulario de una plantilla (péndulo, preguntas con retroalimentación) o pegando/editando HTML. Los ve en una vista previa idéntica al iframe aislado de Author y los envía al curso como paquete `forge-paquete-v1`, que se valida antes de salir.

**Architecture:**
- Las plantillas viven en `src/shared/templates/` y las usan la web (para pintar el formulario) y el servidor (que genera el HTML al guardar).
- El HTML de un proyecto es **un solo archivo**: `index.html` autocontenido.
- La vista previa la sirve el origen RUN en `/vista/<token>/`, con la CSP del paquete y una sonda inyectada. El iframe usa `sandbox="allow-scripts allow-forms"`, como Author. La sonda informa errores, violaciones de CSP y si algo interactivo ocupa la zona reservada.
- La exportación de HTML reutiliza `writePackage` del hito 1.

**Tech Stack:** igual que el hito 1. Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-12-17-forge-local-paquetes-design.md`, §6 (reglas del paquete) y §6.1 (tres formas de crear; este plan cubre **plantilla** y **código**). La IA es el hito 3. Base de código: rama `feat/forge-local-hito1`. El plan del hito 1 explica la API local, la biblioteca y `writePackage`.

## Global Constraints

- Todo lo del hito 1 sigue vigente:
  - `engines.node >=20.19.0`;
  - puertos 8620/8621;
  - guardas `requireLocalHost`/`requireSameOrigin` en toda ruta nueva de `/api/*`;
  - textos en español;
  - **[ctr]** = `docker run --rm -v "${PWD}:/app" -w /app node:24-bookworm-slim <comando>`. En Crew44: directo en el daemon.
- Sandbox de Author: `allow-scripts allow-forms` (`AUTHOR_SANDBOX`). Nunca `allow-same-origin`.
- CSP de todo HTML exportado y de la vista: `PACKAGE_CSP` (`default-src 'self' 'unsafe-inline' data: blob:; connect-src 'none'`).
- Zona reservada: 240×64 px abajo a la derecha de un lienzo de 1280×720.
- Tamaño máximo de la fuente:
  - `diagrama`: 50 000 caracteres (como hoy);
  - `interactivo` y `simulacion`: **1 000 000 bytes UTF-8** (`MAX_HTML_BYTES`).
- Plantillas: controles ≥ 44 px con foco visible. Con `prefers-reduced-motion: reduce` no arrancan solas. Sin cabecera de Forge (marca §14).
- Un proyecto que pasó a código no vuelve a plantilla.

## Review Focus

1. **Código pegado que carga algo de internet** (`<script src="https://cdn…">`, `fetch(...)`). Esperado: el validador lo rechaza con un mensaje que nombra la URL, la vista lo marca como error de CSP y no se puede exportar. Prueba en Task 3 (estático) y Task 4 (sonda: `securitypolicyviolation`).
2. **Código que lanza un error o se cuelga** (bucle infinito). Esperado: la app sigue respondiendo porque el iframe es de otro sitio. A los 5 s sin informe de la sonda, la vista muestra «La vista previa no respondió» y «Enviar» queda desactivado. Prueba en Task 5 (`estadoVista`).
3. **Valores de plantilla con `<`, `"`, `&`, tildes, emojis o texto vacío.** Esperado: se escapan y se ven tal cual. Si falta un campo obligatorio: 400 `valores_invalidos` con el campo. Prueba en Task 1.
4. **Pasar a código y volver a guardar con la plantilla.** Esperado: 409 `ya_es_codigo`; la versión en código no se pierde. Prueba en Task 2.
5. **Un control interactivo dentro de la zona reservada.** Esperado: la sonda lo informa con su texto o selector, y «Enviar» se bloquea con un mensaje para moverlo. Prueba en Task 4 (`ocupaZonaReservada`) y Task 6 (plantillas reales: zona libre).

---

### Task 1: Plantillas compartidas (péndulo y preguntas)

**Files:**
- Create: `src/shared/templates/types.ts`, `src/shared/templates/pendulo.ts`, `src/shared/templates/preguntas.ts`, `src/shared/templates/index.ts`, `src/shared/templates/html.ts` (escape y esqueleto común)
- Test: `tests/templates.test.ts`

**Interfaces:**
- Produces:
  - `type Campo = { nombre: string; etiqueta: string } & ({ tipo: 'texto'; max: number; obligatorio: boolean } | { tipo: 'numero'; min: number; max: number; paso: number } | { tipo: 'preguntas'; maxPreguntas: number })`
  - `type Pregunta = { enunciado: string; opciones: string[]; correcta: number; retro: string }` (2 a 6 opciones; `correcta` es el índice).
  - `type Plantilla = { id: 'pendulo' | 'preguntas'; nombre: string; tipo: 'simulacion' | 'interactivo'; version: number; campos: Campo[]; defecto: Record<string, unknown>; esquema: z.ZodType; generar(valores: unknown): string }`
  - `PLANTILLAS: Record<string, Plantilla>` y `getPlantilla(id: string): Plantilla | undefined`
  - `escapeHtml(s: string): string` y `paginaBase(p: { titulo: string; css: string; cuerpo: string; js: string }): string`. Esta última escribe `<!doctype html>`, `<html lang="es">`, el `<meta>` CSP con `PACKAGE_CSP`, viewport, estilos base (tema claro/oscuro con `prefers-color-scheme`, foco visible, botones de 44 px) y deja libre la zona reservada con `padding-bottom: 80px` en `body`.
- `PACKAGE_CSP` se importa de `src/server/package/manifest.ts`; si el import cruzado choca con `tsconfig`, se mueve a `src/shared/`.

- [ ] **Step 1: Write the failing tests:**
  - `PLANTILLAS.pendulo.generar(defecto)` y `PLANTILLAS.preguntas.generar(defecto)` devuelven HTML que contiene `PACKAGE_CSP`, `prefers-reduced-motion` y `lang="es"`. Ninguno contiene `localStorage`, `http://`, `https://` ni `//cdn`.
  - Péndulo:
    - `esquema` rechaza `largo: 0.1` y `gravedad: 100`; acepta `{ titulo: 'Péndulo', largo: 1.5, gravedad: 9.8 }`.
    - El HTML contiene `value="1.5"` y `value="9.8"` en los deslizadores.
  - Preguntas:
    - Con un enunciado `<b>"x" & ü 😀</b>`, el HTML contiene `&lt;b&gt;&quot;x&quot; &amp; ü 😀&lt;/b&gt;` y no contiene `<b>"x"`.
    - `esquema` rechaza: 0 preguntas, una pregunta con 1 opción, `correcta` fuera de rango y enunciado vacío.
    - Los textos de JS van como JSON en un `<script type="application/json">` (dentro, `<` va escapado como `\u003c`), no concatenados en el código.
  - `getPlantilla('nada')` → `undefined`.

- [ ] **Step 2: Run** `[ctr] npx vitest run tests/templates.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Péndulo: generaliza el del spike (`C:\…\scratchpad\prueba-forge\public\actividades\forge-pendulo\index.html`, mismo comportamiento). Campos: `titulo` (texto, 80), `largo` (0.5–3, paso 0.1), `gravedad` (1–25, paso 0.1).
  - Preguntas: una pregunta a la vez. Botones de opción (`<button>` de 44 px). Al elegir muestra «Correcto» o «Incorrecto» más `retro`. Botones «Siguiente» y «Volver a empezar». Al final, puntaje `n de m`. Sin animaciones automáticas. Campos: `titulo`, `preguntas` (máximo 20).

- [ ] **Step 4: Run** `[ctr] npx vitest run tests/templates.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: plantillas péndulo y preguntas`.

### Task 2: Biblioteca y API con tipos y formas de creación

**Files:**
- Modify: `src/server/library/library.ts`, `src/server/routes/library.ts`, `src/shared/api.ts`
- Test: `tests/library.test.ts`, `tests/server.test.ts` (agregar casos)

**Interfaces:**
- Consumes: `getPlantilla` (Task 1).
- Produces:
  - `type Tipo = 'diagrama' | 'interactivo' | 'simulacion'`. `Proyecto.tipo: Tipo`.
  - `type Origen = { forma: 'mermaid' } | { forma: 'plantilla'; plantilla: string; plantillaVersion: number; valores: unknown } | { forma: 'codigo' }`. `Version.origen: Origen`.
  - `Library.create(id, titulo, fuente, opts?: { tipo: Tipo; origen: Origen })`: sin `opts` es diagrama Mermaid, como hoy.
  - `Library.save(id, fuente, origen?: Origen)`: sin `origen` conserva la forma de la última versión.
  - Nuevo `LibraryErrorCode`: `'ya_es_codigo'` (guardar `forma: 'plantilla'` cuando la última es `codigo`).
  - Límite de `fuente` por tipo (Global Constraints) → `'fuente_grande'`.
  - Rutas:
    - `POST /api/proyectos` acepta `{ id, titulo, fuente }` (diagrama), `{ id, titulo, plantilla, valores }` o `{ id, titulo, tipo: 'interactivo'|'simulacion', codigo }`.
    - `PUT /api/proyectos/:id` acepta `{ fuente }` (diagrama o código), `{ plantilla, valores }` o `{ codigo, pasarACodigo: true }`.
    - El servidor genera el HTML con `plantilla.generar(valores)` tras validar con `plantilla.esquema`. Si falla: 400 `{ error: 'valores_invalidos', campo }`.
  - Límite del cuerpo en esas rutas: `MAX_HTML_BYTES + 64 KiB`.
  - Los proyectos del hito 1 en disco (`forma: 'mermaid'`, `tipo: 'diagrama'`) siguen leyéndose sin migración.

- [ ] **Step 1: Write the failing tests:**
  - Crear desde `pendulo` con `defecto`: proyecto `tipo: 'simulacion'`, versión 1, `origen.forma === 'plantilla'`, `fuente` con `<!doctype html>`.
  - Guardar con otros `valores`: versión 2. Guardar con los mismos `valores`: sigue la 2.
  - `PUT { codigo, pasarACodigo: true }` → versión con `forma: 'codigo'`. Después, `PUT { plantilla, valores }` → 409 `{ error: 'ya_es_codigo' }` y la última versión sigue en `codigo`.
  - `POST` con `valores` inválidos → 400 `{ error: 'valores_invalidos', campo: 'gravedad' }`.
  - Código de 1 000 001 bytes → 400 `fuente_grande`. Código de 900 KB → 201.
  - Un `proyecto.json` del hito 1 (fixture escrito a mano) se lee y `list()` lo devuelve.
  - Las rutas nuevas sin `Origin` → 403 (guardas del hito 1).

- [ ] **Step 2: Run** `[ctr] npx vitest run tests/library.test.ts tests/server.test.ts`. Expected: FAIL en los casos nuevos.

- [ ] **Step 3: Implement.** Uniones zod discriminadas por `forma` en `VersionFile` y en los cuerpos de `api.ts`.

- [ ] **Step 4: Run** `[ctr] npx vitest run`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: biblioteca con plantillas y código`.

### Task 3: Paquete HTML y exportación de proyectos de código

**Files:**
- Create: `src/server/package/html.ts`
- Modify: `src/server/routes/export.ts`, `src/shared/api.ts` (`ExportarBody` como unión: diagrama `{claro, oscuro}` o HTML sin imágenes), `src/server/package/validate.ts` (mensajes con la URL encontrada)
- Test: `tests/package.test.ts`, `tests/export.test.ts`

**Interfaces:**
- Consumes: `validatePackage`, `writePackage`, `authorLine` (hito 1); `Library.get` (Task 2).
- Produces:
  - `buildHtmlPackage(p: { id: string; titulo: string; descripcion: string; version: number; tipo: 'interactivo' | 'simulacion'; html: string; exportado: string }): PackageFiles`. Si el HTML no tiene el `<meta>` CSP, lo inserta justo después de `<head>`; si no hay `<head>`, al inicio. Si trae otra CSP u otro `http-equiv`, deja que el validador lo rechace.
  - `POST /api/proyectos/:id/exportar` con un proyecto `interactivo|simulacion` acepta `{ curso, descripcion, version? }` y no pide PNG. Con `diagrama` exige `claro/oscuro`, como hoy. Si las imágenes no corresponden al tipo: 400 `cuerpo_invalido`.
  - Errores del validador → 400 `{ error: 'paquete_invalido', errores: string[] }`, con los mensajes en español del validador.

- [ ] **Step 1: Write the failing tests:**
  - El HTML de `PLANTILLAS.preguntas.generar(defecto)` pasa por `buildHtmlPackage` y `validatePackage` → `ok`; `forge.json.tipo === 'interactivo'`.
  - Un HTML sin `<head>` ni CSP termina con la CSP y pasa.
  - `<script src="https://cdn.example/x.js">` → `paquete_invalido`, y algún error contiene `https://cdn.example/x.js`.
  - `fetch('https://x')` en el código: el validador **no** lo detecta (es dinámico) y está bien, porque lo bloquea la CSP (`connect-src 'none'`). La prueba lo documenta comprobando que el paquete sí sale con la CSP intacta.
  - Exportar un proyecto `simulacion` a un curso falso: escribe `public/actividades/forge-<id>/index.html` y `forge.json`, y responde con `linea`.
  - Exportar `simulacion` con `claro/oscuro` → 400 `cuerpo_invalido`.

- [ ] **Step 2: Run** `[ctr] npx vitest run tests/package.test.ts tests/export.test.ts`. Expected: FAIL en los casos nuevos.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run** `[ctr] npx vitest run`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: exportar recursos HTML a Author`.

### Task 4: Vista previa igual a Author, con sonda

**Files:**
- Create: `src/server/vista/store.ts`, `src/server/vista/probe.ts`, `src/server/routes/vista.ts`
- Modify: `src/server/app.ts` (`buildApp` registra `PUT /api/vista`; `buildRunApp` registra `GET /vista/:token/`), `src/server/main.ts` (un solo `VistaStore` para los dos), `appCsp` (sin cambios: el `frame-src` ya es el origen RUN)
- Test: `tests/vista.test.ts`

**Interfaces:**
- Produces:
  - `createVistaStore(opts?: { ttlMs?: number; max?: number }): VistaStore`, con `{ put(html: string): string; get(token: string): string | undefined }`.
    - Token: 32 caracteres hex de `crypto.randomBytes(16)`.
    - Valores por defecto: `ttlMs` = 10 min, `max` = 50 vistas (se descarta la más vieja).
  - `PUT /api/vista { html }` (guardas del hito 1; límite `MAX_HTML_BYTES + 64 KiB`) → `{ url: '<runOrigin>/vista/<token>/' }`.
  - `GET /vista/:token/` en el origen RUN:
    - Cabeceras:
      - `content-type: text/html; charset=utf-8`
      - `content-security-policy: <PACKAGE_CSP>; frame-ancestors <appOrigin>`
      - `cache-control: no-store`
      - `x-content-type-options: nosniff`
      - `referrer-policy: no-referrer`
    - Cuerpo: el HTML con `PROBE_JS` inyectado como primer `<script>` dentro de `<head>`. Token desconocido o vencido → 404.
  - `PROBE_JS` (string) se ejecuta en la vista e informa con `parent.postMessage(msg, '<appOrigin>')`:
    - `{ fuente: 'forge-sonda', tipo: 'error', mensaje }` por `error` y `unhandledrejection`;
    - `{ …, tipo: 'csp', bloqueado: e.blockedURI, directiva: e.violatedDirective }` por `securitypolicyviolation`;
    - a los 2 s de `load`: `{ …, tipo: 'listo', zonaOcupada: string[] }`.
  - `ocupaZonaReservada(r: { x: number; y: number; w: number; h: number }, vw: number, vh: number): boolean`
    - Devuelve `true` si el rectángulo se cruza con `[vw-240, vh-64, vw, vh]` (escalado proporcionalmente si el lienzo no es 1280×720).
    - Se exporta para pruebas y se incrusta en `PROBE_JS` con `.toString()`.
    - La sonda la aplica a `button, a[href], input, select, textarea, [tabindex], [onclick]` visibles; `zonaOcupada` lleva su texto o, si no tiene, la etiqueta.
  - La sonda solo va en la vista, **nunca** en el paquete exportado.

- [ ] **Step 1: Write the failing tests:**
  - `PUT /api/vista` sin `Origin` → 403. Con `Origin` → 200 y la `url` empieza por `http://127.0.0.1:8621/vista/`.
  - `GET` de esa url en `buildRunApp` → 200 con las cabeceras exactas de arriba. El cuerpo contiene `forge-sonda` antes del HTML del docente.
  - Token inventado → 404. Token vencido (`ttlMs: 1` y espera de 5 ms) → 404.
  - Con `max: 2`, la tercera vista descarta la primera.
  - `ocupaZonaReservada({x:1100,y:680,w:60,h:30},1280,720)` → `true`; `({x:100,y:100,w:60,h:30},1280,720)` → `false`; `({x:1030,y:600,w:10,h:10},1280,720)` → `false`.
  - `buildHtmlPackage` (Task 3) sobre el mismo HTML no contiene `forge-sonda`.

- [ ] **Step 2: Run** `[ctr] npx vitest run tests/vista.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run** `[ctr] npx vitest run`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: vista previa aislada con sonda`.

### Task 5: Interfaz: elegir cómo crear, formulario, código y vista

**Files:**
- Create: `src/web/NuevoRecurso.tsx`, `src/web/FormularioPlantilla.tsx`, `src/web/VistaHtml.tsx`, `src/web/estadoVista.ts`
- Modify: `src/web/App.tsx`, `src/web/api.ts`, `src/web/EnviarACurso.tsx` (sin PNG para HTML), `src/web/styles.css`
- Test: `tests/estado-vista.test.ts`, `tests/web-api.test.ts`

**Interfaces:**
- Consumes: rutas de Tasks 2–4; `PLANTILLAS` (Task 1); `Editor` sin cambios (texto plano: no se agrega `@codemirror/lang-html`).
- Produces:
  - `api.crearDesdePlantilla(id, titulo, plantilla, valores)`, `api.crearCodigo(id, titulo, tipo, codigo)`, `api.guardarPlantilla(id, plantilla, valores)`, `api.guardarCodigo(id, codigo, pasarACodigo?)`, `api.vista(html)`.
  - `describe()` agrega:
    - `valores_invalidos`: «Revisa el campo «{campo}».»
    - `ya_es_codigo`: «Este recurso ya está en código; edítalo en el editor.»
    - `paquete_invalido`: «El recurso no cumple las reglas de Author:» + lista
    - `cuerpo_invalido`: «Petición inválida.»
  - `estadoVista(eventos: MensajeSonda[], msDesdeCarga: number): { estado: 'cargando' | 'listo' | 'con_errores' | 'sin_respuesta'; errores: string[]; zonaOcupada: string[] }`
    - `sin_respuesta` si pasan 5000 ms sin `listo`.
    - `con_errores` si hay algún `error` o `csp`, o si `zonaOcupada` no está vacía.
    - «Enviar a un curso» solo se activa con `listo`.
- UI:
  - «Nuevo recurso» abre `NuevoRecurso`, con cuatro tarjetas:
    - Diagrama (Mermaid);
    - Péndulo;
    - Preguntas con retroalimentación;
    - Código HTML (en blanco o pegado).
    En todas se piden título e identificador.
  - Proyecto con forma `plantilla`:
    - `FormularioPlantilla` se pinta desde `campos`. `preguntas` usa una lista editable con agregar, quitar y subir/bajar.
    - Botón «Guardar».
    - Botón «Pasar a código», con confirmación: «Después no podrás volver al formulario.»
  - Proyecto con forma `codigo`: `Editor` con el HTML y «Guardar».
  - `VistaHtml`:
    - En cada guardado llama `api.vista(html)`.
    - Muestra `iframe` con `sandbox={AUTHOR_SANDBOX}`, `src=url` y `referrerPolicy="no-referrer"`, a 1280×720 escalado con `transform: scale()` al ancho disponible.
    - Escucha `message` solo si `ev.source === iframe.contentWindow`, `ev.origin === 'null'` y `data.fuente === 'forge-sonda'`.
    - Dibuja el contorno de la zona reservada (casilla «Mostrar zona de Author», activada por defecto).
    - Lista los errores en español.
  - Diagramas: sin cambios (Runtime + PNG).

- [ ] **Step 1: Write the failing tests:**
  - `estadoVista([], 1000)` → `cargando`.
  - `estadoVista([], 5001)` → `sin_respuesta`.
  - `estadoVista([{tipo:'listo',zonaOcupada:[]}], 2500)` → `listo`.
  - `[{tipo:'csp',bloqueado:'https://x',directiva:'connect-src'}, {tipo:'listo',zonaOcupada:[]}]` → `con_errores`, y el error menciona `https://x`.
  - `[{tipo:'listo',zonaOcupada:['Siguiente']}]` → `con_errores`, con `zonaOcupada: ['Siguiente']`.
  - En `web-api`: `api.guardarPlantilla` envía `PUT` con `{plantilla, valores}`; `describe` de `ya_es_codigo` devuelve el texto de arriba.

- [ ] **Step 2: Run** `[ctr] npx vitest run tests/estado-vista.test.ts tests/web-api.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run** `[ctr] npx vitest run`, `[ctr] npm run typecheck`, `[ctr] npm run lint` y `[ctr] npm run build`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: crear con plantillas o código y vista previa como Author`.

### Task 6: Aceptación de punta a punta con plantillas

**Files:**
- Modify: `scripts/acceptance/forge-local-acceptance.ps1`, `docs/acceptance.md`, `README.md` (sección «Crear un recurso»)

- [ ] **Step 1: Extend** el script con dos banderas después de `EXPORT`:
  - **EXPORT_HTML:** crea `preguntas-acept` desde la plantilla `preguntas` (con `defecto` de la API) y lo exporta (sin PNG). Comprueba que `public/actividades/forge-preguntas-acept/forge.json` tenga `tipo: interactivo`.
  - **SANDBOX_HTML:** pega su línea como tercera diapositiva y repite la captura del paso SANDBOX sobre `#/2`. Además verifica que la zona reservada (esquina inferior derecha, 240×64) no tenga píxeles de los botones de la plantilla: la zona de la captura solo puede tener el color de fondo o los controles grises de Author.
- [ ] **Step 2: Run** `powershell -ExecutionPolicy Bypass -File scripts\acceptance\forge-local-acceptance.ps1`. Expected: todas las banderas en `PASS` y `FORGE_LOCAL_VERIFIED=YES`. En Crew44 (sin Windows) se marca `NO_VERIFICADO` y lo corre William en el host.
- [ ] **Step 3: Manual check** en `http://localhost:8620`:
  - Crear «Preguntas», agregar 3 preguntas, ver la vista y enviarla a un curso.
  - Crear «Código HTML», pegar `<script src="https://cdn.jsdelivr.net/npm/x"></script>` y ver el error que nombra la URL.
  - Pasar el péndulo a código y cambiar un color.
- [ ] **Step 4: Commit** `test: aceptación con plantillas y código`. Ejecutar `graphify update .` y `codegraph sync`.
