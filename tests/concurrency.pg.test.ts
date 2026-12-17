import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPgDatabase, type Database, type Queryable } from '../src/server/db/client.js';
import { migrate } from '../src/server/db/migrate.js';
import { NotFoundError, withPublicTransaction, withTenantTransaction, withUserTransaction } from '../src/server/db/tx.js';
import { privilegeViolations } from './helpers/privileges.js';

/**
 * PostgreSQL REAL (no PGlite): S12 con dos conexiones distintas, aislamiento RLS, privilegios
 * finales y migradores concurrentes. Solo corre contra una base DESECHABLE (la crea
 * scripts/acceptance/forge-acceptance.ps1 en un contenedor temporal). Variables:
 *   FORGE_TEST_DATABASE_URL  login forge_app
 *   FORGE_TEST_OWNER_URL     login forge_owner (fixtures vía SET LOCAL ROLE forge_definer)
 *   FORGE_TEST_DISPOSABLE_DB nombre exacto de la base desechable (se compara con current_database())
 * Sin las tres variables la suite se omite (queda NO_VERIFICADO); con alguna incompleta, FALLA.
 */
const APP = process.env.FORGE_TEST_DATABASE_URL;
const OWNER = process.env.FORGE_TEST_OWNER_URL;
const DISPOSABLE = process.env.FORGE_TEST_DISPOSABLE_DB;
const any = Boolean(APP || OWNER || DISPOSABLE);

const rid = randomBytes(6).toString('hex');
const ADMIN = `s12-admin-${rid}`, EDITOR = `s12-editor-${rid}`, OTHER = `s12-other-${rid}`;

let db: Database; let owner: pg.Client;
let tenant: string; let otherTenant: string; let privateRes: string; let otherRes: string;

/** Fixture privilegiada mínima: membresía insertada por forge_definer (forge_app no puede). */
async function addMembership(t: string, user: string, role: string) {
  await owner.query('BEGIN');
  try {
    await owner.query('SET LOCAL ROLE forge_definer');
    const r = await owner.query('INSERT INTO forge.membership (tenant_id, user_id, role) VALUES ($1,$2,$3) RETURNING user_id', [t, user, role]);
    if (r.rowCount !== 1) throw new Error('fixture membership not inserted');
    await owner.query('COMMIT');
  } catch (e) { await owner.query('ROLLBACK'); throw e; }
}

/** Revocación / restauración con el contexto autorizado del administrador. Exige exactamente 1 fila. */
async function setMembershipStatus(user: string, status: 'active' | 'revoked') {
  return withTenantTransaction(db, ADMIN, tenant, async ({ tx, role }) => {
    expect(role).toBe('owner');
    await tx.query("SET LOCAL lock_timeout = '2s'");
    await tx.query("SET LOCAL statement_timeout = '5s'");
    const r = await tx.query<{ user_id: string; pid: number }>(
      `UPDATE forge.membership SET status = $3, revoked_at = CASE WHEN $3 = 'revoked' THEN now() END
        WHERE tenant_id = $1 AND user_id = $2 AND status <> $3 RETURNING user_id, pg_backend_pid() AS pid`,
      [tenant, user, status]);
    if (r.rows.length !== 1) throw new Error(`membership ${status}: expected exactly 1 row, got ${r.rows.length}`);
    return r.rows[0]!.pid;
  });
}

const pid = async (c: Queryable) => (await c.query<{ p: number }>('SELECT pg_backend_pid() AS p')).rows[0]!.p;
const seesPrivate = async (tx: Queryable, id: string) => (await tx.query('SELECT id FROM forge.resource WHERE id = $1', [id])).rows.length;

describe.skipIf(!any)('PostgreSQL 17 real (base desechable)', () => {
  beforeAll(async () => {
    if (!APP || !OWNER || !DISPOSABLE) throw new Error('FORGE_TEST_DATABASE_URL, FORGE_TEST_OWNER_URL and FORGE_TEST_DISPOSABLE_DB are all required');
    owner = new pg.Client({ connectionString: OWNER });
    await owner.connect();
    const [o] = (await owner.query<{ db: string; u: string; v: number }>(
      "SELECT current_database() AS db, session_user AS u, current_setting('server_version_num')::int AS v")).rows;
    if (o!.db !== DISPOSABLE) throw new Error('refusing to run: current_database() is not FORGE_TEST_DISPOSABLE_DB');
    expect(o!.u).toBe('forge_owner');
    expect(o!.v).toBeGreaterThanOrEqual(170000);
    db = await createPgDatabase(APP, 4);
    const [a] = await db.withConnection(async (c) => (await c.query<{ db: string; u: string; s: string }>(
      "SELECT current_database() AS db, session_user AS u, current_setting('is_superuser') AS s")).rows);
    expect(a).toEqual({ db: DISPOSABLE, u: 'forge_app', s: 'off' });

    // Fixtures controlados: organización (admin = owner vía create_tenant), editor y recurso privado.
    tenant = await withUserTransaction(db, ADMIN, async (tx) =>
      (await tx.query<{ id: string }>('SELECT forge.create_tenant($1) AS id', [`S12 ${rid}`])).rows[0]!.id);
    await addMembership(tenant, EDITOR, 'editor');
    privateRes = await withTenantTransaction(db, EDITOR, tenant, async ({ tx }) =>
      (await tx.query<{ id: string }>('INSERT INTO forge.resource (tenant_id, slug, title, created_by) VALUES ($1,$2,$3,$4) RETURNING id',
        [tenant, `s12-${rid}`, 'S12 privado', EDITOR])).rows[0]!.id);
    otherTenant = await withUserTransaction(db, OTHER, async (tx) =>
      (await tx.query<{ id: string }>('SELECT forge.create_tenant($1) AS id', [`S12 other ${rid}`])).rows[0]!.id);
    otherRes = await withTenantTransaction(db, OTHER, otherTenant, async ({ tx }) =>
      (await tx.query<{ id: string }>('INSERT INTO forge.resource (tenant_id, slug, title, created_by) VALUES ($1,$2,$3,$4) RETURNING id',
        [otherTenant, `other-${rid}`, 'otro', OTHER])).rows[0]!.id);
  });
  afterAll(async () => {
    await db?.close();
    await owner?.end();
  });

  it('privilegios finales exactos (catálogo de PostgreSQL real)', async () => {
    expect(await privilegeViolations(owner)).toEqual([]);
  });

  it('S12: revocación concurrente desde otra conexión aplica a la siguiente sentencia del editor', async () => {
    // El recurso es privado: no tiene publicación.
    await withTenantTransaction(db, EDITOR, tenant, async ({ tx }) => {
      expect((await tx.query('SELECT 1 FROM forge.publication WHERE resource_id = $1', [privateRes])).rows).toHaveLength(0);
    });
    await withTenantTransaction(db, EDITOR, tenant, async ({ tx, role }) => {
      expect(role).toBe('editor');
      expect((await tx.query<{ i: string }>('SHOW transaction_isolation')).rows[0]).toEqual({ transaction_isolation: 'read committed' });
      expect(await seesPrivate(tx, privateRes)).toBe(1); // acceso real antes de revocar
      const editorPid = await pid(tx);
      const t0 = Date.now();
      const adminPid = await setMembershipStatus(EDITOR, 'revoked'); // otra conexión, confirma (COMMIT)
      expect(Date.now() - t0).toBeLessThan(2000); // no quedó bloqueada por la transacción del editor
      expect(adminPid).not.toBe(editorPid); // dos conexiones PostgreSQL distintas
      expect(await seesPrivate(tx, privateRes)).toBe(0); // siguiente sentencia, misma transacción
    });
    await expect(withTenantTransaction(db, EDITOR, tenant, async () => 'x')).rejects.toBeInstanceOf(NotFoundError);
    // Una revocación inexistente o repetida FALLA (nunca un falso PASS).
    await expect(setMembershipStatus(EDITOR, 'revoked')).rejects.toThrow(/exactly 1 row, got 0/);
    await expect(setMembershipStatus(`nobody-${rid}`, 'revoked')).rejects.toThrow(/exactly 1 row, got 0/);
    // Restauración comprobada: exactamente 1 fila y el editor vuelve a ver el recurso.
    await setMembershipStatus(EDITOR, 'active');
    expect(await withTenantTransaction(db, EDITOR, tenant, async ({ tx }) => seesPrivate(tx, privateRes))).toBe(1);
  });

  it('aislamiento entre organizaciones y denegación por defecto sin contexto', async () => {
    await withTenantTransaction(db, EDITOR, tenant, async ({ tx }) => {
      expect(await seesPrivate(tx, otherRes)).toBe(0);
      expect((await tx.query('SELECT 1 FROM forge.tenant WHERE id = $1', [otherTenant])).rows).toHaveLength(0);
      await expect(tx.query('INSERT INTO forge.resource (tenant_id, slug, title, created_by) VALUES ($1,$2,$3,$4)',
        [otherTenant, `x-${rid}`, 'x', EDITOR])).rejects.toThrow(/row-level security/);
    });
    await expect(withTenantTransaction(db, EDITOR, otherTenant, async () => 'x')).rejects.toBeInstanceOf(NotFoundError);
    await db.withConnection(async (c) => {
      for (const t of ['tenant', 'membership', 'resource', 'resource_version', 'artifact', 'publication']) {
        expect((await c.query(`SELECT 1 FROM forge.${t}`)).rows, t).toHaveLength(0);
      }
    });
  });

  it('sin contexto residual tras COMMIT ni tras ROLLBACK (misma conexión)', async () => {
    const one = await createPgDatabase(APP!, 1);
    try {
      await withTenantTransaction(one, EDITOR, tenant, async ({ tx }) => { expect(await seesPrivate(tx, privateRes)).toBe(1); });
      await expect(withTenantTransaction(one, EDITOR, tenant, async () => { throw new Error('rollback'); })).rejects.toThrow('rollback');
      await one.withConnection(async (c) => {
        const [r] = (await c.query<Record<string, string | null>>(
          "SELECT current_user AS u, current_setting('app.user_id', true) AS a, current_setting('app.tenant_id', true) AS t, current_setting('app.role', true) AS r")).rows;
        expect(r!.u).toBe('forge_app');
        for (const k of ['a', 't', 'r']) expect(r![k] ?? '', k).toBe('');
        expect(await seesPrivate(c, privateRes)).toBe(0);
      });
    } finally { await one.close(); }
  });

  it('forge_app (login real) no puede asumir roles privilegiados', async () => {
    await db.withConnection(async (c) => {
      for (const role of ['forge_owner', 'forge_definer', 'forge_blob_gc', 'postgres']) {
        await expect(c.query(`SET ROLE ${role}`), role).rejects.toThrow(/permission denied|does not exist/);
      }
      await expect(c.query('SELECT * FROM public.forge_migrations')).rejects.toThrow(/permission denied/);
    });
  });

  it('publicación revocada: la página y sus archivos dejan de ser visibles', async () => {
    const token = randomBytes(32).toString('hex');
    const ver = await withTenantTransaction(db, EDITOR, tenant, async ({ tx }) => {
      const v = (await tx.query<{ id: string }>(
        "INSERT INTO forge.resource_version (tenant_id, resource_id, n, status, source, created_by, published_at) VALUES ($1,$2,1,'published','graph TD; a-->b',$3, now()) RETURNING id",
        [tenant, privateRes, EDITOR])).rows[0]!.id;
      await tx.query("INSERT INTO forge.publication (tenant_id, resource_id, version_id, visibility, token_hash, created_by) VALUES ($1,$2,$3,'unlisted',$4,$5)",
        [tenant, privateRes, v, token, EDITOR]);
      return v;
    });
    const visible = () => withPublicTransaction(db, token, async (tx) => ({
      pub: (await tx.query('SELECT 1 FROM forge.publication')).rows.length,
      ver: (await tx.query('SELECT 1 FROM forge.resource_version WHERE id = $1', [ver])).rows.length,
      res: (await tx.query('SELECT 1 FROM forge.resource WHERE id = $1', [privateRes])).rows.length,
    }));
    expect(await visible()).toEqual({ pub: 1, ver: 1, res: 1 });
    expect(await withPublicTransaction(db, 'f'.repeat(64), async (tx) => (await tx.query('SELECT 1 FROM forge.publication')).rows.length)).toBe(0);
    await withTenantTransaction(db, EDITOR, tenant, async ({ tx }) => {
      const r = await tx.query('UPDATE forge.publication SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL RETURNING id', [token]);
      expect(r.rows).toHaveLength(1);
    });
    expect(await visible()).toEqual({ pub: 0, ver: 0, res: 0 });
  });

  it('F04: migradores concurrentes en dos conexiones aplican cada archivo una sola vez', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'forge-mig-pg-'));
    const t1 = `acc_${rid}_a`, t2 = `acc_${rid}_b`;
    const f1 = `9901_acc_${rid}.sql`, f2 = `9902_acc_${rid}.sql`;
    await writeFile(join(dir, f1), `CREATE TABLE public.${t1} (i int); SELECT pg_sleep(0.5);`);
    await writeFile(join(dir, f2), `CREATE TABLE public.${t2} (i int);`);
    const second = new pg.Client({ connectionString: OWNER });
    await second.connect();
    try {
      expect(await pid(second)).not.toBe(await pid(owner));
      const [a, b] = await Promise.all([migrate(owner, dir), migrate(second, dir)]);
      expect([...a, ...b].sort()).toEqual([f1, f2]);
      expect((await owner.query('SELECT name FROM public.forge_migrations WHERE name = ANY($1)', [[f1, f2]])).rowCount).toBe(2);
      expect(await migrate(second, dir)).toEqual([]);
    } finally {
      await owner.query(`DROP TABLE IF EXISTS public.${t1}, public.${t2}`);
      const del = await owner.query('DELETE FROM public.forge_migrations WHERE name = ANY($1)', [[f1, f2]]);
      expect(del.rowCount).toBe(2);
      await second.end();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
