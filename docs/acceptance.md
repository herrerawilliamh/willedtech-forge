# Aceptación local de Forge L1 con PostgreSQL 17 real (F03)

Procedimiento reproducible desde Windows con Docker Desktop. No instala nada en el host, no usa
`node_modules` del host ni bases existentes, no publica puertos y no toca el Dockerfile de producción.

```powershell
cd "D:\Aplicaciones NO BORRAR\willedtech-forge"
powershell -ExecutionPolicy Bypass -File scripts\acceptance\forge-acceptance.ps1
```

Qué hace `scripts/acceptance/forge-acceptance.ps1`:

| Paso | Detalle |
|---|---|
| Contexto | Solo `git ls-files -c -o --exclude-standard` (versionados + nuevos no ignorados). Incluye `.env.example` (lo lee `tests/hardening.test.ts`); excluye `.env*` reales, claves, `node_modules`, `dist`, `data`, `graphify-out`. |
| Aislamiento | Red `--internal` (sin salida), PGDATA en `tmpfs`, 0 puertos publicados, contraseñas aleatorias (CSPRNG) que nunca se escriben en el registro. |
| PostgreSQL | `postgres:17` + `deploy/postgres/init/01-roles.sh` → `POSTGRES_INIT`. |
| Node 24 | `npm ci` dentro de un volumen temporal (único paso con salida a internet y **sin** acceso a la red de la base); `typecheck`, `lint`, `build`. |
| Migraciones | `migrate-cli` como `forge_owner` dos veces: aplica `0001`+`0002`, luego `up to date`. Solo `forge_owner` exacto: rechaza superusuario, BYPASSRLS, `forge_app` y cualquier otro rol. |
| Pruebas | Vitest completo con `FORGE_TEST_DATABASE_URL` (forge_app), `FORGE_TEST_OWNER_URL` (forge_owner) y `FORGE_TEST_DISPOSABLE_DB=forge`: S12, RLS, privilegios finales, migradores concurrentes. |
| Compose | `docker compose config --quiet` (nunca sin `--quiet`: imprimiría secretos). |
| Limpieza | Contenedores, red, volumen y carpeta temporal se borran siempre; el registro lo confirma. |

Salida: banderas `POSTGRES_INIT`, `MIGRATION_0001`, `MIGRATION_0002`, `MIGRATION_ATOMICITY`,
`REAL_RLS_ISOLATION`, `REAL_S12_CONCURRENCY`, `FINAL_ROLE_PRIVILEGES`, … y
`POSTGRES_REAL_VERIFIED=YES` solo si todas son PASS. Registro en `%TEMP%\forge-acceptance-<id>.log`.

`tests/concurrency.pg.test.ts` se niega a correr si `current_database()` no coincide con
`FORGE_TEST_DISPOSABLE_DB`, y falla (no se omite) si falta alguna de las tres variables. Sus
fixtures (organizaciones `S12 <id>`) quedan en la base desechable, que el script destruye.
Nunca apuntarla a una base con usuarios reales.

## Fin de línea y modo de ejecución (F06)

- `.gitattributes` fija `*.sh` y `*.sql` a LF en cualquier checkout.
- El índice guarda `deploy/postgres/init/01-roles.sh` como `100755`. En NTFS (Windows o
  `/mnt/<unidad>` en WSL) el sistema de archivos no conserva el bit de ejecución y Git con
  `core.fileMode=true` informa `100755 → 100644` sin que el contenido cambie. Opciones (decisión
  humana, solo en este repositorio, nunca `--global`):
  - `git config core.fileMode false` (ignora el cambio de modo en este clon), o
  - `git update-index --chmod=+x deploy/postgres/init/01-roles.sh` si el índice llegara a perder el `100755`.
- El entrypoint de `postgres` ejecuta los `.sh` con bit de ejecución y hace `source` de los que no
  lo tienen: la inicialización funciona en ambos casos (PASS observado en Windows con `100644`).
