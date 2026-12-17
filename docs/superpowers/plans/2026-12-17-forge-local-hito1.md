# Forge local · Hito 1 (biblioteca + exportación a Author) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Forge corre en el PC del docente sin Docker ni base de datos, guarda diagramas Mermaid en una biblioteca de archivos y los envía a un curso de Author como paquete `forge-paquete-v1` validado.

**Architecture:** Se elimina todo el servidor multi-tenant de L1 (queda en la etiqueta `l1-servidor`). Un proceso Node local sirve la app en `http://localhost:8620` y el motor aislado en `http://127.0.0.1:8621/runtime/`, ambos escuchando solo en `127.0.0.1`. La API lee y escribe archivos: biblioteca en Documentos y paquetes en `<curso>/public/actividades/forge-<id>/`. El paquete de un diagrama es un `index.html` estático con las imágenes claro/oscuro incrustadas como `data:`.

**Tech Stack:** Node ≥20.19 en ejecución, Fastify 5, @fastify/helmet, @fastify/static, Zod 4, React 19, Vite 8, Mermaid 12, CodeMirror 6 y Vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-forge-local-paquetes-design.md` (§6, §7, §8 y §10). Este plan cubre el **hito 1**. Los hitos 2 (plantillas y código), 3 (IA), la distribución (`Instalar`/`Actualizar Forge.cmd`, Node incluido o no) y el botón de Author llevan cada uno su propio plan.

## Global Constraints

- `engines.node`: `">=20.19.0"`. Las herramientas de compilación y prueba pueden pedir más (Node 24 en contenedor), pero `dist/` debe arrancar en Node 20.19.
- Puertos: app `8620`, motor `8621`. Nunca `8600` ni `8610` (son de Author). Escuchar solo en `127.0.0.1`.
- Orígenes: `APP_ORIGIN=http://localhost:8620`, `RUN_ORIGIN=http://127.0.0.1:8621`.
- Biblioteca: carpeta Documentos real del usuario + `WillEdTech Forge`. En Windows se lee con `[Environment]::GetFolderPath('MyDocuments')`, porque OneDrive la redirige. Se puede cambiar con la variable `FORGE_BIBLIOTECA`.
- `id` de proyecto y de paquete: `^[a-z0-9]+(-[a-z0-9]+)*$`, máximo 60 caracteres.
- Contrato: `"contrato": "forge-paquete-v1"`. Carpeta en el curso: `public/actividades/forge-<id>/`. Respaldo previo: `<curso>/respaldos/forge-<id>-v<n>/`.
- CSP de todo `index.html` exportado, copiada tal cual de la spec: `default-src 'self' 'unsafe-inline' data: blob:; connect-src 'none'`.
- Paquete ≤ 20 MB.
- Línea para Author, copiada tal cual de la spec:
  `<!-- .slide: class="oc-demo oc-l-web" data-background-iframe="{{BASE_URL}}actividades/forge-<id>/index.html" data-background-interactive -->`
- Rutas siempre con `path`/`os`; nunca `%VAR%` en el código.
- Textos de interfaz en español. Secretos: este hito no tiene ninguno.
- Pruebas y compilación corren en contenedor, porque los `node_modules` del repo son de Linux:
  `docker run --rm -v "${PWD}:/app" -w /app node:24-bookworm-slim <comando>`. Abajo esto se abrevia **[ctr]**.

## Review Focus

1. **Otra página web del navegador llama a la API local** (CSRF o *DNS rebinding*). Esperado: 403 si `Host` no es `localhost:8620`/`127.0.0.1:8620` y, en métodos que escriben, si `Origin` no es exactamente `APP_ORIGIN`. Prueba en Task 2.
2. **La ruta del curso no es un curso de Author o intenta salirse** (`..`, ruta relativa, carpeta sin `openclass.config.json`). Esperado: 400 `curso_invalido` y ningún archivo escrito. Prueba en Task 4.
3. **Se vuelve a exportar el mismo recurso.** Esperado: la versión anterior queda en `respaldos/forge-<id>-v<n>/` y la nueva aparece completa. Nunca debe quedar una carpeta a medio escribir. Prueba en Task 4.
4. **Dos pestañas guardan el mismo proyecto a la vez.** Esperado: dos versiones distintas (n y n+1) y ninguna sobrescrita. Prueba en Task 1.
5. **El curso exportado debe seguir pasando la verificación de Author** (`npm run test:estructura`) y debe mostrar el diagrama dentro del iframe aislado. La CSP con `'self'` en origen opaco es el punto a vigilar. Verificación en Task 6.

---

### Task 1: Biblioteca de proyectos en archivos

**Files:**
- Create: `src/server/library/library.ts`, `src/server/library/paths.ts`
- Test: `tests/library.test.ts`

**Interfaces:**
- Produces:
  - `type Proyecto = { id: string; titulo: string; tipo: 'diagrama'; creado: string; version: number }`
  - `type Version = { n: number; creado: string; origen: { forma: 'mermaid' }; fuente: string }`
  - `createLibrary(root: string): Library`
  - `Library = { list(): Promise<Proyecto[]>; create(id: string, titulo: string, fuente: string): Promise<Proyecto>; get(id: string): Promise<{ proyecto: Proyecto; ultima: Version }>; save(id: string, fuente: string): Promise<Version>; getVersion(id: string, n: number): Promise<Version> }`
  - `resolveLibraryRoot(env: NodeJS.ProcessEnv): string` en `paths.ts`
  - `class LibraryError extends Error { code: 'id_invalido' | 'ya_existe' | 'no_existe' | 'fuente_grande' }`
- Formato en disco: `<root>/<id>/proyecto.json` y `<root>/<id>/versiones/<n>.json`.

- [ ] **Step 1: Write the failing tests** in `tests/library.test.ts`. Usar una carpeta temporal de `fs.mkdtemp`.
  - `create('pendulo','Péndulo','graph TD;A-->B')` devuelve `version: 1`. `get` devuelve `ultima.fuente === 'graph TD;A-->B'`.
  - `create` con `'../x'`, `'A'`, `''` y 61 caracteres rechaza con `code === 'id_invalido'`. Ninguno crea carpetas fuera de `root`.
  - `create` del mismo id dos veces: la segunda rechaza con `'ya_existe'`.
  - `save` con la misma fuente que la última devuelve la misma `n`. Con fuente distinta devuelve `n + 1`.
  - `await Promise.all([save(id,'a'), save(id,'b')])` deja versiones `{2,3}` en disco con fuentes distintas.
  - `save` con fuente > `MAX_SOURCE` (de `src/runtime/protocol.ts`) rechaza con `'fuente_grande'`.
  - `list()` ignora carpetas sin `proyecto.json` válido y no lanza error.
  - `resolveLibraryRoot({ FORGE_BIBLIOTECA: 'C:/x' })` devuelve `'C:/x'`.

- [ ] **Step 2: Run** `[ctr] npx vitest run tests/library.test.ts`. Expected: FAIL (módulo no existe).

- [ ] **Step 3: Implement** `library.ts` y `paths.ts`.
  - Validar `id` con zod.
  - Numerar versiones creando `<n>.json` con `fs.writeFile(..., { flag: 'wx' })` y reintentando `n+1` ante `EEXIST`. Así dos guardados no se pisan.
  - Escribir `proyecto.json` en un `.tmp` y luego `rename`.
  - `resolveLibraryRoot`:
    - usa `FORGE_BIBLIOTECA` si existe;
    - en `win32` usa `execFileSync('powershell', ['-NoProfile','-Command',"[Environment]::GetFolderPath('MyDocuments')"])`;
    - si no, usa `os.homedir()/Documents`;
    - en todos los casos agrega `WillEdTech Forge`.

- [ ] **Step 4: Run** `[ctr] npx vitest run tests/library.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: biblioteca local de proyectos en archivos`.

### Task 2: Servidor local (quitar L1) con guardas de Host y Origin

**Files:**
- Delete:
  - `migrations/`, `deploy/`, `Dockerfile`, `.dockerignore`, `scripts/acceptance/`
  - `src/server/db/`, `src/server/modules/{auth,tenants,resources,publish,blob}/`
  - `tests/{api,concurrency.pg,hardening,migrations,rls}.test.ts`, `tests/helpers/{pglite,privileges,roles}.ts`
- Modify:
  - `src/server/app.ts`: reescribir `buildApp`/`buildRunApp`; quitar `redactToken`, rate-limit y publicación.
  - `src/server/config.ts`: solo puertos, orígenes y raíz de biblioteca.
  - `src/server/main.ts`
  - `src/shared/api.ts`: DTOs nuevos.
  - `package.json`: quitar `better-auth`, `pg`, `drizzle-orm`, `@fastify/rate-limit`, `@types/pg` y `@electric-sql/pglite`; `engines` según Global Constraints; quitar el script `migrate`.
  - `eslint.config.js`: quitar la regla de `pg`.
  - `.env.example`, `README.md`: modo local.
- Create: `src/server/guards.ts`, `src/server/routes/library.ts`
- Test: `tests/server.test.ts`. Se conservan `tests/png.test.ts` y `tests/runtime-protocol.test.ts`.

**Interfaces:**
- Consumes: `createLibrary`, `LibraryError` (Task 1).
- Produces:
  - `buildApp(d: { library: Library; config: LocalConfig }): Promise<FastifyInstance>` (Task 4 agrega `cursos: CourseStore`)
  - `buildRunApp(d: { config: LocalConfig }): Promise<FastifyInstance>`
  - `type LocalConfig = { appOrigin: string; runOrigin: string; appPort: number; runPort: number; libraryRoot: string; webDir?: string; runtimeDir?: string }`
  - `requireLocalHost(allowed: string[])` y `requireSameOrigin(appOrigin: string)` en `guards.ts` (este último se mueve desde `modules/auth/session.ts` sin cambios).
  - Rutas JSON:
    - `GET /api/health` → `{ ok: true }` (sin guarda de Origin; sí de Host)
    - `GET /api/meta` → `{ runOrigin }`
    - `GET /api/proyectos` → `{ proyectos: Proyecto[] }`
    - `POST /api/proyectos {id,titulo,fuente}` → 201 `Proyecto`
    - `GET /api/proyectos/:id` → `{ proyecto, ultima }`
    - `PUT /api/proyectos/:id {fuente}` → `Version`
  - Errores de `LibraryError` → 400 (`id_invalido`, `fuente_grande`), 409 (`ya_existe`), 404 (`no_existe`).

- [ ] **Step 1: Write the failing tests** in `tests/server.test.ts` (con `app.inject`):
  - `GET /api/proyectos` con `host: 'localhost:8620'` → 200.
  - `host: 'evil.test:8620'` → 403.
  - `host: '127.0.0.1:8620'` → 200.
  - `POST /api/proyectos` sin `origin` → 403.
  - `POST` con `origin: 'http://evil.test'` → 403.
  - `POST` con `origin: 'http://localhost:8620'` → 201.
  - Repetir el mismo `POST` → 409 `{ error: 'ya_existe' }`.
  - Toda respuesta `/api/*` trae `cache-control: no-store`.
  - `buildRunApp`: `GET /runtime/x` → 404; `GET /p/abc/` → 404.
  - `GET /` de la app conserva la CSP de `appCsp` con `frame-src http://127.0.0.1:8621`.

- [ ] **Step 2: Run** `[ctr] npx vitest run tests/server.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Borrar lo listado.
  - `config.ts` lee `FORGE_APP_PORT` (por defecto 8620) y `FORGE_RUN_PORT` (8621), y arma los orígenes de Global Constraints.
  - `main.ts` escucha en `127.0.0.1`. Si un puerto está ocupado (`EADDRINUSE`), imprime `Forge ya está abierto en http://localhost:8620` y sale con código 0.
  - `buildRunApp` solo sirve `/runtime/` con las mismas cabeceras de hoy.
  - Regenerar `package-lock.json` con `[ctr] npm install`.

- [ ] **Step 4: Run** `[ctr] npx vitest run`, `[ctr] npm run typecheck` y `[ctr] npm run lint`. Expected: todo PASS y sin referencias a `pg`/`better-auth` (`rg -n "better-auth|from 'pg'" src tests` no devuelve nada).

- [ ] **Step 5: Commit** `refactor!: Forge local sin servidor multi-tenant (L1 en etiqueta l1-servidor)`.

### Task 3: Paquete y validador `forge-paquete-v1`

**Files:**
- Create: `src/server/package/manifest.ts`, `src/server/package/validate.ts`, `src/server/package/diagram.ts`
- Test: `tests/package.test.ts`

**Interfaces:**
- Consumes: `validatePng(buf): Promise<PngInfo>` (`src/server/modules/png/validate.ts`, se conserva).
- Produces:
  - `Manifest` (zod) con los campos de la spec §6. `contrato` es literal `'forge-paquete-v1'`. `tipo` es enum de la taxonomía (`recurso|diagrama|arquitectura|simulacion|interactivo|animacion|video|imagen|codigo|paquete`). `version` es entero ≥ 1. `requisitos.red` y `requisitos.almacenamiento` son literal `false`.
  - `type PackageFiles = Map<string, Buffer>` (ruta relativa con `/` → contenido).
  - `validatePackage(files: PackageFiles): { ok: true; manifest: Manifest } | { ok: false; errores: string[] }`
  - `buildDiagramPackage(p: { id: string; titulo: string; descripcion: string; version: number; claro: Buffer; oscuro: Buffer; exportado: string }): Promise<PackageFiles>`

- [ ] **Step 1: Write the failing tests:**
  - `buildDiagramPackage` con dos PNG de `tests/helpers/png.ts` produce `forge.json` e `index.html`, y `validatePackage` → `ok: true`.
  - El `index.html` producido contiene la CSP de Global Constraints, `data:image/png;base64,` dos veces, `prefers-color-scheme: dark`, `alt="<descripcion>"` (escapado) y ningún `<script`.
  - `validatePackage` devuelve `ok: false` con un error que nombre la causa en cada uno de estos casos:
    - falta `forge.json`;
    - `contrato: 'forge-paquete-v0'`;
    - `entrada` apunta a un archivo inexistente;
    - una ruta con `..` o que empiece en `/`;
    - `index.html` con `src="https://x"`, `href="//x"` o `url(http://x)`;
    - `index.html` con alguno de estos usos: `localStorage`, `sessionStorage`, `indexedDB`, `document.cookie`, `window.parent`, `window.top`, `window.open(`;
    - `index.html` sin la CSP;
    - total > 20 MB.
  - `buildDiagramPackage` con un PNG inválido rechaza (lo propaga `validatePng`).

- [ ] **Step 2: Run** `[ctr] npx vitest run tests/package.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Las comprobaciones estáticas son expresiones regulares sobre todo archivo `.html`, `.js` o `.css`.
  - `index.html` del diagrama: `<picture>` con `<source media="(prefers-color-scheme: dark)" srcset="data:…">` + `<img src="data:…" alt="…">`, centrado y ajustado a 1280×720 con `object-fit: contain`. Sin cabecera de Forge (marca §14).
  - El paquete de diagrama no lleva `miniatura.png` en este hito.
  - Comentario de código: `shortcut: comprobación estática por regex; la carga de prueba en sandbox y la zona reservada llegan en el hito 2 con el código del docente`.

- [ ] **Step 4: Run** `[ctr] npx vitest run tests/package.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: paquete forge-paquete-v1 y validador`.

### Task 4: Enviar a un curso de Author

**Files:**
- Create: `src/server/courses/courses.ts`, `src/server/routes/export.ts`
- Modify: `src/server/app.ts` (registrar rutas), `src/shared/api.ts`
- Test: `tests/export.test.ts`

**Interfaces:**
- Consumes: `Library` (Task 1), `buildDiagramPackage`, `validatePackage` (Task 3), guardas (Task 2).
- Produces:
  - `type CourseStore = { recientes(): Promise<string[]>; recordar(ruta: string): Promise<void>; buscar(): Promise<{ ruta: string; nombre: string }[]> }`, guardado en `<biblioteca>/config.json` como `{ cursosRecientes: string[], raicesCursos: string[] }`.
    - `raicesCursos` vale por defecto `['D:\\OpenClass\\Cursos']` si existe; si no, `[]`.
    - `buscar()` lista los hijos directos de cada raíz que tienen `openclass.config.json`.
  - `checkCourse(ruta: string): Promise<string>` devuelve la ruta real (`fs.realpath`) o lanza `curso_invalido`. Para aceptarla exige `path.isAbsolute`, `openclass.config.json` y la carpeta `public/`.
  - `writePackage(curso: string, id: string, files: PackageFiles): Promise<{ carpeta: string; respaldo?: string }>`
  - Ruta `POST /api/proyectos/:id/exportar { curso: string, descripcion: string, claro: base64, oscuro: base64 }` → `{ carpeta, respaldo?, version, linea }`, donde `linea` es la línea de Global Constraints con el `id`.
  - Ruta `GET /api/cursos` → `{ recientes, encontrados }`.

- [ ] **Step 1: Write the failing tests.** Usar un curso falso en una carpeta temporal con `openclass.config.json` y `public/`.
  - La exportación crea `public/actividades/forge-pendulo/{forge.json,index.html}` con `version` igual a la del proyecto. La respuesta trae `linea` exacta.
  - Una segunda exportación tras `save` mueve la anterior a `respaldos/forge-pendulo-v1/` y deja `forge.json.version === 2`.
  - `curso: 'relativo/x'`, una carpeta sin `openclass.config.json` y `'<curso>/../otro'` → 400 `{ error: 'curso_invalido' }`. Nada escrito en `public/actividades`.
  - Un PNG inválido → 400 y nada escrito.
  - Tras exportar, `GET /api/cursos` incluye la ruta en `recientes`.
  - Cuando el `rename` final falla (simulado: crear antes un archivo con el nombre destino del respaldo), la carpeta anterior sigue intacta. Una carpeta `.tmp` es aceptable.

- [ ] **Step 2: Run** `[ctr] npx vitest run tests/export.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Escribir en `public/actividades/.forge-<id>-<aleatorio>.tmp/`.
  - Validar con `validatePackage`.
  - Mover la existente a `respaldos/forge-<id>-v<n>/`. Si ese nombre ya existe, agregar el sufijo `-2`, `-3`.
  - Hacer `rename` del temporal al destino.
  - Ante cualquier error, borrar solo el `.tmp` propio.

- [ ] **Step 4: Run** `[ctr] npx vitest run`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: enviar paquete a un curso de Author con respaldo`.

### Task 5: Interfaz local (biblioteca, editor, enviar a curso)

**Files:**
- Modify: `src/web/App.tsx` (quitar `Auth`, espacios y publicación), `src/web/api.ts` (cliente nuevo; quitar `signIn`/`signUp`/`publish`/`revoke`), `src/web/styles.css` si hace falta
- Create: `src/web/EnviarACurso.tsx`
- Test: `tests/web-api.test.ts` (cliente `api.ts` con `fetch` simulado)

**Interfaces:**
- Consumes: rutas de Tasks 2 y 4; `Runtime.png(source, theme)` y `Editor` sin cambios.
- Produces:
  - `api.proyectos()`, `api.crear(id,titulo,fuente)`, `api.proyecto(id)`, `api.guardar(id,fuente)`, `api.cursos()` y `api.exportar(id, body)`, todos con `credentials: 'same-origin'`.
  - Los errores pasan a español con `describe()`. Mensajes nuevos:
    - `curso_invalido`: «Esa carpeta no es un curso de Author (falta openclass.config.json).»
    - `id_invalido`: «Usa solo minúsculas, números y guiones.»
    - `ya_existe`: «Ya hay un recurso con ese identificador.»

- [ ] **Step 1: Write the failing test** `tests/web-api.test.ts`:
  - `api.exportar` envía `POST` a `/api/proyectos/pendulo/exportar` con JSON.
  - Ante `{ error: 'curso_invalido' }` con 400, `describe(err)` devuelve el texto de arriba.

- [ ] **Step 2: Run** `[ctr] npx vitest run tests/web-api.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement the UI.**
  - Barra lateral: lista de proyectos y formulario «Nuevo diagrama» (título + identificador).
  - Principal: editor, vista previa (`Runtime`), botón «Guardar» y botón «Enviar a un curso».
  - `EnviarACurso` es un `<dialog>`:
    - selector con recientes y encontrados;
    - campo para pegar la ruta;
    - campo «Descripción para lectores de pantalla» (obligatorio);
    - botón «Enviar».
  - Al terminar muestra la `linea` en un `<code>`, un botón «Copiar» (`navigator.clipboard.writeText`) y el texto «Pégala en la semana de Author donde quieras la diapositiva.». Si hubo respaldo, muestra la ruta del respaldo.
  - «Enviar» se desactiva mientras el motor tenga error (`renderErr`), como hoy «Publicar».

- [ ] **Step 4: Run** `[ctr] npx vitest run`, `[ctr] npm run typecheck`, `[ctr] npm run lint` y `[ctr] npm run build`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: interfaz local con enviar a curso`.

### Task 6: Arranque sin Docker y aceptación de punta a punta

**Files:**
- Create: `Iniciar Forge.cmd`, `scripts/acceptance/forge-local-acceptance.ps1`
- Modify: `docs/acceptance.md`, `README.md`
- Create: `docs/adr/0004-l1-servidor-congelado.md` (corto: L1 en `l1-servidor`, motivo y cómo recuperarlo)

**Interfaces:**
- Consumes: `dist/` de Task 5.

- [ ] **Step 1: Write** `Iniciar Forge.cmd`.
  - Comprueba `node` ≥ 20.19. Si falta o es más viejo, muestra el mismo texto que Author («Instale Node.js 22 o superior desde https://nodejs.org») y pausa.
  - Comprueba que exista `dist\server\server\main.js`. Si falta, indica `npm run build` (la distribución llega en otro plan).
  - Arranca `node dist\server\server\main.js` en segundo plano y abre `http://localhost:8620`.
  - Si el servidor ya corre, solo abre el navegador (ver Task 2, `EADDRINUSE`).

- [ ] **Step 2: Write** `forge-local-acceptance.ps1`. Imprime una bandera por paso (`PASO=PASS|FAIL`), con el estilo del script de L1:
  1. `[ctr] npm ci`, typecheck, lint, test y build.
  2. **NODE20:** `docker run --rm -v "${PWD}:/app" -w /app -e FORGE_BIBLIOTECA=/tmp/b node:20.19-bookworm-slim node dist/server/server/main.js`, en segundo plano dentro del contenedor, y luego `node -e "fetch('http://127.0.0.1:8620/api/health',{headers:{host:'localhost:8620'}}).then(r=>process.exit(r.ok?0:1))"` en el mismo contenedor → código 0.
  3. **CURSO:** crea un curso desechable con `node "<author>\bin\create-openclass-uniminuto-revealjs.mjs" <tmp>\curso --name "Aceptación Forge" --weeks 1 --install`. Usa `-Author` como parámetro, por defecto `D:\Aplicaciones NO BORRAR\willedtech-author`.
  4. **EXPORT:** arranca Forge en el host con `FORGE_BIBLIOTECA=<tmp>\bib`. Crea el proyecto y exporta vía API con `Origin: http://localhost:8620` y dos PNG válidos. Comprueba `public/actividades/forge-acept/forge.json`.
  5. **AUTHOR_ESTRUCTURA:** pega la `linea` en `semanas/*_semana1.md` y ejecuta `npm run test:estructura` en el curso → código 0.
  6. **SANDBOX:** sirve el curso (`npm run dev` en segundo plano, puerto 8600 libre). Captura con Chrome headless `--screenshot --window-size=1280,720` la diapositiva de la línea pegada (`http://localhost:8600/semanas/<semana>/#/1`). PASS si la zona central del PNG tiene más de un color (el diagrama se ve dentro del iframe aislado de Author).
     - Si falla por la CSP `'self'` en origen opaco: documentarlo en la ficha de memoria. Cambiar la CSP del paquete **y** de la spec a `default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'`, y repetir.
  7. Limpieza: detiene solo los procesos que inició y borra `<tmp>`.

- [ ] **Step 3: Run** `powershell -ExecutionPolicy Bypass -File scripts\acceptance\forge-local-acceptance.ps1`. Expected: todas las banderas en `PASS`.

- [ ] **Step 4: Manual check.**
  - Doble clic en `Iniciar Forge.cmd` abre la app.
  - Crear un diagrama, enviarlo a un curso y pegar la línea.
  - El diagrama se ve en `http://localhost:8600` en modo claro y oscuro.

- [ ] **Step 5: Commit** `feat: arranque local y aceptación de punta a punta`. Actualizar los índices (`graphify update .`, `codegraph sync`).
