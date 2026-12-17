import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Queryable } from '../src/server/db/client.js';
import { assertMigrationSql, assertMigratorRole, migrate } from '../src/server/db/migrate.js';
import { MIGRATIONS } from './helpers/pglite.js';
import { privilegeViolations } from './helpers/privileges.js';
import { rolesSql } from './helpers/roles.js';

/**
 * F01/F04/F05 sobre PGlite (PostgreSQL 19 WASM, NO PostgreSQL 17 real). La sesión se convierte
 * en forge_owner con SET SESSION AUTHORIZATION: session_user y current_user pasan a ser
 * forge_owner, como en un inicio de sesión real (las comprobaciones de SET ROLE usan session_user).
 */
let pg: PGlite; let q: Queryable;
const as = (role: string) => pg.exec(`RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION ${role}`);

beforeEach(async () => {
  pg = new PGlite();
  q = pg as unknown as Queryable;
  await pg.exec(rolesSql('postgres'));
});
afterEach(async () => { await pg.close(); });

describe('F01 migraciones como forge_owner (sin superusuario)', () => {
  it('0001 y 0002 se aplican, la segunda ejecución no reaplica y los privilegios finales son exactos', async () => {
    await as('forge_owner');
    const [who] = (await q.query<{ s: string; c: string; sup: boolean }>(
      "SELECT session_user AS s, current_user AS c, current_setting('is_superuser') = 'on' AS sup")).rows;
    expect(who).toEqual({ s: 'forge_owner', c: 'forge_owner', sup: false });
    expect(await migrate(q, MIGRATIONS)).toEqual(['0001_init.sql', '0002_blob_gc.sql']);
    expect(await migrate(q, MIGRATIONS)).toEqual([]);
    expect((await q.query('SELECT name FROM public.forge_migrations ORDER BY name')).rows)
      .toEqual([{ name: '0001_init.sql' }, { name: '0002_blob_gc.sql' }]);
    expect(await privilegeViolations(q)).toEqual([]);
  });

  it('regresión F01: sin CREATE temporal, ALTER OWNER TO forge_definer falla como en PostgreSQL 17', async () => {
    await as('forge_owner');
    await pg.exec('CREATE SCHEMA f01; CREATE FUNCTION f01.f() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$');
    await expect(pg.exec('ALTER FUNCTION f01.f() OWNER TO forge_definer')).rejects.toThrow(/permission denied for schema f01/);
  });

  it('forge_app (sesión real) no puede asumir roles privilegiados ni ver el registro', async () => {
    await as('forge_owner');
    await migrate(q, MIGRATIONS);
    await as('forge_app');
    for (const role of ['forge_owner', 'forge_definer', 'forge_blob_gc', 'postgres']) {
      await expect(pg.exec(`SET ROLE ${role}`)).rejects.toThrow(/permission denied/);
    }
    await expect(pg.exec('SELECT * FROM public.forge_migrations')).rejects.toThrow(/permission denied/);
    await expect(pg.exec('CREATE TABLE forge.x (i int)')).rejects.toThrow(/permission denied/);
    await expect(pg.exec("INSERT INTO forge.membership (tenant_id, user_id, role) VALUES (gen_random_uuid(), 'u', 'owner')")).rejects.toThrow(/permission denied/);
    // create_tenant exige contexto; sin contexto la RLS niega por defecto.
    await expect(pg.exec('SELECT forge.create_tenant(\'x\')')).rejects.toThrow(/app.user_id not set/);
    await pg.exec("BEGIN; SELECT set_config('app.user_id', 'u1', true); SELECT forge.create_tenant('T1'); COMMIT");
    expect((await q.query('SELECT 1 FROM forge.tenant')).rows).toHaveLength(0);
    expect((await q.query('SELECT 1 FROM forge.membership')).rows).toHaveLength(0);
    // forge_public sí (SET TRUE), pero no hereda sus políticas en la sesión de forge_app (INHERIT FALSE).
    await pg.exec('SET ROLE forge_public; RESET ROLE');
  });
});

describe('F01/F05 identidad exacta del ejecutor (hallazgo Sol)', () => {
  it('acepta solo forge_owner; rechaza superusuario, forge_app, forge_definer y cualquier rol ordinario', async () => {
    await assertMigratorRole(q).then(() => { throw new Error('postgres (superuser) accepted'); }, (e: Error) => expect(e.message).toMatch(/must run as forge_owner/));
    await pg.exec('CREATE ROLE intruso LOGIN NOSUPERUSER NOBYPASSRLS');
    for (const role of ['forge_app', 'forge_definer', 'forge_blob_gc', 'intruso']) {
      await as(role);
      await expect(assertMigratorRole(q)).rejects.toThrow(/must run as forge_owner/);
    }
    await as('forge_owner');
    await expect(assertMigratorRole(q)).resolves.toBeUndefined();
  });
});

describe('F04 atomicidad del ejecutor de migraciones', () => {
  let dir: string;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'forge-mig-')); });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  it('un archivo que falla no deja cambios ni registro; corregido, se aplica solo ese', async () => {
    await as('forge_owner');
    await writeFile(join(dir, '9001_ok.sql'), 'CREATE TABLE public.t9001 (i int);');
    await writeFile(join(dir, '9002_bad.sql'), 'CREATE TABLE public.t9002 (i int);\nSELECT 1/0;');
    await expect(migrate(q, dir)).rejects.toThrow(/division by zero/);
    const reg = async () => (await q.query<{ name: string }>('SELECT name FROM public.forge_migrations ORDER BY name')).rows.map((r) => r.name);
    const exists = async (t: string) => (await q.query<{ r: string | null }>('SELECT to_regclass($1)::text AS r', [t])).rows[0]!.r;
    expect(await reg()).toEqual(['9001_ok.sql']);
    expect(await exists('public.t9001')).toBe('t9001');
    expect(await exists('public.t9002')).toBeNull();
    expect((await q.query<{ s: string }>('SELECT pg_current_xact_id_if_assigned()::text AS s')).rows[0]!.s).toBeNull();
    await writeFile(join(dir, '9002_bad.sql'), 'CREATE TABLE public.t9002 (i int);');
    expect(await migrate(q, dir)).toEqual(['9002_bad.sql']);
    expect(await migrate(q, dir)).toEqual([]);
    expect(await reg()).toEqual(['9001_ok.sql', '9002_bad.sql']);
  });

  it('rechaza control de transacción o de rol dentro de un archivo, antes de ejecutar nada', async () => {
    for (const bad of ['BEGIN;', 'begin transaction;', 'BEGIN ISOLATION LEVEL SERIALIZABLE;', 'COMMIT;', 'ROLLBACK;', 'ABORT;', 'START TRANSACTION;', 'SAVEPOINT a;', 'SET ROLE postgres;',
      'SET SESSION ROLE x;', 'SET SESSION AUTHORIZATION postgres;', 'CREATE INDEX CONCURRENTLY i ON t (c);']) {
      expect(() => assertMigrationSql('x.sql', `SELECT 1;\n${bad}`), bad).toThrow(/transaction or role control/);
    }
    expect(() => assertMigrationSql('x.sql', 'CREATE FUNCTION f() RETURNS int LANGUAGE plpgsql AS $$\nBEGIN\n  RETURN 1;\nEND $$;')).not.toThrow();
    expect(() => assertMigrationSql('x.sql', 'SET LOCAL ROLE forge_definer;')).not.toThrow();
    await as('forge_owner');
    await writeFile(join(dir, '9001_tx.sql'), 'CREATE TABLE public.t9001 (i int);\nCOMMIT;');
    await expect(migrate(q, dir)).rejects.toThrow(/transaction or role control/);
    expect((await q.query<{ r: string | null }>("SELECT to_regclass('public.forge_migrations')::text AS r")).rows[0]!.r).toBeNull();
  });
});
