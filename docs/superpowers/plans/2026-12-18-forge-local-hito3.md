# Forge local · Hito 3 (modo IA) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El docente describe lo que quiere («un juego de arrastrar conceptos al ciclo del agua»). Forge pide a Claude un HTML de un solo archivo que cumpla las reglas del paquete, lo guarda como versión nueva y lo muestra en la vista previa aislada del hito 2. Desde ahí el docente lo acepta, pide cambios o lo edita como código.

**Architecture:**
- El servidor local llama a la API de Anthropic con el SDK oficial `@anthropic-ai/sdk`, usando la clave **del docente**.
- La clave vive en el almacén de credenciales de Windows (`PasswordVault`, a través de PowerShell) y nunca llega a la web, a los archivos del proyecto, a los paquetes ni a los registros.
- Lo generado se trata como código no confiable: pasa por `withPackageCsp` y `validatePackage` antes de guardarse, y por la vista con sonda antes de exportarse (hito 2).
- Si la validación estática falla, se reintenta **una sola vez** enviando los errores al modelo.

**Tech Stack:** igual que el hito 2, más **una dependencia nueva**: `@anthropic-ai/sdk`.

**Spec:** `docs/superpowers/specs/2026-12-17-forge-local-paquetes-design.md` §6.1 (forma IA y sus decisiones), §6 (reglas del paquete) y §11 (instrucciones del modelo y reintento). Base: rama `feat/forge-local-hito2` ya cerrada, más el commit `e9a6d37` de `feat/forge-local-hito1` (borrar e iconografía). Hay que unirlo primero.

## Global Constraints

- Todo lo de los hitos 1 y 2 sigue vigente: guardas `requireLocalHost`/`requireSameOrigin` en cada ruta `/api/*` nueva, `PACKAGE_CSP`, `AUTHOR_SANDBOX`, zona reservada 240×64 y textos en español.
- Modelo: `claude-opus-5-5`, con `thinking: { type: 'adaptive' }` y `output_config.effort: 'high'` explícito (su valor por defecto es `medium`).
  - Usar streaming con `max_tokens: 64000` y `.finalMessage()`.
  - Activar `fallbacks: 'default'` con `betas: ['server-side-fallback-2026-07-01']` en `client.beta.messages.stream`.
  - El modelo se puede cambiar con `FORGE_IA_MODELO`, sin interfaz para eso.
- Formato de salida: structured outputs (`output_config.format` con esquema JSON `{ titulo: string, html: string, notas: string }`). No usar prefill ni `tool_choice` forzado; ambos dan 400 en este modelo.
- Proveedor: solo Anthropic en v1, detrás de la interfaz `GeneradorIA` para poder cambiarlo.
- La clave:
  - Nunca va en la respuesta de ninguna ruta, en `console`/`logger` ni en archivos de la biblioteca.
  - Se pasa a PowerShell por **stdin**, nunca como argumento.
  - El `logger` de Fastify debe redactar `req.body.clave`.
- Qué se envía al proveedor: solo la descripción del docente, el HTML vigente (si pide cambios) y las instrucciones de Forge. Nunca datos de estudiantes (Forge no tiene ninguno) ni rutas del disco.
- Sin clave configurada: el modo IA aparece desactivado, con instrucciones para configurarla. Plantillas y código funcionan igual.
- Pruebas: **ninguna prueba llama a la API real.** `GeneradorIA` y `AlmacenClave` se inyectan con dobles en memoria.

## Review Focus

1. **Clave filtrada:** la clave aparece en una respuesta, un registro, `proyecto.json`, una versión o un paquete. Esperado: nunca. Lo prueba la Task 1 (redacción del logger y `GET /api/ia/estado` sin clave) y la Task 3 (buscar la clave en todos los archivos escritos tras una generación).
2. **El modelo devuelve código que carga de internet o rompe la CSP** (`<script src="https://cdn…">`, otra `<meta http-equiv>`). Esperado: un reintento con los errores; si vuelve a fallar, 422 `ia_invalido` con los errores en español y sin versión nueva. Lo prueba la Task 3 con un doble que falla dos veces y otro que falla una vez y luego acierta.
3. **Fallos de la API:** clave inválida (401), sin crédito (400 «credit balance»), límite de uso (429), caída (5xx o sin red), rechazo (`stop_reason: 'refusal'`) o corte (`stop_reason: 'max_tokens'`). Esperado: mensaje en español que dice qué hacer, sin versión nueva y sin cuelgue. Lo prueba la Task 2, una prueba por caso, con `mapearErrorIA`.
4. **El docente cancela o cierra la pestaña a mitad de una generación de 1 a 3 min.** Esperado: el servidor aborta la llamada (`AbortSignal`) y no guarda nada. Lo prueba la Task 3, con un doble que espera la señal.
5. **Pedir cambios a un proyecto creado con plantilla.** Esperado: la versión nueva queda como `ia` y el proyecto deja de regenerarse desde el formulario. Se avisa igual que en «Pasar a código». Lo prueba la Task 3 (409 `ya_es_codigo` al volver a guardar con plantilla).

---

### Task 1: Clave del docente en el almacén de Windows

**Files:**
- Create: `src/server/ia/clave.ts`, `src/server/routes/ia.ts`
- Modify: `src/server/app.ts` (`Deps` + registrar rutas; redacción del logger), `src/server/main.ts`
- Test: `tests/ia-clave.test.ts`

**Interfaces:**
- Produces:
  - `type AlmacenClave = { leer(): Promise<string | null>; guardar(clave: string): Promise<void>; borrar(): Promise<void> }`.
  - `almacenWindows(): AlmacenClave`: usa `powershell.exe -NoProfile -NonInteractive -Command -` con `Windows.Security.Credentials.PasswordVault`, recurso `WillEdTech Forge`, usuario `anthropic`. Al guardar, la clave entra por stdin.
  - `almacenMemoria(inicial?: string): AlmacenClave` (pruebas, y en sistemas que no son Windows, con aviso en el registro).
  - `ClaveBody = z.object({ clave: z.string().regex(/^sk-ant-[A-Za-z0-9_-]{20,200}$/) }).strict()`.
  - Rutas:
    - `GET /api/ia/estado` → `{ configurada: boolean, modelo: string }`.
    - `PUT /api/ia/clave` → 204.
    - `DELETE /api/ia/clave` → 204.
  - `Deps` gana `clave?: AlmacenClave` y `generador?: GeneradorIA` (Task 2).

- [ ] **Step 1: Write the failing tests:**
  - `GET /api/ia/estado` con almacén vacío → `{ configurada: false }`.
  - `PUT` con una clave válida → 204, y luego `estado` da `configurada: true`. El cuerpo de `estado` no contiene la clave.
  - `PUT` sin `Origin` → 403. Clave con formato inválido → 400 `cuerpo_invalido`.
  - `DELETE` → 204, y luego `configurada: false`.
  - Con un logger que escribe en memoria (`pino` destino en un arreglo), tras el `PUT` ningún registro contiene la clave.
- [ ] **Step 2: Run** `[ctr] npx vitest run tests/ia-clave.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Redactar con `logger: { redact: ['req.body.clave'] }`. Fastify no registra cuerpos por defecto; la redacción protege si alguien activa ese registro.
- [ ] **Step 4: Run.** Expected: PASS. En el host Windows, prueba manual `node -e` que guarda, lee y borra la clave de verdad (marcar `NO_VERIFICADO` en Crew44).
- [ ] **Step 5: Commit** `feat: clave de IA del docente en el almacén de Windows`.

### Task 2: Generador con Claude

**Files:**
- Create: `src/server/ia/generador.ts`, `src/server/ia/instrucciones.ts`, `src/server/ia/errores.ts`
- Modify: `package.json` (`@anthropic-ai/sdk`), `THIRD_PARTY_NOTICES.md`
- Test: `tests/ia-generador.test.ts`

**Interfaces:**
- Produces:
  - `type PedidoIA = { descripcion: string; tipo: 'interactivo' | 'simulacion'; actual?: string; erroresPrevios?: string[] }`. `descripcion` va de 1 a 4000 caracteres.
  - `type ResultadoIA = { titulo: string; html: string; notas: string; modelo: string }`.
  - `type GeneradorIA = (p: PedidoIA, clave: string, signal: AbortSignal) => Promise<ResultadoIA>`.
  - `generadorClaude(modelo = process.env.FORGE_IA_MODELO ?? 'claude-opus-5-5'): GeneradorIA`:
    - Llama a `new Anthropic({ apiKey: clave })` y `client.beta.messages.stream({...}, { signal }).finalMessage()` con los parámetros de Global Constraints.
    - Comprueba `stop_reason` antes de leer el contenido y parsea el texto JSON con zod.
  - `INSTRUCCIONES: string` (sistema, estable, para que la caché funcione). Reglas:
    - un solo `<!doctype html>` en español;
    - sin URLs externas, `fetch`, `XMLHttpRequest`, `WebSocket`, `localStorage`, `sessionStorage`, cookies ni `<form action>`;
    - lienzo de 1280×720 y botones de 44 px con foco visible;
    - sin animaciones automáticas si `prefers-reduced-motion: reduce`;
    - nada interactivo en los 240×64 px de abajo a la derecha;
    - tema claro y oscuro con `prefers-color-scheme`;
    - sin marca de Forge.
  - `mapearErrorIA(e: unknown, stop?: string): CodedError` con códigos:
    - `ia_clave_invalida` (401);
    - `ia_sin_credito` (400 con «credit balance»);
    - `ia_limite` (429);
    - `ia_no_disponible` (5xx o sin conexión);
    - `ia_rechazo` (`refusal`);
    - `ia_corte` (`max_tokens`);
    - `ia_cancelada` (abort).
    Usa las clases tipadas del SDK (`Anthropic.AuthenticationError`, etc.), nunca compara texto, salvo «credit balance» para distinguir el 400 de crédito.

- [ ] **Step 1: Write the failing tests:**
  - Un `fetch` falso inyectado en el SDK (opción `fetch` del cliente) devuelve un stream con el JSON `{titulo, html, notas}` → `ResultadoIA` correcto. La petición enviada lleva `model: 'claude-opus-5-5'`, `effort: 'high'`, `fallbacks: 'default'` y la cabecera beta, y el `system` es igual a `INSTRUCCIONES`.
  - Con `actual` y `erroresPrevios`, el mensaje del usuario los incluye. Sin ellos, no.
  - Una prueba por cada caso de `mapearErrorIA` (Review Focus 3).
  - Un abort durante el stream → `ia_cancelada`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `[ctr] npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: generador de recursos con Claude`.

### Task 3: Crear y pedir cambios con IA

**Files:**
- Modify: `src/server/library/library.ts` (`Origen` gana `{ forma: 'ia'; descripcion: string; modelo: string }`; `ya_es_codigo` también cubre `ia`), `src/server/routes/ia.ts`, `src/shared/api.ts`
- Test: `tests/ia-rutas.test.ts`

**Interfaces:**
- Consumes: `GeneradorIA`, `AlmacenClave`, `withPackageCsp`, `validatePackage`, `buildHtmlPackage`, `Library`.
- Produces:
  - `POST /api/ia/crear { id, titulo, tipo, descripcion }` → 201 `ProyectoDetalleDto` (versión 1, `forma: 'ia'`).
  - `POST /api/proyectos/:id/ia { descripcion }` → 200 `VersionDto`. Envía la fuente vigente como `actual`.
  - Flujo común:
    1. Sin clave: 409 `ia_sin_clave`.
    2. Llamar al generador.
    3. Validar con `validatePackage(buildHtmlPackage(...))`.
    4. Si falla, un reintento con `erroresPrevios`.
    5. Si vuelve a fallar: 422 `{ error: 'ia_invalido', errores }`.
    6. Solo si valida, guardar la versión.
  - La señal se aborta con `req.raw.on('close')` si la respuesta no ha salido.
  - Timeout de la ruta: 5 min, que se devuelve como `ia_no_disponible`.

- [ ] **Step 1: Write the failing tests** (generador falso):
  - Crear → 201, versión 1 con `origen.forma === 'ia'` y `descripcion` guardada.
  - Pedir cambios: el generador recibe `actual` igual a la fuente previa y queda la versión 2.
  - Falla una vez y luego acierta → el generador se llama 2 veces y la segunda llamada trae `erroresPrevios`.
  - Falla dos veces → 422 `ia_invalido` y no hay versión nueva en disco.
  - Sin clave → 409 `ia_sin_clave` y el generador no se llama.
  - Cancelar: un generador que espera la señal y una petición abortada → no se guarda versión y la señal quedó abortada.
  - Tras una generación, ningún archivo bajo la biblioteca contiene la clave.
  - Proyecto de plantilla tras `ia` → `PUT {plantilla, valores}` da 409 `ya_es_codigo`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: crear y pedir cambios con IA`.

### Task 4: Interfaz del modo IA

**Files:**
- Create: `src/web/ConfigurarIA.tsx`, `src/web/PedirIA.tsx`
- Modify: `src/web/NuevoRecurso.tsx` (quinta tarjeta «Pedírselo a la IA»), `src/web/App.tsx`, `src/web/api.ts`, `src/web/styles.css`
- Test: `tests/web-api.test.ts`

**Interfaces:**
- Produces:
  - `api.iaEstado()`, `api.iaGuardarClave(clave)`, `api.iaBorrarClave()`, `api.iaCrear(id, titulo, tipo, descripcion, signal)`, `api.iaCambios(id, descripcion, signal)`.
  - `describe()` agrega:
    - `ia_sin_clave`: «Configura tu clave de Anthropic para usar la IA.»
    - `ia_clave_invalida`: «La clave no es válida. Revísala en Configurar IA.»
    - `ia_sin_credito`: «Tu cuenta de Anthropic no tiene crédito disponible.»
    - `ia_limite`: «Demasiadas peticiones seguidas. Espera un minuto.»
    - `ia_no_disponible`: «El servicio de IA no responde. Inténtalo más tarde.»
    - `ia_rechazo`: «La IA no quiso generar esto. Reformula la descripción.»
    - `ia_corte`: «El recurso salió demasiado largo. Pide algo más sencillo.»
    - `ia_invalido`: «La IA generó código que no cumple las reglas de Author:» + lista
    - `ia_cancelada`: «Generación cancelada.»
- UI:
  - `ConfigurarIA`, en el encabezado (botón «IA»):
    - estado configurado o no;
    - campo de clave tipo `password` con `autocomplete="off"`;
    - Guardar y Quitar clave;
    - enlace a `https://platform.claude.com/` para crear la clave;
    - aviso fijo: «Tu descripción y el código del recurso se envían a Anthropic para generar el resultado. No escribas datos de estudiantes.»
  - `PedirIA`:
    - área de texto (máximo 4000) y botón «Generar»;
    - mientras genera: «Generando… puede tardar 1 a 3 minutos», un botón «Cancelar» (`AbortController`) y los demás controles desactivados;
    - al terminar, el resultado entra en la `VistaHtml` del hito 2, que ya bloquea «Enviar» si la sonda falla.
  - En proyectos `codigo`/`ia`, un panel «Pedir cambios a la IA» encima del editor.
  - En proyectos `plantilla`, la misma confirmación de «Pasar a código».
  - Sin clave, la tarjeta y el panel aparecen desactivados, con un enlace a Configurar IA.

- [ ] **Step 1: Write the failing tests:** en `web-api`, `iaCrear` hace un `POST` con el cuerpo esperado y pasa `signal`; `describe` de cada código `ia_*` devuelve su texto.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `vitest`, `typecheck`, `lint` y `build`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: interfaz del modo IA`.

### Task 5: Aceptación y documentos

**Files:**
- Modify: `scripts/acceptance/forge-local-acceptance.ps1`, `docs/acceptance.md`, `README.md` («Usar la IA»), `docs/adr/` (ADR 0005: proveedor de IA y manejo de la clave)

- [ ] **Step 1:** Agregar la bandera **IA_SIN_CLAVE** al script: sin clave, `GET /api/ia/estado` da `configurada:false` y `POST /api/ia/crear` da 409. No gasta dinero y corre siempre.
- [ ] **Step 2:** Agregar **IA_REAL**, opcional, solo con `-ConIA`:
  - Usa la clave ya guardada en el almacén.
  - Crea «Clasifica animales vertebrados e invertebrados», lo exporta al curso de prueba y captura la diapositiva igual que SANDBOX_HTML.
  - Solo la corre William en su PC: cuesta una llamada al modelo.
- [ ] **Step 3: Run** el script sin `-ConIA`. Expected: todo `PASS`. En Crew44: `NO_VERIFICADO`.
- [ ] **Step 4: Commit** `test: aceptación del modo IA`. Ejecutar `graphify update .` y `codegraph sync`.
