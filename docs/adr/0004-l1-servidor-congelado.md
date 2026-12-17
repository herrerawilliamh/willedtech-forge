# ADR 0004 · El servidor multi-tenant de L1 queda congelado en `l1-servidor`

- **Estado:** aceptado (Forge local, hito 1)
- **Fecha:** 2026-12-17

## Contexto
Forge pasa a ser una app local para un docente solo, que envía paquetes a cursos de Author
(spec `docs/superpowers/specs/2026-12-17-forge-local-paquetes-design.md`, §8 y §10).
El servidor L1 (PostgreSQL con RLS, Better Auth, organizaciones, publicación con token, Docker Compose)
arrastraba `pg`, `better-auth` y `drizzle-orm`, exigía Node 24 y no tiene uso en el modo local.

## Decisión
- Se elimina del árbol en la rama de Forge local. El único registro es la etiqueta `l1-servidor`, sobre `f4870c1`.
- No se mantienen dos modos compilando a la vez.
- Se conservan el motor aislado (`src/runtime/`), el protocolo app↔motor, el editor, el validador PNG y sus pruebas.
- ADR 0001 y ADR 0002 siguen describiendo L1. El gate de ADR 0001 §2 lo reemplazará ADR 0003 (modelo de seguridad local, hito 2).

## Cómo recuperarlo
```bash
git switch -c forge-nube l1-servidor   # rama nueva desde el servidor congelado
```
Su aceptación con PostgreSQL 17 real está en esa etiqueta: `docs/acceptance.md` y `scripts/acceptance/forge-acceptance.ps1`.

## Consecuencias
- `engines.node` pasa a `>=20.19.0`, igual que Author.
- La seguridad de la API local depende de escuchar solo en `127.0.0.1`, de la guarda de `Host` (DNS rebinding)
  y de exigir `Origin` exacto en las escrituras (CSRF). Pruebas en `tests/server.test.ts`.
