#!/usr/bin/env bash
# Crea los roles de Forge en el primer arranque de PostgreSQL.
#   forge_owner   LOGIN, dueño de la base y de los esquemas (solo migraciones)
#   forge_app     LOGIN NOBYPASSRLS (la aplicación; nunca dueño)
#   forge_public  NOLOGIN (lecturas públicas vía SET ROLE)
#   forge_definer NOLOGIN BYPASSRLS (dueño de funciones SECURITY DEFINER, S11)
#   forge_blob_gc NOLOGIN NOBYPASSRLS (recolector de blobs, H4: solo SELECT de artifact.sha256)
set -euo pipefail
: "${FORGE_OWNER_PASSWORD:?}" "${FORGE_APP_PASSWORD:?}"
# H1: falla de forma segura ante contraseñas cortas o de ejemplo (sin imprimir su valor).
for var in POSTGRES_PASSWORD FORGE_OWNER_PASSWORD FORGE_APP_PASSWORD; do
  val="${!var:-}"
  lower="${val,,}"
  if [ "${#val}" -lt 16 ] || [[ "$lower" == *cambia-esto* || "$lower" == *changeme* || "$lower" == *password* ]]; then
    echo "01-roles.sh: $var is missing, shorter than 16 characters or a placeholder" >&2
    exit 1
  fi
done
# H1: las tres contraseñas deben ser distintas entre sí (las tres parejas).
if [ "$FORGE_OWNER_PASSWORD" = "$FORGE_APP_PASSWORD" ] \
  || [ "$POSTGRES_PASSWORD" = "$FORGE_APP_PASSWORD" ] \
  || [ "$POSTGRES_PASSWORD" = "$FORGE_OWNER_PASSWORD" ]; then
  echo "01-roles.sh: each role needs its own password" >&2
  exit 1
fi
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -v owner_pw="$FORGE_OWNER_PASSWORD" -v app_pw="$FORGE_APP_PASSWORD" <<'SQL'
CREATE ROLE forge_owner LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD :'owner_pw';
CREATE ROLE forge_app LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'app_pw';
CREATE ROLE forge_public NOLOGIN NOBYPASSRLS;
CREATE ROLE forge_definer NOLOGIN BYPASSRLS;
CREATE ROLE forge_blob_gc NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
-- F05: pertenencias solo para SET ROLE, sin heredar privilegios ni políticas (PostgreSQL >= 16).
-- forge_app no hereda las políticas TO forge_public; forge_owner no hereda forge_definer ni forge_blob_gc.
GRANT forge_public TO forge_app WITH INHERIT FALSE, SET TRUE;
GRANT forge_definer TO forge_owner WITH INHERIT FALSE, SET TRUE;
GRANT forge_blob_gc TO forge_owner WITH INHERIT FALSE, SET TRUE;
ALTER DATABASE forge OWNER TO forge_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO forge_owner;
SQL
