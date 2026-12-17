-- H4: el recolector de blobs huérfanos (src/server/db/blob-gc-cli.ts) lee referencias con el rol
-- dedicado forge_blob_gc (NOLOGIN, NOBYPASSRLS; lo crea deploy/postgres/init/01-roles.sh).
-- Único privilegio: SELECT de la columna sha256 de forge.artifact, en todas las organizaciones.
-- forge_definer queda limitado a lo que necesita create_tenant (S11).
REVOKE ALL ON forge.artifact FROM forge_definer;
REVOKE SELECT (sha256) ON forge.artifact FROM forge_definer;
GRANT USAGE ON SCHEMA forge TO forge_blob_gc;
GRANT SELECT (sha256) ON forge.artifact TO forge_blob_gc;
CREATE POLICY blob_gc_read_artifact ON forge.artifact FOR SELECT TO forge_blob_gc USING (true);
