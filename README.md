# Forge by WillEdTech

Fábrica de recursos interactivos. L1 incluye el esqueleto seguro multi-tenant y Mermaid como primer motor.

## Arquitectura (L1)
- **APP_ORIGIN** (`:8080`): app React, API Fastify (`/api`) y Better Auth (`/api/auth/*`).
- **RUN_ORIGIN** (`:8081`): motor de render aislado (`/runtime/`) y recursos publicados (`/p/:token/`). Tiene que ser un origen distinto de APP_ORIGIN.
- **PostgreSQL** con RLS por tenant y SQL explícito (`migrations/`). La app se conecta como `forge_app` (NOBYPASSRLS).
- Lo publicado es solo PNG validado en el servidor, y la revocación es efectiva desde la petición siguiente.
- Decisiones: `docs/adr/0001-decisiones-humanas-l1.md` y `docs/adr/0002-correctivos-s11-s14.md`.

## Desarrollo
```bash
npm ci
npm run typecheck && npm run lint && npm run build && npm test
```
Las pruebas usan PGlite. Para la prueba de concurrencia S12 con PostgreSQL real, define `FORGE_TEST_DATABASE_URL`.

## Despliegue local
```bash
cp .env.example .env.local   # completar secretos (Compose se detiene si falta alguno)
docker compose --env-file .env.local -f deploy/compose.yaml up --build
```
Traefik y Dockhand se configuran en la infraestructura compartida de WillEdTech, no en este repositorio.
Ambientes, proxies de confianza (`TRUST_PROXY`) y recolección de blobs huérfanos: `docs/deploy.md`.

## Licencia
Propietaria (`LICENSE`). Avisos de terceros: `npm run licenses` → `THIRD_PARTY_NOTICES.md`.
