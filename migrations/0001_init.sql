-- Forge by WillEdTech · L1 · migración inicial.
-- SQL explícito (decisión humana 4): roles, RLS y operaciones sensibles no se delegan al ORM.
-- Requiere que existan los roles forge_app (LOGIN, NOBYPASSRLS), forge_public (NOLOGIN)
-- y forge_definer (NOLOGIN, BYPASSRLS), y la pertenencia forge_app → forge_public. Los crea
-- deploy/postgres/init/01-roles.sh (las pertenencias entre roles exigen superusuario: aquí no).
-- La ejecuta forge_owner (nunca superusuario) dentro de UNA transacción (src/server/db/migrate.ts);
-- forge_app nunca es dueño. Sin BEGIN/COMMIT propios: el ejecutor los rechaza.

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS forge;
REVOKE ALL ON SCHEMA forge FROM PUBLIC;
REVOKE ALL ON SCHEMA auth FROM PUBLIC;
GRANT USAGE ON SCHEMA forge TO forge_app, forge_public, forge_definer;
GRANT USAGE ON SCHEMA auth TO forge_app;

-- ── Better Auth (sin tenant_id de dominio, sin RLS: solo lo usa el módulo auth) ──
CREATE TABLE auth."user" (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  email_verified boolean NOT NULL DEFAULT false,
  image text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE auth.session (
  id text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  ip_address text,
  user_agent text,
  user_id text NOT NULL REFERENCES auth."user"(id) ON DELETE CASCADE
);
CREATE TABLE auth.account (
  id text PRIMARY KEY,
  account_id text NOT NULL,
  provider_id text NOT NULL,
  user_id text NOT NULL REFERENCES auth."user"(id) ON DELETE CASCADE,
  access_token text, refresh_token text, id_token text,
  access_token_expires_at timestamptz, refresh_token_expires_at timestamptz,
  scope text, password text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE auth.verification (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  value text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA auth TO forge_app;

-- ── Dominio ──
CREATE TABLE forge.tenant (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE forge.membership (
  tenant_id uuid NOT NULL REFERENCES forge.tenant(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner','editor','viewer')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  PRIMARY KEY (tenant_id, user_id)
);
CREATE INDEX membership_user_idx ON forge.membership (user_id) WHERE status = 'active';

CREATE TABLE forge.resource (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES forge.tenant(id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 80),
  kind text NOT NULL DEFAULT 'diagrama' CHECK (kind IN ('diagrama')),
  engine text NOT NULL DEFAULT 'mermaid' CHECK (engine IN ('mermaid')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, slug),
  UNIQUE (tenant_id, id)
);

CREATE TABLE forge.resource_version (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  resource_id uuid NOT NULL,
  n integer NOT NULL CHECK (n >= 1),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  source text NOT NULL CHECK (octet_length(source) <= 50000),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  UNIQUE (resource_id, n),
  UNIQUE (tenant_id, id),
  -- FK compuesta: una versión nunca puede apuntar a un recurso de otro tenant.
  FOREIGN KEY (tenant_id, resource_id) REFERENCES forge.resource(tenant_id, id) ON DELETE CASCADE
);

-- Artefacto publicado: PNG validado en servidor (decisión 9 / S14). Bytes en BlobStore.
CREATE TABLE forge.artifact (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  version_id uuid NOT NULL,
  variant text NOT NULL CHECK (variant IN ('light','dark')),
  mime text NOT NULL CHECK (mime IN ('image/png')),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 2097152),
  width integer NOT NULL, height integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (version_id, variant),
  FOREIGN KEY (tenant_id, version_id) REFERENCES forge.resource_version(tenant_id, id) ON DELETE CASCADE
);

-- Publicación revocable (decisión 8 / S13): la URL pública se deriva de un token propio,
-- nunca del hash del blob; revocar corta toda solicitud futura de la página y de sus archivos.
CREATE TABLE forge.publication (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  resource_id uuid NOT NULL,
  version_id uuid NOT NULL,
  visibility text NOT NULL CHECK (visibility IN ('public','unlisted')),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  FOREIGN KEY (tenant_id, resource_id) REFERENCES forge.resource(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, version_id) REFERENCES forge.resource_version(tenant_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX publication_one_active_per_resource ON forge.publication (resource_id) WHERE revoked_at IS NULL;

-- ── Inmutabilidad de versiones publicadas (409 en la API) ──
CREATE FUNCTION forge.version_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF OLD.status = 'published' THEN
    RAISE EXCEPTION 'published version is immutable' USING ERRCODE = 'P0409';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION forge.version_immutable() FROM PUBLIC;
CREATE TRIGGER resource_version_immutable BEFORE UPDATE OR DELETE ON forge.resource_version
  FOR EACH ROW EXECUTE FUNCTION forge.version_immutable();
-- Nota: DELETE de versión publicada también se bloquea; el borrado del recurso entero
-- (CASCADE) se gestiona en L2 con retirada explícita.

-- ── S11: función de membresía NO recursiva ──
-- SECURITY INVOKER: se evalúa con la política de membership, que NO llama a esta función.
CREATE FUNCTION forge.app_is_member(t uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM forge.membership m
    WHERE m.tenant_id = t
      AND m.user_id = current_setting('app.user_id', true)
      AND m.status = 'active')
$$;
REVOKE ALL ON FUNCTION forge.app_is_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION forge.app_is_member(uuid) TO forge_app;

CREATE FUNCTION forge.app_tenant() RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT nullif(current_setting('app.tenant_id', true), '')::uuid
$$;
REVOKE ALL ON FUNCTION forge.app_tenant() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION forge.app_tenant() TO forge_app, forge_public;

-- ── Única operación privilegiada: crear tenant + primera membresía owner ──
-- S11: propietario sin login (forge_definer), search_path fijo, nombres cualificados,
-- EXECUTE revocado a PUBLIC y concedido solo a forge_app.
CREATE FUNCTION forge.create_tenant(p_name text) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_user text := nullif(current_setting('app.user_id', true), '');
  v_id uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'app.user_id not set' USING ERRCODE = '42501';
  END IF;
  INSERT INTO forge.tenant (name) VALUES (p_name) RETURNING id INTO v_id;
  INSERT INTO forge.membership (tenant_id, user_id, role) VALUES (v_id, v_user, 'owner');
  RETURN v_id;
END $$;
-- Privilegios de EXECUTE mientras forge_owner aún es dueño (tras el cambio de dueño ya no lo
-- es: su pertenencia a forge_definer es INHERIT FALSE). ALTER OWNER traslada estos ACL al nuevo dueño.
REVOKE ALL ON FUNCTION forge.create_tenant(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION forge.create_tenant(text) TO forge_app;
GRANT SELECT, INSERT ON forge.tenant, forge.membership TO forge_definer;
-- F01: PostgreSQL exige que el nuevo dueño tenga CREATE en el esquema de la función
-- (https://www.postgresql.org/docs/17/sql-alterfunction.html). Se concede y se retira dentro de la
-- misma transacción de la migración: ninguna otra sesión llega a ver el privilegio.
-- Cualquier migración futura que reemplace esta función debe repetir el mismo patrón.
GRANT CREATE ON SCHEMA forge TO forge_definer;
ALTER FUNCTION forge.create_tenant(text) OWNER TO forge_definer;
REVOKE CREATE ON SCHEMA forge FROM forge_definer;

-- ── Privilegios del runtime ──
GRANT SELECT ON forge.tenant TO forge_app;
GRANT SELECT, UPDATE ON forge.membership TO forge_app;
GRANT SELECT, INSERT, UPDATE ON forge.resource TO forge_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON forge.resource_version TO forge_app;
GRANT SELECT, INSERT ON forge.artifact TO forge_app;
GRANT SELECT, INSERT, UPDATE ON forge.publication TO forge_app;
GRANT SELECT ON forge.publication, forge.artifact, forge.resource_version, forge.resource TO forge_public;
-- La pertenencia forge_app → forge_public (WITH INHERIT FALSE, SET TRUE) la crea 01-roles.sh:
-- conceder roles exige ADMIN OPTION, que forge_owner no tiene (fallaba en PostgreSQL real).

-- ── RLS: ENABLE + FORCE en todas las tablas de dominio (I2) ──
ALTER TABLE forge.tenant ENABLE ROW LEVEL SECURITY;           ALTER TABLE forge.tenant FORCE ROW LEVEL SECURITY;
ALTER TABLE forge.membership ENABLE ROW LEVEL SECURITY;       ALTER TABLE forge.membership FORCE ROW LEVEL SECURITY;
ALTER TABLE forge.resource ENABLE ROW LEVEL SECURITY;         ALTER TABLE forge.resource FORCE ROW LEVEL SECURITY;
ALTER TABLE forge.resource_version ENABLE ROW LEVEL SECURITY; ALTER TABLE forge.resource_version FORCE ROW LEVEL SECURITY;
ALTER TABLE forge.artifact ENABLE ROW LEVEL SECURITY;         ALTER TABLE forge.artifact FORCE ROW LEVEL SECURITY;
ALTER TABLE forge.publication ENABLE ROW LEVEL SECURITY;      ALTER TABLE forge.publication FORCE ROW LEVEL SECURITY;

-- Definer: solo lo que necesita create_tenant (BYPASSRLS ya lo exime; políticas explícitas por claridad).
CREATE POLICY definer_all_tenant ON forge.tenant TO forge_definer USING (true) WITH CHECK (true);
CREATE POLICY definer_all_membership ON forge.membership TO forge_definer USING (true) WITH CHECK (true);

-- tenant: visible solo para miembros activos.
CREATE POLICY app_tenant_select ON forge.tenant FOR SELECT TO forge_app
  USING (forge.app_is_member(id));

-- S11: membership NUNCA invoca app_is_member() ni consulta membership → sin recursión.
-- Cada usuario ve sus propias filas; el owner de la transacción ve las del tenant activo
-- (app.role lo fija únicamente withTenantTransaction a partir de la membresía leída).
CREATE POLICY app_membership_select ON forge.membership FOR SELECT TO forge_app
  USING (user_id = current_setting('app.user_id', true)
         OR (tenant_id = forge.app_tenant() AND current_setting('app.role', true) = 'owner'));
CREATE POLICY app_membership_update ON forge.membership FOR UPDATE TO forge_app
  USING (tenant_id = forge.app_tenant() AND current_setting('app.role', true) = 'owner')
  WITH CHECK (tenant_id = forge.app_tenant());

-- Tablas con tenant_id: tenant activo + membresía activa en cada sentencia (S12).
CREATE POLICY app_resource_all ON forge.resource FOR ALL TO forge_app
  USING (tenant_id = forge.app_tenant() AND forge.app_is_member(tenant_id))
  WITH CHECK (tenant_id = forge.app_tenant() AND forge.app_is_member(tenant_id));
CREATE POLICY app_version_all ON forge.resource_version FOR ALL TO forge_app
  USING (tenant_id = forge.app_tenant() AND forge.app_is_member(tenant_id))
  WITH CHECK (tenant_id = forge.app_tenant() AND forge.app_is_member(tenant_id));
CREATE POLICY app_artifact_all ON forge.artifact FOR ALL TO forge_app
  USING (tenant_id = forge.app_tenant() AND forge.app_is_member(tenant_id))
  WITH CHECK (tenant_id = forge.app_tenant() AND forge.app_is_member(tenant_id));
CREATE POLICY app_publication_all ON forge.publication FOR ALL TO forge_app
  USING (tenant_id = forge.app_tenant() AND forge.app_is_member(tenant_id))
  WITH CHECK (tenant_id = forge.app_tenant() AND forge.app_is_member(tenant_id));

-- Entrega pública (forge_public, sin sesión): solo publicaciones vigentes, por hash de token.
CREATE POLICY public_publication ON forge.publication FOR SELECT TO forge_public
  USING (revoked_at IS NULL AND token_hash = current_setting('app.pub_token_hash', true));
CREATE POLICY public_version ON forge.resource_version FOR SELECT TO forge_public
  USING (EXISTS (SELECT 1 FROM forge.publication p WHERE p.version_id = resource_version.id));
CREATE POLICY public_artifact ON forge.artifact FOR SELECT TO forge_public
  USING (EXISTS (SELECT 1 FROM forge.publication p WHERE p.version_id = artifact.version_id));
CREATE POLICY public_resource ON forge.resource FOR SELECT TO forge_public
  USING (EXISTS (SELECT 1 FROM forge.publication p WHERE p.resource_id = resource.id));
