# Graph Report - willedtech-forge  (2026-12-17)

## Corpus Check
- 50 files · ~67,827 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 4, .example 1, .cmd 1)

## Summary
- 569 nodes · 864 edges · 27 communities (23 shown, 4 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 20 edges (avg confidence: 0.94)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `4e2e4aa4`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Third-party notices
- app.ts
- vitest
- App.tsx
- Forge local + paquetes para Author · diseño
- dependencies
- devDependencies
- validate.ts
- protocol.ts
- scripts
- compilerOptions
- package.json
- compilerOptions
- compilerOptions
- eslint.config.js
- vite
- Forge by WillEdTech
- server.test.ts
- 0002-correctivos-s11-s14.md
- Review Focus
- library.test.ts
- export.test.ts
- library/library.ts
- ADR 0004 · El servidor multi-tenant de L1 queda congelado en `l1-servidor`
- 0001-decisiones-humanas-l1.md
- courses.ts

## God Nodes (most connected - your core abstractions)
1. `Third-party notices` - 200 edges
2. `scripts` - 13 edges
3. `compilerOptions` - 13 edges
4. `Forge local + paquetes para Author · diseño` - 13 edges
5. `buildApp()` - 12 edges
6. `createLibrary()` - 11 edges
7. `Workspace()` - 11 edges
8. `vitest` - 10 edges
9. `LibraryError` - 10 edges
10. `buildDiagramPackage()` - 10 edges

## Surprising Connections (you probably didn't know these)
- `Task 1: Biblioteca de proyectos en archivos` --references--> `resolveLibraryRoot()`  [INFERRED]
  docs/superpowers/plans/2026-12-17-forge-local-hito1.md → src/server/library/paths.ts
- `Task 2: Servidor local (quitar L1) con guardas de Host y Origin` --references--> `appCsp()`  [INFERRED]
  docs/superpowers/plans/2026-12-17-forge-local-hito1.md → src/server/app.ts
- `Task 2: Servidor local (quitar L1) con guardas de Host y Origin` --references--> `buildApp()`  [INFERRED]
  docs/superpowers/plans/2026-12-17-forge-local-hito1.md → src/server/app.ts
- `Task 2: Servidor local (quitar L1) con guardas de Host y Origin` --references--> `buildRunApp()`  [INFERRED]
  docs/superpowers/plans/2026-12-17-forge-local-hito1.md → src/server/app.ts
- `Task 2: Servidor local (quitar L1) con guardas de Host y Origin` --references--> `Proyecto`  [INFERRED]
  docs/superpowers/plans/2026-12-17-forge-local-hito1.md → src/server/library/library.ts

## Import Cycles
- None detected.

## Communities (27 total, 4 thin omitted)

### Community 0 - "Third-party notices"
Cohesion: 0.01
Nodes (200): abstract-logging 2.0.1 — MIT, ajv 8.20.0 — MIT, ajv-formats 3.0.1 — MIT, @antfu/install-pkg 2.1.0 — MIT, atomic-sleep 1.0.0 — MIT, avvio 9.3.1 — MIT, balanced-match 4.0.4 — MIT, brace-expansion 5.1.0 — MIT (+192 more)

### Community 1 - "app.ts"
Cohesion: 0.22
Nodes (13): fastify, appCsp(), buildApp(), buildRunApp(), Deps, RUN_HEADERS, createCourseStore(), CODE_STATUS (+5 more)

### Community 3 - "App.tsx"
Cohesion: 0.08
Nodes (38): Task 5: Interfaz local (biblioteca, editor, enviar a curso), react, CrearProyectoBody, CursosDto, ExportacionDto, ExportarBody, Fuente, GuardarBody (+30 more)

### Community 4 - "Forge local + paquetes para Author · diseño"
Cohesion: 0.14
Nodes (13): 10. Decisiones tomadas tras la revisión del builder (marcadas como mías; William puede cambiarlas), 11. Lo que queda para el builder, 1. Intención y por qué, 2. Evidencia de la prueba desechable (2026-12-17), 3. Objetivos, no objetivos, antiobjetivos, 4. Restricciones, 5. Caminos considerados, 6.1 Tres formas de crear (decisión de William: las tres en v1) (+5 more)

### Community 5 - "dependencies"
Cohesion: 0.13
Nodes (15): dependencies, codemirror@6.0.2, @codemirror/view@6.44.2, fastify@5.12.8, @fastify/helmet@13.2.0, @fastify/static@11.0.0, react@19.3.1, react-dom@19.3.1 (+7 more)

### Community 6 - "devDependencies"
Cohesion: 0.15
Nodes (13): devDependencies, eslint@10.16.0, jsdom@31.0.1, tsx@4.23.15, @types/node@24.19.4, @types/react@19.3.3, @types/react-dom@19.3.0, eslint (+5 more)

### Community 7 - "validate.ts"
Cohesion: 0.10
Nodes (22): Task 3: Paquete y validador `forge-paquete-v1`, ALLOWED, COLOR, createLimiter(), inflateAsync, inflateChecked(), limiter, parseStructure() (+14 more)

### Community 8 - "protocol.ts"
Cohesion: 0.24
Nodes (12): mermaid@12.4.0, mermaid, post(), render(), toPng(), isRenderRequest(), MAX_PNG_PIXELS, MAX_PNG_SIDE (+4 more)

### Community 9 - "scripts"
Cohesion: 0.15
Nodes (13): scripts, build, build:runtime, build:server, build:web, dev:runtime, dev:server, dev:web (+5 more)

### Community 10 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, esModuleInterop, exactOptionalPropertyTypes, isolatedModules, module, moduleResolution, noUncheckedIndexedAccess, resolveJsonModule (+5 more)

### Community 11 - "package.json"
Cohesion: 0.18
Nodes (10): description, typescript@6.0.3, engines, node, license, name, private, type (+2 more)

### Community 12 - "compilerOptions"
Cohesion: 0.18
Nodes (10): compilerOptions, jsx, lib, module, moduleResolution, noEmit, types, extends (+2 more)

### Community 13 - "compilerOptions"
Cohesion: 0.22
Nodes (8): compilerOptions, noEmit, outDir, rootDir, sourceMap, extends, include, ./tsconfig.base.json

### Community 14 - "eslint.config.js"
Cohesion: 0.29
Nodes (6): @eslint/js@10.0.1, eslint-plugin-react-hooks@7.1.1, typescript-eslint@8.74.0, @eslint/js, eslint-plugin-react-hooks, typescript-eslint

### Community 15 - "vite"
Cohesion: 0.33
Nodes (4): vite@8.4.0, @vitejs/plugin-react@6.3.0, vite, @vitejs/plugin-react

### Community 16 - "Forge by WillEdTech"
Cohesion: 0.33
Nodes (5): Arquitectura (modo local), Desarrollo, Forge by WillEdTech, Licencia, Uso en Windows

### Community 17 - "server.test.ts"
Cohesion: 0.24
Nodes (8): AUTHOR_PORTS, loadLocalConfig(), LocalConfig, port(), config, library, H, W

### Community 19 - "Review Focus"
Cohesion: 0.25
Nodes (7): Forge local · Hito 1 (biblioteca + exportación a Author) Implementation Plan, Global Constraints, Review Focus, Task 1: Biblioteca de proyectos en archivos, Task 4: Enviar a un curso de Author, Task 6: Arranque sin Docker y aceptación de punta a punta, Library

### Community 20 - "library.test.ts"
Cohesion: 0.16
Nodes (9): bad, out, rows, seen, tree, MAX_SOURCE, documentsDir(), LIBRARY_DIR_NAME (+1 more)

### Community 21 - "export.test.ts"
Cohesion: 0.29
Nodes (3): H, png, W

### Community 22 - "library/library.ts"
Cohesion: 0.14
Nodes (20): Task 2: Servidor local (quitar L1) con guardas de Host y Origin, checkFuente(), checkId(), createLibrary(), latest(), readProyecto(), readVersion(), versionNumbers() (+12 more)

### Community 23 - "ADR 0004 · El servidor multi-tenant de L1 queda congelado en `l1-servidor`"
Cohesion: 0.33
Nodes (5): ADR 0004 · El servidor multi-tenant de L1 queda congelado en `l1-servidor`, Consecuencias, Contexto, Cómo recuperarlo, Decisión

### Community 30 - "courses.ts"
Cohesion: 0.09
Nodes (36): Aceptación de Forge local (hito 1), Comprobación manual, Resultado en el daemon de Crew44 (2026-12-17), checkCourse(), CodedError, CourseConfig, CourseStore, ensureInside() (+28 more)

## Knowledge Gaps
- **2 isolated node(s):** `./tsconfig.base.json`, `./tsconfig.base.json`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 355 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `vitest` to `App.tsx`, `validate.ts`, `protocol.ts`, `package.json`, `server.test.ts`, `library.test.ts`, `export.test.ts`, `courses.ts`?**
  _High betweenness centrality (0.045) - this node is a cross-community bridge._
- **What connects `./tsconfig.base.json`, `./tsconfig.base.json` to the rest of the system?**
  _2 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Third-party notices` be split into smaller, more focused modules?**
  _Cohesion score 0.009950248756218905 - nodes in this community are weakly interconnected._
- **Why does `zod` connect `dependencies` to `app.ts`, `App.tsx`, `package.json`, `library/library.ts`, `courses.ts`?**
  _High betweenness centrality (0.030) - this node is a cross-community bridge._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.07547169811320754 - nodes in this community are weakly interconnected._
- **Should `Forge local + paquetes para Author · diseño` be split into smaller, more focused modules?**
  _Cohesion score 0.14285714285714285 - nodes in this community are weakly interconnected._
- **Should `dependencies` be split into smaller, more focused modules?**
  _Cohesion score 0.13333333333333333 - nodes in this community are weakly interconnected._