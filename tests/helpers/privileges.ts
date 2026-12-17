import type { Queryable } from '../../src/server/db/client.js';

/**
 * F05: verificador de privilegios finales por catálogo. Sirve igual para PGlite y para
 * PostgreSQL 17 real (solo lee catálogos). Devuelve la lista de violaciones; [] = conforme.
 * Revisa privilegios EFECTIVOS (pg_has_role / has_*_privilege, que incluyen pertenencias y
 * PUBLIC), no solo los GRANT directos.
 */
const ROLES = ['forge_owner', 'forge_app', 'forge_public', 'forge_definer', 'forge_blob_gc'] as const;
const PRIVILEGED = ['forge_owner', 'forge_definer', 'forge_blob_gc', 'pg_read_all_data', 'pg_write_all_data', 'pg_database_owner'];
const UNPRIVILEGED = ['forge_app', 'forge_public', 'forge_definer', 'forge_blob_gc'];

/** Atributos esperados: [login, bypassrls]; ninguno superusuario, CREATEROLE ni CREATEDB. */
const ATTRS: Record<string, [boolean, boolean]> = {
  forge_owner: [true, false],
  forge_app: [true, false],
  forge_public: [false, false],
  forge_definer: [false, true],
  forge_blob_gc: [false, false],
};

/** Pertenencias exactas (rol concedido ← miembro), todas sin ADMIN, sin INHERIT y con SET. */
const MEMBERSHIPS = ['forge_blob_gc<-forge_owner', 'forge_definer<-forge_owner', 'forge_public<-forge_app'];

/** ACL exactos de tabla (relacl) por rol en los esquemas forge, auth y public. */
const AUTH_RW = ['DELETE', 'INSERT', 'SELECT', 'UPDATE'];
const TABLE_ACL: Record<string, Record<string, string[]>> = {
  forge_app: {
    'forge.tenant': ['SELECT'],
    'forge.membership': ['SELECT', 'UPDATE'],
    'forge.resource': ['INSERT', 'SELECT', 'UPDATE'],
    'forge.resource_version': ['DELETE', 'INSERT', 'SELECT', 'UPDATE'],
    'forge.artifact': ['INSERT', 'SELECT'],
    'forge.publication': ['INSERT', 'SELECT', 'UPDATE'],
    'auth.user': AUTH_RW, 'auth.session': AUTH_RW, 'auth.account': AUTH_RW, 'auth.verification': AUTH_RW,
  },
  forge_public: {
    'forge.publication': ['SELECT'], 'forge.artifact': ['SELECT'],
    'forge.resource_version': ['SELECT'], 'forge.resource': ['SELECT'],
  },
  forge_definer: { 'forge.tenant': ['INSERT', 'SELECT'], 'forge.membership': ['INSERT', 'SELECT'] },
  forge_blob_gc: {},
};
/** ACL de columna (attacl): solo forge_blob_gc → SELECT(artifact.sha256). */
const COLUMN_ACL = ['forge_blob_gc:forge.artifact.sha256:SELECT'];
const FORGE_TABLES = ['artifact', 'membership', 'publication', 'resource', 'resource_version', 'tenant'];

type Row = Record<string, unknown>;
const eq = (a: string[], b: string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

export async function privilegeViolations(q: Queryable): Promise<string[]> {
  const out: string[] = [];
  const rows = async <T extends Row>(sql: string, p: unknown[] = []) => (await q.query<T>(sql, p)).rows;

  // 1. Atributos de los cinco roles.
  const attrs = await rows<{ rolname: string; rolcanlogin: boolean; rolbypassrls: boolean; rolsuper: boolean; rolcreaterole: boolean; rolcreatedb: boolean }>(
    'SELECT rolname, rolcanlogin, rolbypassrls, rolsuper, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = ANY($1)', [ROLES]);
  for (const r of ROLES) {
    const a = attrs.find((x) => x.rolname === r);
    if (!a) { out.push(`role ${r} missing`); continue; }
    const [login, bypass] = ATTRS[r]!;
    if (a.rolcanlogin !== login) out.push(`${r}: rolcanlogin=${a.rolcanlogin}`);
    if (a.rolbypassrls !== bypass) out.push(`${r}: rolbypassrls=${a.rolbypassrls}`);
    if (a.rolsuper || a.rolcreaterole || a.rolcreatedb) out.push(`${r}: superuser/createrole/createdb`);
  }

  // 2. Pertenencias exactas entre roles (cualquier pertenencia que involucre un rol forge_*).
  const mem = await rows<{ g: string; m: string; admin_option: boolean; inherit_option: boolean; set_option: boolean }>(
    `SELECT g.rolname AS g, m.rolname AS m, am.admin_option, am.inherit_option, am.set_option
       FROM pg_auth_members am JOIN pg_roles g ON g.oid = am.roleid JOIN pg_roles m ON m.oid = am.member
      WHERE g.rolname LIKE 'forge\\_%' OR m.rolname LIKE 'forge\\_%'`);
  const memKeys = mem.map((r) => `${r.g}<-${r.m}`);
  if (!eq(memKeys, MEMBERSHIPS)) out.push(`memberships: ${memKeys.sort().join(', ')}`);
  for (const r of mem) {
    if (r.admin_option || r.inherit_option || !r.set_option) out.push(`membership ${r.g}<-${r.m}: admin=${r.admin_option} inherit=${r.inherit_option} set=${r.set_option}`);
  }

  // 3. Privilegios efectivos de rol: forge_app no hereda ni puede asumir roles privilegiados.
  for (const target of PRIVILEGED) {
    const [r] = await rows<{ usage: boolean; member: boolean; set: boolean }>(
      "SELECT pg_has_role('forge_app', $1, 'USAGE') AS usage, pg_has_role('forge_app', $1, 'MEMBER') AS member, pg_has_role('forge_app', $1, 'SET') AS set", [target]);
    if (r!.usage || r!.member || r!.set) out.push(`forge_app can use/assume ${target}`);
  }
  const [pub] = await rows<{ usage: boolean; set: boolean }>(
    "SELECT pg_has_role('forge_app', 'forge_public', 'USAGE') AS usage, pg_has_role('forge_app', 'forge_public', 'SET') AS set");
  if (pub!.usage || !pub!.set) out.push(`forge_app→forge_public: usage=${pub!.usage} set=${pub!.set} (esperado false/true)`);
  for (const target of ['forge_definer', 'forge_blob_gc']) {
    const [r] = await rows<{ usage: boolean }>("SELECT pg_has_role('forge_owner', $1, 'USAGE') AS usage", [target]);
    if (r!.usage) out.push(`forge_owner inherits ${target}`);
  }

  // 4. Propiedad: base, esquemas, relaciones y funciones.
  const [db] = await rows<{ owner: string }>('SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = current_database()');
  if (db!.owner !== 'forge_owner') out.push(`database owner ${db!.owner}`);
  const schemas = await rows<{ nspname: string; owner: string }>(
    "SELECT nspname, pg_get_userbyid(nspowner) AS owner FROM pg_namespace WHERE nspname IN ('forge','auth')");
  for (const s of ['forge', 'auth']) {
    const o = schemas.find((x) => x.nspname === s)?.owner;
    if (o !== 'forge_owner') out.push(`schema ${s} owner ${o}`);
  }
  const rels = await rows<{ rel: string; owner: string }>(
    `SELECT n.nspname || '.' || c.relname AS rel, pg_get_userbyid(c.relowner) AS owner
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('forge','auth','public') AND c.relkind IN ('r','p','v','m','S','f')`);
  for (const r of rels) if (r.owner !== 'forge_owner') out.push(`relation ${r.rel} owner ${r.owner}`);
  if (!rels.some((r) => r.rel === 'public.forge_migrations')) out.push('public.forge_migrations missing');
  const fns = await rows<{ fn: string; owner: string; secdef: boolean; config: string[] | null; public_exec: boolean }>(
    `SELECT p.oid::regprocedure::text AS fn, pg_get_userbyid(p.proowner) AS owner, p.prosecdef AS secdef,
            p.proconfig AS config,
            (p.proacl IS NULL OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE')) AS public_exec
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('forge','auth')`);
  for (const f of fns) {
    const isCreate = f.fn === 'forge.create_tenant(text)';
    if (f.owner !== (isCreate ? 'forge_definer' : 'forge_owner')) out.push(`function ${f.fn} owner ${f.owner}`);
    if (f.secdef !== isCreate) out.push(`function ${f.fn} security definer=${f.secdef}`);
    if (!(f.config ?? []).some((c) => /^search_path=pg_catalog, ?pg_temp$/.test(c))) out.push(`function ${f.fn} without safe search_path`);
    if (f.public_exec) out.push(`function ${f.fn} executable by PUBLIC`);
  }
  if (!fns.some((f) => f.fn === 'forge.create_tenant(text)')) out.push('forge.create_tenant(text) missing');
  const [ct] = await rows<{ app: boolean; pub: boolean; gc: boolean }>(
    `SELECT has_function_privilege('forge_app', 'forge.create_tenant(text)', 'EXECUTE') AS app,
            has_function_privilege('forge_public', 'forge.create_tenant(text)', 'EXECUTE') AS pub,
            has_function_privilege('forge_blob_gc', 'forge.create_tenant(text)', 'EXECUTE') AS gc`);
  if (!ct!.app || ct!.pub || ct!.gc) out.push(`create_tenant EXECUTE app=${ct!.app} public=${ct!.pub} blob_gc=${ct!.gc}`);

  // 5. CREATE en esquemas: solo forge_owner (forge_definer NO conserva el CREATE de F01).
  for (const role of UNPRIVILEGED) for (const s of ['forge', 'auth', 'public']) {
    const [r] = await rows<{ c: boolean }>('SELECT has_schema_privilege($1, $2, \'CREATE\') AS c', [role, s]);
    if (r!.c) out.push(`${role} has CREATE on schema ${s}`);
  }
  for (const s of ['forge', 'auth', 'public']) {
    const [r] = await rows<{ n: number }>(
      "SELECT count(*)::int AS n FROM pg_namespace n, aclexplode(n.nspacl) a WHERE n.nspname = $1 AND a.grantee = 0", [s]);
    if (r!.n > 0) out.push(`schema ${s} has PUBLIC privileges`);
  }

  // 6. ACL exactos de tabla y columna; nada concedido a PUBLIC.
  const acl = await rows<{ grantee: string; rel: string; priv: string }>(
    `SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
            n.nspname || '.' || c.relname AS rel, a.privilege_type AS priv
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(c.relacl) a
      WHERE n.nspname IN ('forge','auth','public') AND a.grantee <> c.relowner`);
  if (acl.some((a) => a.grantee === 'PUBLIC')) out.push('table privileges granted to PUBLIC');
  for (const [role, expected] of Object.entries(TABLE_ACL)) {
    const got: Record<string, string[]> = {};
    for (const a of acl.filter((x) => x.grantee === role)) (got[a.rel] ??= []).push(a.priv);
    const keys = new Set([...Object.keys(got), ...Object.keys(expected)]);
    for (const k of keys) if (!eq(got[k] ?? [], expected[k] ?? [])) out.push(`${role} on ${k}: [${(got[k] ?? []).sort()}] expected [${(expected[k] ?? []).sort()}]`);
  }
  const unexpectedGrantee = acl.filter((a) => a.grantee !== 'PUBLIC' && !(a.grantee in TABLE_ACL));
  for (const a of unexpectedGrantee) out.push(`unexpected grantee ${a.grantee} on ${a.rel}`);
  const cols = await rows<{ k: string }>(
    `SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END || ':' || n.nspname || '.' || c.relname || '.' || att.attname || ':' || a.privilege_type AS k
       FROM pg_attribute att JOIN pg_class c ON c.oid = att.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace,
            aclexplode(att.attacl) a
      WHERE n.nspname IN ('forge','auth','public') AND att.attacl IS NOT NULL`);
  if (!eq(cols.map((c) => c.k), COLUMN_ACL)) out.push(`column privileges: ${cols.map((c) => c.k).sort().join(', ')}`);
  const [mig] = await rows<{ s: boolean; i: boolean }>(
    "SELECT has_table_privilege('forge_app', 'public.forge_migrations', 'SELECT') AS s, has_table_privilege('forge_app', 'public.forge_migrations', 'INSERT') AS i");
  if (mig!.s || mig!.i) out.push('forge_app can access public.forge_migrations');
  const [ins] = await rows<{ i: boolean; d: boolean }>(
    "SELECT has_table_privilege('forge_app', 'forge.membership', 'INSERT') AS i, has_table_privilege('forge_app', 'forge.membership', 'DELETE') AS d");
  if (ins!.i || ins!.d) out.push('forge_app can INSERT/DELETE membership');

  // 7. RLS: ENABLE + FORCE en todas las tablas de dominio; membership sin recursión (S11).
  const rls = await rows<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
    "SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'forge' AND c.relkind = 'r'");
  if (!eq(rls.map((r) => r.relname), FORGE_TABLES)) out.push(`forge tables: ${rls.map((r) => r.relname).sort().join(', ')}`);
  for (const r of rls) if (!r.relrowsecurity || !r.relforcerowsecurity) out.push(`forge.${r.relname} without ENABLE+FORCE RLS`);
  const rec = await rows<{ policyname: string }>(
    `SELECT policyname FROM pg_policies WHERE schemaname = 'forge' AND tablename = 'membership'
        AND (coalesce(qual, '') ~ '(app_is_member|forge\\.membership)' OR coalesce(with_check, '') ~ '(app_is_member|forge\\.membership)')`);
  for (const r of rec) out.push(`recursive membership policy ${r.policyname}`);
  return out;
}
