# Graph Report - willedtech-forge  (2026-12-17)

## Corpus Check
- 58 files · ~109,671 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 6, .example 1)

## Summary
- 727 nodes · 1068 edges · 25 communities (21 shown, 4 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 11 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Third-party notices
- app.ts
- vitest
- App.tsx
- app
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
- 01-roles.sh
- 0002-correctivos-s11-s14.md
- migrate
- hardening.test.ts
- Despliegue de Forge L1 — ambientes, proxies y blobs
- concurrency.pg.test.ts
- forge-acceptance.ps1
- Aceptación local de Forge L1 con PostgreSQL 17 real (F03)

## God Nodes (most connected - your core abstractions)
1. `Third-party notices` - 270 edges
2. `scripts` - 14 edges
3. `app` - 13 edges
4. `compilerOptions` - 13 edges
5. `buildApp()` - 12 edges
6. `Workspace()` - 11 edges
7. `Database` - 11 edges
8. `withTenantTransaction()` - 11 edges
9. `migrate` - 10 edges
10. `environment` - 10 edges

## Surprising Connections (you probably didn't know these)
- `ADR 0001 · Decisiones humanas aprobadas para L1` --references--> `loadEnv()`  [INFERRED]
  docs/adr/0001-decisiones-humanas-l1.md → src/server/config.ts
- `addResource()` --calls--> `withTenantTransaction()`  [EXTRACTED]
  tests/rls.test.ts → src/server/db/tx.ts
- `createTenant()` --calls--> `withUserTransaction()`  [EXTRACTED]
  tests/rls.test.ts → src/server/db/tx.ts
- `reason()` --calls--> `validatePng()`  [EXTRACTED]
  tests/png.test.ts → src/server/modules/png/validate.ts
- `setMembershipStatus()` --calls--> `withTenantTransaction()`  [EXTRACTED]
  tests/concurrency.pg.test.ts → src/server/db/tx.ts

## Import Cycles
- None detected.

## Communities (25 total, 4 thin omitted)

### Community 0 - "Third-party notices"
Cohesion: 0.01
Nodes (270): abstract-logging 2.0.1 — MIT, ajv 8.20.0 — MIT, ajv-formats 3.0.1 — MIT, @antfu/install-pkg 2.1.0 — MIT, assertion-error 2.0.1 — MIT, atomic-sleep 1.0.0 — MIT, avvio 9.3.1 — MIT, balanced-match 4.0.4 — MIT (+262 more)

### Community 1 - "app.ts"
Cohesion: 0.10
Nodes (34): fastify, zod, appCsp(), buildApp(), buildRunApp(), Deps, redactToken(), trustProxyOf() (+26 more)

### Community 3 - "App.tsx"
Cohesion: 0.06
Nodes (37): codemirror@6.0.2, codemirror, react, CreateResourceBody, CreateTenantBody, PublicationDto, PublishBody, ResourceDetailDto (+29 more)

### Community 4 - "app"
Cohesion: 0.08
Nodes (29): build, cap_drop, depends_on, environment, healthcheck, networks, ports, read_only (+21 more)

### Community 5 - "dependencies"
Cohesion: 0.11
Nodes (19): dependencies, better-auth@1.7.29, @codemirror/view@6.44.2, drizzle-orm@0.45.4, fastify@5.12.8, @fastify/helmet@13.2.0, @fastify/rate-limit@11.3.0, @fastify/static@11.0.0 (+11 more)

### Community 6 - "devDependencies"
Cohesion: 0.12
Nodes (16): devDependencies, @electric-sql/pglite@0.6.1, eslint@10.16.0, jsdom@31.0.1, tsx@4.23.15, @types/pg@8.23.1, @types/react@19.3.3, @types/react-dom@19.3.0 (+8 more)

### Community 7 - "validate.ts"
Cohesion: 0.11
Nodes (21): ALLOWED, COLOR, createLimiter(), inflateAsync, inflateChecked(), limiter, parseStructure(), Plan (+13 more)

### Community 8 - "protocol.ts"
Cohesion: 0.22
Nodes (13): mermaid@12.4.0, mermaid, post(), render(), toPng(), isRenderRequest(), MAX_PNG_PIXELS, MAX_PNG_SIDE (+5 more)

### Community 9 - "scripts"
Cohesion: 0.14
Nodes (14): scripts, build, build:runtime, build:server, build:web, dev:runtime, dev:server, dev:web (+6 more)

### Community 10 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, esModuleInterop, exactOptionalPropertyTypes, isolatedModules, module, moduleResolution, noUncheckedIndexedAccess, resolveJsonModule (+5 more)

### Community 11 - "package.json"
Cohesion: 0.18
Nodes (10): description, @types/node@24.19.4, engines, node, license, name, private, type (+2 more)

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
Nodes (5): Arquitectura (L1), Desarrollo, Despliegue local, Forge by WillEdTech, Licencia

### Community 19 - "migrate"
Cohesion: 0.06
Nodes (34): internal, postgres, FORGE_APP_PASSWORD, FORGE_OWNER_PASSWORD, MIGRATION_DATABASE_URL, POSTGRES_DB, POSTGRES_PASSWORD, POSTGRES_USER (+26 more)

### Community 20 - "hardening.test.ts"
Cohesion: 0.06
Nodes (34): ADR 0001 · Decisiones humanas aprobadas para L1, bad, out, rows, seen, tree, Config, dbPasswordOf() (+26 more)

### Community 21 - "Despliegue de Forge L1 — ambientes, proxies y blobs"
Cohesion: 0.33
Nodes (5): Ambientes (H1), Blobs huérfanos (H4), Despliegue de Forge L1 — ambientes, proxies y blobs, Migraciones y aceptación (F01–F06), Proxies de confianza (H2)

### Community 22 - "concurrency.pg.test.ts"
Cohesion: 0.06
Nodes (41): @electric-sql/pglite, pg, createPgDatabase(), createSerialDatabase(), Database, Queryable, assertMigrationSql(), assertMigratorRole() (+33 more)

### Community 27 - "forge-acceptance.ps1"
Cohesion: 0.36
Nodes (4): Invoke-Docker(), Protect(), Step(), Write-Log()

## Knowledge Gaps
- **2 isolated node(s):** `./tsconfig.base.json`, `./tsconfig.base.json`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 473 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `vitest` to `app.ts`, `validate.ts`, `protocol.ts`, `package.json`, `hardening.test.ts`, `concurrency.pg.test.ts`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._
- **What connects `./tsconfig.base.json`, `./tsconfig.base.json` to the rest of the system?**
  _2 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Third-party notices` be split into smaller, more focused modules?**
  _Cohesion score 0.007380073800738007 - nodes in this community are weakly interconnected._
- **Why does `scripts` connect `scripts` to `package.json`?**
  _High betweenness centrality (0.016) - this node is a cross-community bridge._
- **Should `app.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.09855072463768116 - nodes in this community are weakly interconnected._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.0649895178197065 - nodes in this community are weakly interconnected._
- **Should `app` be split into smaller, more focused modules?**
  _Cohesion score 0.07635467980295567 - nodes in this community are weakly interconnected._