# Graph Report - willedtech-forge  (2026-12-18)

## Corpus Check
- 70 files · ~82,119 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 4, .example 1, .cmd 1)

## Summary
- 683 nodes · 1178 edges · 27 communities (23 shown, 4 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 41 edges (avg confidence: 0.95)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `137c23ca`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Third-party notices
- app.ts
- index.ts
- App.tsx
- Forge local + paquetes para Author · diseño
- package.json
- routes/library.ts
- validate.ts
- protocol.ts
- scripts
- compilerOptions
- vista.test.ts
- compilerOptions
- compilerOptions
- export.test.ts
- Forge by WillEdTech
- buildApp
- 0002-correctivos-s11-s14.md
- Review Focus
- export.test.ts
- Aceptación de Forge local (hitos 1 y 2)
- library/library.ts
- ADR 0004 · El servidor multi-tenant de L1 queda congelado en `l1-servidor`
- 0001-decisiones-humanas-l1.md
- courses.ts

## God Nodes (most connected - your core abstractions)
1. `Third-party notices` - 200 edges
2. `buildApp()` - 16 edges
3. `describe()` - 14 edges
4. `Workspace()` - 14 edges
5. `vitest` - 14 edges
6. `validatePackage()` - 13 edges
7. `CodedError` - 13 edges
8. `compilerOptions` - 13 edges
9. `Forge local + paquetes para Author · diseño` - 13 edges
10. `scripts` - 13 edges

## Surprising Connections (you probably didn't know these)
- `Resultado en el daemon de Crew44 (2026-12-17)` --references--> `validatePackage()`  [INFERRED]
  docs/acceptance.md → src/server/package/validate.ts
- `Task 2: Servidor local (quitar L1) con guardas de Host y Origin` --references--> `Proyecto`  [INFERRED]
  docs/superpowers/plans/2026-12-17-forge-local-hito1.md → src/server/library/library.ts
- `Task 2: Servidor local (quitar L1) con guardas de Host y Origin` --references--> `Version`  [INFERRED]
  docs/superpowers/plans/2026-12-17-forge-local-hito1.md → src/server/library/library.ts
- `Task 1: Biblioteca de proyectos en archivos` --references--> `resolveLibraryRoot()`  [INFERRED]
  docs/superpowers/plans/2026-12-17-forge-local-hito1.md → src/server/library/paths.ts
- `Task 4: Vista previa igual a Author, con sonda` --references--> `buildHtmlPackage()`  [INFERRED]
  docs/superpowers/plans/2026-12-18-forge-local-hito2.md → src/server/package/html.ts

## Import Cycles
- None detected.

## Communities (27 total, 4 thin omitted)

### Community 0 - "Third-party notices"
Cohesion: 0.01
Nodes (200): abstract-logging 2.0.1 — MIT, ajv 8.20.0 — MIT, ajv-formats 3.0.1 — MIT, @antfu/install-pkg 2.1.0 — MIT, atomic-sleep 1.0.0 — MIT, avvio 9.3.1 — MIT, balanced-match 4.0.4 — MIT, brace-expansion 5.1.0 — MIT (+192 more)

### Community 1 - "app.ts"
Cohesion: 0.33
Nodes (6): Global Constraints, zod, CODE_STATUS, HttpError, requireLocalHost(), requireSameOrigin()

### Community 2 - "index.ts"
Cohesion: 0.11
Nodes (24): Forge local · Hito 2 (plantillas y código) Implementation Plan, Review Focus, Task 1: Plantillas compartidas (péndulo y preguntas), Task 2: Biblioteca y API con tipos y formas de creación, Task 6: Aceptación de punta a punta con plantillas, LibraryErrorCode, PACKAGE_CSP, escapeHtml() (+16 more)

### Community 3 - "App.tsx"
Cohesion: 0.05
Nodes (63): Task 5: Interfaz local (biblioteca, editor, enviar a curso), Task 5: Interfaz: elegir cómo crear, formulario, código y vista, react, CursosDto, ExportacionDto, ExportarBody, ExportarComun, ExportarDiagramaBody (+55 more)

### Community 4 - "Forge local + paquetes para Author · diseño"
Cohesion: 0.14
Nodes (13): 10. Decisiones tomadas tras la revisión del builder (marcadas como mías; William puede cambiarlas), 11. Lo que queda para el builder, 1. Intención y por qué, 2. Evidencia de la prueba desechable (2026-12-17), 3. Objetivos, no objetivos, antiobjetivos, 4. Restricciones, 5. Caminos considerados, 6.1 Tres formas de crear (decisión de William: las tres en v1) (+5 more)

### Community 5 - "package.json"
Cohesion: 0.05
Nodes (49): dependencies, codemirror@6.0.2, @codemirror/view@6.44.2, fastify@5.12.8, @fastify/helmet@13.2.0, @fastify/static@11.0.0, mermaid@12.4.0, react@19.3.1 (+41 more)

### Community 6 - "routes/library.ts"
Cohesion: 0.24
Nodes (8): Origen, desdePlantilla(), HTML_BODY_LIMIT, libraryRoutes(), ValoresInvalidos, CrearProyectoBody, GuardarBody, MAX_HTML_BYTES

### Community 7 - "validate.ts"
Cohesion: 0.08
Nodes (25): Task 3: Paquete y validador `forge-paquete-v1`, vitest@5.1.2, vitest, ALLOWED, COLOR, createLimiter(), inflateAsync, inflateChecked() (+17 more)

### Community 8 - "protocol.ts"
Cohesion: 0.21
Nodes (13): post(), render(), toPng(), isRenderRequest(), MAX_PNG_PIXELS, MAX_PNG_SIDE, pngScale(), RenderRequest (+5 more)

### Community 9 - "scripts"
Cohesion: 0.15
Nodes (13): scripts, build, build:runtime, build:server, build:web, dev:runtime, dev:server, dev:web (+5 more)

### Community 10 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, esModuleInterop, exactOptionalPropertyTypes, isolatedModules, module, moduleResolution, noUncheckedIndexedAccess, resolveJsonModule (+5 more)

### Community 11 - "vista.test.ts"
Cohesion: 0.23
Nodes (9): fastify, VistaBody, vistaRunRoutes(), injectProbe(), json(), ocupaZonaReservada(), probeJs(), RUN_HOST (+1 more)

### Community 12 - "compilerOptions"
Cohesion: 0.18
Nodes (10): compilerOptions, jsx, lib, module, moduleResolution, noEmit, types, extends (+2 more)

### Community 13 - "compilerOptions"
Cohesion: 0.22
Nodes (8): compilerOptions, noEmit, outDir, rootDir, sourceMap, extends, include, ./tsconfig.base.json

### Community 14 - "export.test.ts"
Cohesion: 0.29
Nodes (3): H, png, W

### Community 16 - "Forge by WillEdTech"
Cohesion: 0.29
Nodes (6): Arquitectura (modo local), Crear un recurso, Desarrollo, Forge by WillEdTech, Licencia, Uso en Windows

### Community 17 - "buildApp"
Cohesion: 0.20
Nodes (16): Task 2: Servidor local (quitar L1) con guardas de Host y Origin, Task 4: Vista previa igual a Author, con sonda, appCsp(), buildApp(), buildRunApp(), Deps, RUN_HEADERS, createCourseStore() (+8 more)

### Community 19 - "Review Focus"
Cohesion: 0.29
Nodes (6): Forge local · Hito 1 (biblioteca + exportación a Author) Implementation Plan, Global Constraints, Review Focus, Task 1: Biblioteca de proyectos en archivos, Task 4: Enviar a un curso de Author, Task 6: Arranque sin Docker y aceptación de punta a punta

### Community 20 - "export.test.ts"
Cohesion: 0.12
Nodes (16): bad, out, rows, seen, tree, MAX_SOURCE, AUTHOR_PORTS, loadLocalConfig() (+8 more)

### Community 21 - "Aceptación de Forge local (hitos 1 y 2)"
Cohesion: 0.40
Nodes (4): Aceptación de Forge local (hitos 1 y 2), Comprobación manual, Resultado del hito 2 en el daemon de Crew44 (2026-12-18), Resultado en el daemon de Crew44 (2026-12-17)

### Community 22 - "library/library.ts"
Cohesion: 0.13
Nodes (22): checkFuente(), checkId(), checkOrigen(), createLibrary(), latest(), readProyecto(), readVersion(), versionNumbers() (+14 more)

### Community 23 - "ADR 0004 · El servidor multi-tenant de L1 queda congelado en `l1-servidor`"
Cohesion: 0.33
Nodes (5): ADR 0004 · El servidor multi-tenant de L1 queda congelado en `l1-servidor`, Consecuencias, Contexto, Cómo recuperarlo, Decisión

### Community 30 - "courses.ts"
Cohesion: 0.08
Nodes (39): Task 3: Paquete HTML y exportación de proyectos de código, checkCourse(), CodedError, CourseConfig, CourseStore, ensureInside(), isDir(), isFile() (+31 more)

## Knowledge Gaps
- **2 isolated node(s):** `./tsconfig.base.json`, `./tsconfig.base.json`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 394 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `validate.ts` to `index.ts`, `App.tsx`, `package.json`, `protocol.ts`, `vista.test.ts`, `export.test.ts`, `export.test.ts`, `courses.ts`?**
  _High betweenness centrality (0.043) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `buildApp()` (e.g. with `Task 2: Servidor local (quitar L1) con guardas de Host y Origin` and `Task 4: Vista previa igual a Author, con sonda`) actually correct?**
  _`buildApp()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `./tsconfig.base.json`, `./tsconfig.base.json` to the rest of the system?**
  _2 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Third-party notices` be split into smaller, more focused modules?**
  _Cohesion score 0.009950248756218905 - nodes in this community are weakly interconnected._
- **Why does `zod` connect `app.ts` to `index.ts`, `App.tsx`, `package.json`, `vista.test.ts`, `library/library.ts`, `courses.ts`?**
  _High betweenness centrality (0.036) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `describe()` (e.g. with `Task 5: Interfaz local (biblioteca, editor, enviar a curso)` and `Task 5: Interfaz: elegir cómo crear, formulario, código y vista`) actually correct?**
  _`describe()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **Should `index.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.10695187165775401 - nodes in this community are weakly interconnected._