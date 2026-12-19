# Graph Report - willedtech-forge  (2026-12-18)

## Corpus Check
- 87 files · ~99,650 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 4, .example 1, .cmd 1)

## Summary
- 814 nodes · 1489 edges · 38 communities (33 shown, 5 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 70 edges (avg confidence: 0.95)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `7e9c29e1`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Third-party notices
- app.ts
- index.ts
- NuevoRecurso.tsx
- Forge local + paquetes para Author · diseño
- dependencies
- devDependencies
- validate.ts
- ia-rutas.test.ts
- scripts
- compilerOptions
- vista.test.ts
- compilerOptions
- compilerOptions
- config.ts
- package.json
- Forge by WillEdTech
- buildApp
- 0002-correctivos-s11-s14.md
- eslint.config.js
- export.test.ts
- vite
- library/library.ts
- ADR 0004 · El servidor multi-tenant de L1 queda congelado en `l1-servidor`
- forge-local-acceptance.ps1
- 0001-decisiones-humanas-l1.md
- shared/api.ts
- App.tsx
- describe
- courses.ts
- ia-clave.test.ts
- VistaHtml.tsx
- generador.ts
- Editor.tsx
- ADR 0003 · Aislamiento de red del HTML no confiable y dependencia de Author
- Review Focus

## God Nodes (most connected - your core abstractions)
1. `Third-party notices` - 208 edges
2. `buildApp()` - 23 edges
3. `CodedError` - 22 edges
4. `validatePackage()` - 18 edges
5. `describe()` - 18 edges
6. `vitest` - 17 edges
7. `Workspace()` - 17 edges
8. `createLibrary()` - 15 edges
9. `fastify` - 14 edges
10. `scripts` - 13 edges

## Surprising Connections (you probably didn't know these)
- `Decisión` --references--> `appCsp()`  [INFERRED]
  docs/adr/0003-aislamiento-de-red-del-html.md → src/server/app.ts
- `Riesgo residual (dependencia de Author)` --references--> `appCsp()`  [INFERRED]
  docs/adr/0003-aislamiento-de-red-del-html.md → src/server/app.ts
- `Task 2: Servidor local (quitar L1) con guardas de Host y Origin` --references--> `Proyecto`  [INFERRED]
  docs/superpowers/plans/2026-12-17-forge-local-hito1.md → src/server/library/library.ts
- `Task 2: Servidor local (quitar L1) con guardas de Host y Origin` --references--> `Version`  [INFERRED]
  docs/superpowers/plans/2026-12-17-forge-local-hito1.md → src/server/library/library.ts
- `Forge local · Hito 2 (plantillas y código) Implementation Plan` --references--> `writePackage()`  [INFERRED]
  docs/superpowers/plans/2026-12-18-forge-local-hito2.md → src/server/courses/courses.ts

## Import Cycles
- None detected.

## Communities (38 total, 5 thin omitted)

### Community 0 - "Third-party notices"
Cohesion: 0.01
Nodes (208): abstract-logging 2.0.1 — MIT, ajv 8.20.0 — MIT, ajv-formats 3.0.1 — MIT, @antfu/install-pkg 2.1.0 — MIT, @anthropic-ai/sdk 1.23.0 — Apache-2.0, atomic-sleep 1.0.0 — MIT, avvio 9.3.1 — MIT, @babel/runtime 7.29.20 — MIT (+200 more)

### Community 1 - "app.ts"
Cohesion: 0.36
Nodes (6): Global Constraints, fastify, CODE_STATUS, HttpError, requireLocalHost(), requireSameOrigin()

### Community 2 - "index.ts"
Cohesion: 0.10
Nodes (28): Task 2: Biblioteca y API con tipos y formas de creación, zod, LibraryErrorCode, desdePlantilla(), HTML_BODY_LIMIT, ValoresInvalidos, CrearProyectoBody, GuardarBody (+20 more)

### Community 3 - "NuevoRecurso.tsx"
Cohesion: 0.22
Nodes (11): react, MAX_DESCRIPCION_IA, ProyectoDto, TipoHtml, AVISO_IA, Props, Forma, FORMAS (+3 more)

### Community 4 - "Forge local + paquetes para Author · diseño"
Cohesion: 0.14
Nodes (13): 10. Decisiones tomadas tras la revisión del builder (marcadas como mías; William puede cambiarlas), 11. Lo que queda para el builder, 1. Intención y por qué, 2. Evidencia de la prueba desechable (2026-12-17), 3. Objetivos, no objetivos, antiobjetivos, 4. Restricciones, 5. Caminos considerados, 6.1 Tres formas de crear (decisión de William: las tres en v1) (+5 more)

### Community 5 - "dependencies"
Cohesion: 0.14
Nodes (14): dependencies, @codemirror/view@6.44.2, fastify@5.12.8, @fastify/helmet@13.2.0, @fastify/static@11.0.0, mermaid@12.4.0, react@19.3.1, react-dom@19.3.1 (+6 more)

### Community 6 - "devDependencies"
Cohesion: 0.14
Nodes (14): devDependencies, eslint@10.16.0, tsx@4.23.15, @types/node@24.19.4, @types/react@19.3.3, @types/react-dom@19.3.0, typescript@6.0.3, vitest@5.1.2 (+6 more)

### Community 7 - "validate.ts"
Cohesion: 0.07
Nodes (35): Task 3: Paquete y validador `forge-paquete-v1`, post(), render(), toPng(), isRenderRequest(), MAX_PNG_PIXELS, MAX_PNG_SIDE, pngScale() (+27 more)

### Community 8 - "ia-rutas.test.ts"
Cohesion: 0.17
Nodes (6): archivos(), CREAR, generador(), H, montar(), W

### Community 9 - "scripts"
Cohesion: 0.15
Nodes (13): scripts, build, build:runtime, build:server, build:web, dev:runtime, dev:server, dev:web (+5 more)

### Community 10 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, esModuleInterop, exactOptionalPropertyTypes, isolatedModules, module, moduleResolution, noUncheckedIndexedAccess, resolveJsonModule (+5 more)

### Community 11 - "vista.test.ts"
Cohesion: 0.31
Nodes (6): injectProbe(), json(), ocupaZonaReservada(), probeJs(), RUN_HOST, W

### Community 12 - "compilerOptions"
Cohesion: 0.18
Nodes (10): compilerOptions, jsx, lib, module, moduleResolution, noEmit, types, extends (+2 more)

### Community 13 - "compilerOptions"
Cohesion: 0.22
Nodes (8): compilerOptions, noEmit, outDir, rootDir, sourceMap, extends, include, ./tsconfig.base.json

### Community 14 - "config.ts"
Cohesion: 0.25
Nodes (8): Task 1: Biblioteca de proyectos en archivos, AUTHOR_PORTS, loadLocalConfig(), LocalConfig, port(), documentsDir(), LIBRARY_DIR_NAME, resolveLibraryRoot()

### Community 15 - "package.json"
Cohesion: 0.18
Nodes (10): description, jsdom@31.0.1, engines, node, license, name, private, type (+2 more)

### Community 16 - "Forge by WillEdTech"
Cohesion: 0.25
Nodes (7): Arquitectura (modo local), Crear un recurso, Desarrollo, Forge by WillEdTech, Licencia, Usar la IA, Uso en Windows

### Community 17 - "buildApp"
Cohesion: 0.17
Nodes (21): Task 2: Servidor local (quitar L1) con guardas de Host y Origin, Task 4: Vista previa igual a Author, con sonda, appCsp(), buildApp(), buildRunApp(), LOG_REDACT, loggerOpts(), RUN_HEADERS (+13 more)

### Community 19 - "eslint.config.js"
Cohesion: 0.29
Nodes (6): @eslint/js@10.0.1, eslint-plugin-react-hooks@7.1.1, typescript-eslint@8.74.0, @eslint/js, eslint-plugin-react-hooks, typescript-eslint

### Community 20 - "export.test.ts"
Cohesion: 0.10
Nodes (12): vitest, bad, out, rows, seen, tree, fallos, H (+4 more)

### Community 21 - "vite"
Cohesion: 0.33
Nodes (4): vite@8.4.0, @vitejs/plugin-react@6.3.0, vite, @vitejs/plugin-react

### Community 22 - "library/library.ts"
Cohesion: 0.09
Nodes (27): Forge local · Hito 1 (biblioteca + exportación a Author) Implementation Plan, Global Constraints, Review Focus, Task 4: Enviar a un curso de Author, Task 6: Arranque sin Docker y aceptación de punta a punta, MAX_SOURCE, checkFuente(), checkId() (+19 more)

### Community 23 - "ADR 0004 · El servidor multi-tenant de L1 queda congelado en `l1-servidor`"
Cohesion: 0.33
Nodes (5): ADR 0004 · El servidor multi-tenant de L1 queda congelado en `l1-servidor`, Consecuencias, Contexto, Cómo recuperarlo, Decisión

### Community 27 - "shared/api.ts"
Cohesion: 0.08
Nodes (30): Task 3: Crear y pedir cambios con IA, Origen, CLAVE_RE, ClaveBody, CursosDto, DescripcionIA, ExportacionDto, ExportarBody (+22 more)

### Community 28 - "App.tsx"
Cohesion: 0.13
Nodes (12): App(), IaProps, ThemeSwitch(), TIPO_NOMBRE, Logo(), Pictograma(), PICTOGRAMAS, mq() (+4 more)

### Community 29 - "describe"
Cohesion: 0.16
Nodes (19): Task 5: Interfaz local (biblioteca, editor, enviar a curso), Task 5: Interfaz: elegir cómo crear, formulario, código y vista, Task 4: Interfaz del modo IA, describe(), toBase64(), Workspace(), aplicar(), guardarSiHaceFalta() (+11 more)

### Community 30 - "courses.ts"
Cohesion: 0.05
Nodes (64): Aceptación de Forge local (hitos 1, 2 y 3), Comprobación manual, Resultado del hito 2 en el daemon de Crew44 (2026-12-18), Resultado del hito 3 en el daemon de Crew44 (2026-12-18), Resultado en el daemon de Crew44 (2026-12-17), ADR 0005 · Proveedor de IA y manejo de la clave del docente, Consecuencias, Contexto (+56 more)

### Community 31 - "ia-clave.test.ts"
Cohesion: 0.21
Nodes (8): Global Constraints, AlmacenClave, almacenWindows(), EjecutarPowerShell, PS_ARGS, GeneradorIA, H, W

### Community 32 - "VistaHtml.tsx"
Cohesion: 0.42
Nodes (7): comoMensajeSonda(), ESPERA_SONDA_MS, EstadoVista, estadoVista(), MensajeSonda, Props, VistaHtml()

### Community 33 - "generador.ts"
Cohesion: 0.08
Nodes (29): Review Focus, Task 1: Clave del docente en el almacén de Windows, Task 2: Generador con Claude, Task 5: Aceptación y documentos, @anthropic-ai/sdk@1.23.0, @anthropic-ai/sdk, Deps, CodigoIA (+21 more)

### Community 34 - "Editor.tsx"
Cohesion: 0.50
Nodes (3): codemirror@6.0.2, codemirror, Editor()

### Community 35 - "ADR 0003 · Aislamiento de red del HTML no confiable y dependencia de Author"
Cohesion: 0.29
Nodes (6): ADR 0003 · Aislamiento de red del HTML no confiable y dependencia de Author, Consecuencias, Contexto, Corrección propuesta para Author (tarea aparte, pendiente de aprobación), Decisión, Riesgo residual (dependencia de Author)

### Community 36 - "Review Focus"
Cohesion: 0.40
Nodes (4): Forge local · Hito 2 (plantillas y código) Implementation Plan, Review Focus, Task 1: Plantillas compartidas (péndulo y preguntas), Task 6: Aceptación de punta a punta con plantillas

## Knowledge Gaps
- **2 isolated node(s):** `./tsconfig.base.json`, `./tsconfig.base.json`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 452 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `export.test.ts` to `VistaHtml.tsx`, `generador.ts`, `index.ts`, `devDependencies`, `validate.ts`, `ia-rutas.test.ts`, `vista.test.ts`, `package.json`, `library/library.ts`, `shared/api.ts`, `courses.ts`, `ia-clave.test.ts`?**
  _High betweenness centrality (0.043) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `buildApp()` (e.g. with `Task 2: Servidor local (quitar L1) con guardas de Host y Origin` and `Task 4: Vista previa igual a Author, con sonda`) actually correct?**
  _`buildApp()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `./tsconfig.base.json`, `./tsconfig.base.json` to the rest of the system?**
  _2 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Third-party notices` be split into smaller, more focused modules?**
  _Cohesion score 0.009569377990430622 - nodes in this community are weakly interconnected._
- **Why does `zod` connect `index.ts` to `app.ts`, `generador.ts`, `dependencies`, `package.json`, `buildApp`, `library/library.ts`, `shared/api.ts`, `courses.ts`?**
  _High betweenness centrality (0.031) - this node is a cross-community bridge._
- **Are the 7 inferred relationships involving `validatePackage()` (e.g. with `Resultado en el daemon de Crew44 (2026-12-17)` and `Decisión`) actually correct?**
  _`validatePackage()` has 7 INFERRED edges - model-reasoned connections that need verification._
- **Should `index.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.09581646423751687 - nodes in this community are weakly interconnected._