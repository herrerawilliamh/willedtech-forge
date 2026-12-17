# Despliegue de Forge L1 — ambientes, proxies y blobs

Este documento describe lo que el repositorio exige. Traefik, Dockhand, DNS y el VPS pertenecen a la
infraestructura compartida y **no** se modifican desde aquí.

## Ambientes (H1)

| Variable | local | sandbox | production |
|---|---|---|---|
| `FORGE_DEPLOY_ENV` | `local` | `sandbox` | `production` |
| `NODE_ENV` (fijado por Compose) | `production` | `production` | `production` |
| Orígenes `APP_ORIGIN` / `RUN_ORIGIN` | http o https, distintos | https obligatorio | https obligatorio |
| Secretos débiles o de ejemplo | se permiten (desarrollo) | la app no arranca | la app no arranca |
| `FORGE_BIND_ADDR` | `127.0.0.1` | `127.0.0.1` | `127.0.0.1` |
| `TRUST_PROXY` | vacío | IP/CIDR de Traefik | IP/CIDR de Traefik |
| Archivo de variables | `.env.local` | `.env.sandbox` | variables de stack en Dockhand |

- El proyecto de Compose se llama `forge-<FORGE_DEPLOY_ENV>` (`forge-local`, `forge-sandbox`, `forge-production`):
  cada ambiente del mismo host tiene sus propios contenedores y volúmenes de PostgreSQL y blobs.
  **Transición:** una instalación creada con el nombre anterior (`forge`) tiene volúmenes `forge_pgdata` y
  `forge_blobs`; con el nombre nuevo Compose crearía volúmenes vacíos. Antes del siguiente `up`, despliega con
  `-p forge` una última vez para respaldar, o copia esos volúmenes a `forge-<ambiente>_pgdata` / `_blobs`.
  La instalación local actual ya usa `forge-local`, así que no cambia.
- Compose interpola desde `--env-file` o el entorno del stack; `${VAR:?}` detiene la creación si falta un secreto.
- Cada servicio recibe solo sus variables: la app nunca recibe `POSTGRES_PASSWORD` ni `FORGE_OWNER_PASSWORD`.
- `deploy/postgres/init/01-roles.sh` rechaza contraseñas de menos de 16 caracteres, de ejemplo o repetidas (las tres parejas: `POSTGRES_PASSWORD`, `FORGE_OWNER_PASSWORD`, `FORGE_APP_PASSWORD`).
- PostgreSQL no publica puertos y vive en la red `db` (`internal: true`). Ningún servicio monta `docker.sock`.
- Validar sin imprimir secretos: `docker compose --env-file <archivo> -f deploy/compose.yaml config --quiet`.
  **No** usar `config` sin `--quiet`: imprime los valores resueltos.

## Proxies de confianza (H2)

Fastify solo honra `X-Forwarded-For/Proto/Host` cuando la conexión TCP viene de una dirección listada en
`TRUST_PROXY` (IP o CIDR, separadas por coma). Vacío = se ignoran (el rate limit usa la IP del socket).
Se rechazan `true`, `*`, conteos de saltos y `0.0.0.0/0` / `::/0`.

Requisito humano para sandbox/producción: fijar la IP (o la subred mínima) con la que Traefik alcanza el
contenedor `app` en la red que la infraestructura compartida conecte. Si Traefik alcanza la app por el
puerto publicado en loopback, `TRUST_PROXY=127.0.0.1`. Sin ese valor la app funciona, pero todos los
clientes comparten el límite de la IP de Traefik.

## Blobs huérfanos (H4)

Los PNG se escriben antes del `COMMIT`; si la publicación falla, el archivo queda sin referencia. Nunca se
borran en línea. Reconciliación (solo informa salvo `--apply`):

```bash
docker compose --env-file <archivo> -f deploy/compose.yaml run --rm \
  -e BLOB_DIR=/app/data/blobs -v forge_blobs:/app/data/blobs \
  migrate node dist/server/server/db/blob-gc-cli.js            # informe
#   ... blob-gc-cli.js --apply [--grace-hours=24]              # borra huérfanos > gracia
```

Garantías: gracia mínima 1 h (24 h por defecto); revalida referencias de **todas** las organizaciones
como `forge_blob_gc` (rol NOLOGIN sin BYPASSRLS cuyo único privilegio es leer `artifact.sha256`) bajo `pg_advisory_xact_lock` exclusivo, que las publicaciones toman compartido desde
antes de escribir el blob hasta su COMMIT; nunca borra blobs referenciados (publicados o no) ni archivos
que no reconoce. La primera ejecución con `--apply` sobre datos existentes requiere aprobación humana.

## Migraciones y aceptación (F01–F06)

- Las migraciones las aplica `forge_owner` con `migrate-cli` (solo `forge_owner` exacto: rechaza superusuario, BYPASSRLS,
  `forge_app` y cualquier otro rol). Cada archivo y su fila en `public.forge_migrations` se confirman en una sola
  transacción, serializada con `pg_advisory_xact_lock`; un fallo no deja cambios ni registro.
- Las pertenencias entre roles (`forge_public → forge_app`, `forge_definer`/`forge_blob_gc → forge_owner`)
  las crea `01-roles.sh` con `INHERIT FALSE, SET TRUE`: solo permiten `SET ROLE`, no heredan privilegios.
- Cambiar el dueño de una función a `forge_definer` exige `CREATE` temporal en el esquema; la
  migración lo concede y lo retira en la misma transacción. Repetir el patrón en migraciones futuras.
- Aceptación con PostgreSQL 17 real: ver `docs/acceptance.md`.
