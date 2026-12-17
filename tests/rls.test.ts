import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import type { Database } from '../src/server/db/client.js';
import { NotFoundError, withTenantTransaction, withUserTransaction } from '../src/server/db/tx.js';
import { freshDb } from './helpers/pglite.js';

let db: Database; let pg: PGlite;
const A = 'user-a', B = 'user-b', E = 'user-editor';
let tA: string, tB: string;

async function createTenant(user: string, name: string) {
  return withUserTransaction(db, user, async (tx) =>
    (await tx.query<{ id: string }>('SELECT forge.create_tenant($1) AS id', [name])).rows[0]!.id);
}
async function addResource(user: string, tenant: string, slug: string) {
  return withTenantTransaction(db, user, tenant, async ({ tx }) =>
    (await tx.query<{ id: string }>(
      'INSERT INTO forge.resource (tenant_id, slug, title, created_by) VALUES ($1,$2,$3,$4) RETURNING id',
      [tenant, slug, slug, user])).rows[0]!.id);
}

beforeEach(async () => {
  ({ db, pg } = await freshDb());
  tA = await createTenant(A, 'Tenant A');
  tB = await createTenant(B, 'Tenant B');
  await pg.query("INSERT INTO forge.membership (tenant_id, user_id, role) VALUES ($1,$2,'editor')", [tA, E]);
});

describe('I1/I2 invariantes de roles y RLS', () => {
  it('forge_app no tiene BYPASSRLS ni es dueño de tablas', async () => {
    const r = await pg.query<{ rolbypassrls: boolean }>("SELECT rolbypassrls FROM pg_roles WHERE rolname IN ('forge_app','forge_public')");
    expect(r.rows.every((x) => x.rolbypassrls === false)).toBe(true);
    const own = await pg.query("SELECT 1 FROM pg_tables WHERE schemaname='forge' AND tableowner IN ('forge_app','forge_public')");
    expect(own.rows).toHaveLength(0);
  });
  it('toda tabla de forge tiene ENABLE + FORCE RLS', async () => {
    const r = await pg.query<{ relname: string; ok: boolean }>(`
      SELECT c.relname, (c.relrowsecurity AND c.relforcerowsecurity) AS ok
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='forge' AND c.relkind='r'`);
    expect(r.rows.length).toBeGreaterThanOrEqual(6);
    expect(r.rows.filter((x) => !x.ok)).toEqual([]);
  });
});

describe('S11 membresía no recursiva y función endurecida', () => {
  it('ninguna política de membership invoca app_is_member ni consulta membership', async () => {
    const r = await pg.query<{ q: string | null; c: string | null }>(
      "SELECT qual AS q, with_check AS c FROM pg_policies WHERE schemaname='forge' AND tablename='membership'");
    for (const p of r.rows) {
      expect(`${p.q} ${p.c}`).not.toMatch(/app_is_member|membership/);
    }
  });
  it('las funciones tienen search_path fijo y sin EXECUTE para PUBLIC', async () => {
    const r = await pg.query<{ proname: string; cfg: string[] | null; pub: boolean; definer: boolean; owner: string }>(`
      SELECT p.proname, p.proconfig AS cfg, p.prosecdef AS definer, pg_get_userbyid(p.proowner) AS owner,
             has_function_privilege('public', p.oid, 'EXECUTE') AS pub
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='forge' AND p.proname IN ('app_is_member','create_tenant','app_tenant')`);
    expect(r.rows).toHaveLength(3);
    for (const f of r.rows) {
      expect(f.cfg?.join(',')).toContain('search_path=pg_catalog, pg_temp');
      expect(f.pub).toBe(false);
    }
    const ct = r.rows.find((f) => f.proname === 'create_tenant')!;
    expect(ct.definer).toBe(true);
    expect(ct.owner).toBe('forge_definer');
    const login = await pg.query<{ rolcanlogin: boolean }>("SELECT rolcanlogin FROM pg_roles WHERE rolname='forge_definer'");
    expect(login.rows[0]!.rolcanlogin).toBe(false);
  });
  it('consultar recursos bajo RLS no produce recursión infinita', async () => {
    await addResource(A, tA, 'uno');
    const n = await withTenantTransaction(db, A, tA, async ({ tx }) =>
      (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM forge.resource')).rows[0]!.n);
    expect(n).toBe(1);
  });
});

describe('S9 aislamiento entre tenants (SQL)', () => {
  it('A no ve, no actualiza y no inserta en el tenant de B', async () => {
    const rb = await addResource(B, tB, 'secreto');
    await expect(withTenantTransaction(db, A, tB, async () => 1)).rejects.toBeInstanceOf(NotFoundError);
    await withTenantTransaction(db, A, tA, async ({ tx }) => {
      expect((await tx.query('SELECT * FROM forge.resource WHERE id=$1', [rb])).rows).toHaveLength(0);
      expect((await tx.query('SELECT count(*)::int AS n FROM forge.resource')).rows[0]).toEqual({ n: 0 });
      const upd = await tx.query("UPDATE forge.resource SET title='x' WHERE id=$1 RETURNING id", [rb]);
      expect(upd.rows).toHaveLength(0);
      expect((await tx.query('SELECT * FROM forge.tenant')).rows).toHaveLength(1);
      expect((await tx.query('SELECT * FROM forge.membership WHERE tenant_id=$1', [tB])).rows).toHaveLength(0);
    });
    await expect(withTenantTransaction(db, A, tA, ({ tx }) =>
      tx.query('INSERT INTO forge.resource (tenant_id, slug, title, created_by) VALUES ($1,$2,$3,$4)', [tB, 'x', 'x', A])))
      .rejects.toThrow(/row-level security/);
  });
  it('slug único por tenant: el mismo slug en otro tenant no revela nada', async () => {
    await addResource(B, tB, 'mismo');
    await expect(addResource(A, tA, 'mismo')).resolves.toBeTypeOf('string');
  });
  it('FK compuesta impide versiones que apunten a recursos de otro tenant', async () => {
    const rb = await addResource(B, tB, 'ajeno');
    await expect(withTenantTransaction(db, A, tA, ({ tx }) =>
      tx.query("INSERT INTO forge.resource_version (tenant_id, resource_id, n, source, created_by) VALUES ($1,$2,1,'graph TD',$3)", [tA, rb, A])))
      .rejects.toThrow();
  });
  it('sin contexto (GUC ausentes) forge_app no ve nada: deny por defecto', async () => {
    await addResource(A, tA, 'z');
    const rows = await pg.transaction(async (tx) => {
      await tx.query('SET LOCAL ROLE forge_app');
      return (await tx.query('SELECT * FROM forge.resource')).rows;
    });
    expect(rows).toHaveLength(0);
  });
  it('no queda contexto residual tras COMMIT ni tras error a mitad', async () => {
    await expect(withTenantTransaction(db, A, tA, async ({ tx }) => {
      await tx.query('SELECT 1'); throw new Error('boom');
    })).rejects.toThrow('boom');
    const r = await pg.query<{ t: string | null; u: string | null; who: string }>(
      "SELECT nullif(current_setting('app.tenant_id', true),'') AS t, nullif(current_setting('app.user_id', true),'') AS u, current_user AS who");
    expect(r.rows[0]).toMatchObject({ t: null, u: null });
    expect(r.rows[0]!.who).not.toBe('forge_app');
  });
});

describe('S12 revocación de membresía', () => {
  it('owner revoca a editor: la siguiente transacción del editor recibe 404', async () => {
    await addResource(E, tA, 'del-editor');
    await withTenantTransaction(db, A, tA, async ({ tx, requireRole }) => {
      requireRole('owner');
      const r = await tx.query("UPDATE forge.membership SET status='revoked', revoked_at=now() WHERE tenant_id=$1 AND user_id=$2 RETURNING user_id", [tA, E]);
      expect(r.rows).toHaveLength(1);
    });
    await expect(withTenantTransaction(db, E, tA, async () => 1)).rejects.toBeInstanceOf(NotFoundError);
  });
  it('la revocación confirmada aplica a la sentencia siguiente de una transacción en curso', async () => {
    // Simulación determinista en una sola conexión: la revocación se aplica entre dos sentencias
    // del editor (como haría otra transacción confirmada en READ COMMITTED).
    await expect(withTenantTransaction(db, E, tA, async ({ tx }) => {
      await tx.query("SELECT 1 FROM forge.resource");
      await tx.query('RESET ROLE');
      await tx.query("UPDATE forge.membership SET status='revoked' WHERE tenant_id=$1 AND user_id=$2", [tA, E]);
      await tx.query('SET LOCAL ROLE forge_app');
      await tx.query("INSERT INTO forge.resource (tenant_id, slug, title, created_by) VALUES ($1,'tarde','t',$2)", [tA, E]);
    })).rejects.toThrow(/row-level security/);
  });
  it('un editor no puede revocar a nadie (solo owner)', async () => {
    await withTenantTransaction(db, E, tA, async ({ tx }) => {
      const r = await tx.query("UPDATE forge.membership SET status='revoked' WHERE tenant_id=$1 AND user_id=$2 RETURNING 1", [tA, A]);
      expect(r.rows).toHaveLength(0);
    });
  });
  it('la puerta no usa FOR SHARE (no bloquea la revocación)', async () => {
    const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../src/server/db/tx.ts', import.meta.url), 'utf8'));
    expect(src).not.toMatch(/FOR\s+(SHARE|UPDATE)/i);
  });
});
