import { mkdtemp, readdir, readFile, stat, utimes, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { buildApp, buildRunApp } from '../src/server/app.js';
import { loadEnv, parseTrustProxy } from '../src/server/config.js';
import { collectOrphanBlobs } from '../src/server/modules/blob/gc.js';
import { BLOB_GC_LOCK, createFsBlobStore, sha256Hex } from '../src/server/modules/blob/store.js';
import { freshDb } from './helpers/pglite.js';
import { makePng } from './helpers/png.js';

const ROOT = join(import.meta.dirname, '..');
const APP = 'https://forge.test', RUN = 'https://run.forge.test';
const base = { appOrigin: APP, runOrigin: RUN, maxResourcesPerTenant: 5, secureCookies: true };
const STRONG = 'Zx9Qm2Lr7Tv4Wk8Np3Hs6Jd1';

describe('H1 configuración y Compose', () => {
  const env = {
    APP_ORIGIN: 'https://forge.example.org', RUN_ORIGIN: 'https://run.example.org', NODE_ENV: 'production',
    DATABASE_URL: `postgres://forge_app:${STRONG}@postgres:5432/forge`, BETTER_AUTH_SECRET: `${STRONG}${STRONG}`,
  };
  it('configuración incompleta falla sin revelar valores', () => {
    const { BETTER_AUTH_SECRET: _s, ...rest } = env;
    expect(() => loadEnv(rest)).toThrow(/invalid configuration: BETTER_AUTH_SECRET/);
    try { loadEnv({ ...env, BETTER_AUTH_SECRET: 'cambia-esto' }); } catch (e) { expect((e as Error).message).not.toContain('cambia-esto'); }
  });
  it('sandbox/production rechazan secretos de ejemplo, contraseñas débiles y http', () => {
    for (const d of ['sandbox', 'production']) {
      expect(() => loadEnv({ ...env, FORGE_DEPLOY_ENV: d })).not.toThrow();
      expect(() => loadEnv({ ...env, FORGE_DEPLOY_ENV: d, BETTER_AUTH_SECRET: 'cambia-esto-cambia-esto-cambia-esto' })).toThrow(/placeholder/);
      expect(() => loadEnv({ ...env, FORGE_DEPLOY_ENV: d, DATABASE_URL: 'postgres://forge_app:cambia-esto@postgres:5432/forge' })).toThrow(/DATABASE_URL password/);
      expect(() => loadEnv({ ...env, FORGE_DEPLOY_ENV: d, DATABASE_URL: 'postgres://forge_app@postgres:5432/forge' })).toThrow(/DATABASE_URL password/);
      expect(() => loadEnv({ ...env, FORGE_DEPLOY_ENV: d, APP_ORIGIN: 'http://forge.example.org' })).toThrow(/https/);
      expect(() => loadEnv({ ...env, FORGE_DEPLOY_ENV: d, NODE_ENV: 'development' })).toThrow(/NODE_ENV=production/);
    }
  });
  it('compose: sin docker.sock, sin env_file compartido, PG aislado, puertos en loopback, secretos obligatorios', async () => {
    const y = await readFile(join(ROOT, 'deploy/compose.yaml'), 'utf8');
    const code = y.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
    expect(code).not.toMatch(/docker\.sock|privileged|network_mode:\s*host|env_file/);
    const pgBlock = code.slice(code.indexOf('  postgres:'), code.indexOf('  migrate:'));
    const appBlock = code.slice(code.indexOf('  app:'), code.indexOf('\nnetworks:'));
    expect(pgBlock).not.toMatch(/ports:/);
    expect(pgBlock).toMatch(/networks: \[db\]/);
    expect(code).toMatch(/db:\n\s+internal: true/);
    for (const line of code.match(/^\s+- "[^"]*:808[01]"$/gm) ?? []) expect(line).toContain('${FORGE_BIND_ADDR:-127.0.0.1}:');
    expect(code.match(/:808[01]"/g)?.length).toBe(2);
    expect(appBlock).not.toMatch(/POSTGRES_PASSWORD|FORGE_OWNER_PASSWORD|MIGRATION_DATABASE_URL/);
    for (const k of ['POSTGRES_PASSWORD', 'FORGE_OWNER_PASSWORD', 'FORGE_APP_PASSWORD', 'DATABASE_URL', 'MIGRATION_DATABASE_URL', 'BETTER_AUTH_SECRET']) {
      expect(code).toContain(`\${${k}:?`);
    }
  });
  it('.env.example no contiene credenciales: todos los secretos vacíos', async () => {
    const e = await readFile(join(ROOT, '.env.example'), 'utf8');
    const kv = Object.fromEntries(e.split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split(/=(.*)/s).slice(0, 2)));
    for (const k of ['POSTGRES_PASSWORD', 'FORGE_OWNER_PASSWORD', 'FORGE_APP_PASSWORD', 'DATABASE_URL', 'MIGRATION_DATABASE_URL', 'BETTER_AUTH_SECRET']) expect(kv[k]).toBe('');
    expect(e).not.toMatch(/cambia-esto/);
  });
});

describe('H2 proxies de confianza', () => {
  it('parseTrustProxy acepta IP/CIDR y rechaza confianza indiscriminada', () => {
    expect(parseTrustProxy(undefined)).toEqual([]);
    expect(parseTrustProxy(' 172.18.0.2 , 10.0.0.0/24,fd00::1 ')).toEqual(['172.18.0.2', '10.0.0.0/24', 'fd00::1']);
    for (const bad of ['true', '*', '1', '0.0.0.0/0', '::/0', '10.0.0.0/33', 'traefik', '10.0.0.1/8/1']) expect(() => parseTrustProxy(bad)).toThrow(/TRUST_PROXY/);
  });

  const hit = (app: Awaited<ReturnType<typeof buildRunApp>>, remoteAddress: string, xff?: string) =>
    app.inject({ method: 'GET', url: '/health', remoteAddress, headers: xff ? { 'x-forwarded-for': xff } : {} });
  const remaining = (r: { headers: Record<string, unknown> }) => Number(r.headers['x-ratelimit-remaining']);

  it('sin TRUST_PROXY, X-Forwarded-For falsificado no crea cubetas nuevas de rate limit', async () => {
    const { db } = await freshDb();
    const run = await buildRunApp({ db, blobs: createFsBlobStore(tmpdir()), config: base });
    const a = await hit(run, '203.0.113.9', '1.1.1.1');
    const b = await hit(run, '203.0.113.9', '2.2.2.2');
    const c = await hit(run, '203.0.113.9', '3.3.3.3, 4.4.4.4');
    expect([remaining(a), remaining(b), remaining(c)]).toEqual([599, 598, 597]);
    await run.close();
  });
  it('con TRUST_PROXY solo se honra XFF cuando el socket es el proxy listado', async () => {
    const { db } = await freshDb();
    const run = await buildRunApp({ db, blobs: createFsBlobStore(tmpdir()), config: { ...base, trustProxy: ['10.9.0.2'] } });
    // Desde Traefik (10.9.0.2): cada cliente real tiene su propia cubeta.
    expect(remaining(await hit(run, '10.9.0.2', '198.51.100.1'))).toBe(599);
    expect(remaining(await hit(run, '10.9.0.2', '198.51.100.2'))).toBe(599);
    // Cliente directo no listado que falsifica XFF: se le cuenta por su IP real.
    expect(remaining(await hit(run, '203.0.113.50', '198.51.100.1'))).toBe(599);
    expect(remaining(await hit(run, '203.0.113.50', '198.51.100.3'))).toBe(598);
    // Un cliente que antepone una IP falsa a través de Traefik no evade su cubeta (se usa el último salto).
    expect(remaining(await hit(run, '10.9.0.2', '6.6.6.6, 198.51.100.1'))).toBe(598);
    await run.close();
  });
  it('la app principal tampoco confía en X-Forwarded-* por defecto', async () => {
    const { db } = await freshDb();
    const app = await buildApp({ db, blobs: createFsBlobStore(tmpdir()), config: base, resolveUser: async () => null });
    let seen: { ip: string; protocol: string; host: string } | undefined;
    app.addHook('onRequest', async (req) => { seen = { ip: req.ip, protocol: req.protocol, host: req.host }; });
    await app.inject({ method: 'GET', url: '/api/health', remoteAddress: '203.0.113.9',
      headers: { 'x-forwarded-for': '1.2.3.4', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'evil.example' } });
    expect(seen).toEqual({ ip: '203.0.113.9', protocol: 'http', host: expect.not.stringContaining('evil') });
    await app.close();
  });
});

async function tmp() { return mkdtemp(join(tmpdir(), 'forge-blobs-')); }
/** Igual que blob-gc-cli: bloqueo exclusivo en una transacción y revalidación con esa misma conexión. */
function gcDb(pg: PGlite) {
  let cur: Pick<PGlite, 'query'> = pg;
  return {
    isReferenced: async (sha: string) => (await cur.query('SELECT 1 FROM forge.artifact WHERE sha256 = $1', [sha])).rows.length > 0,
    withExclusive: <T>(fn: () => Promise<T>) => pg.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [BLOB_GC_LOCK]);
      cur = tx;
      try { return await fn(); } finally { cur = pg; }
    }),
  };
}

describe('H4 consistencia blobs ↔ PostgreSQL', () => {
  it('escrituras concurrentes del mismo contenido no fallan ni dejan temporales', async () => {
    const dir = await tmp(); const s = createFsBlobStore(dir); const b = makePng(3, 3);
    const hs = await Promise.all(Array.from({ length: 25 }, () => s.put(b)));
    expect(new Set(hs).size).toBe(1);
    expect(await readdir(join(dir, hs[0]!.slice(0, 2)))).toEqual([hs[0]]);
    expect(await s.get(hs[0]!)).toEqual(b);
  });

  it('rollback tras escribir el blob → huérfano; el GC lo informa, solo borra con apply y preserva lo referenciado', async () => {
    const dir = await tmp();
    const { db, pg } = await freshDb();
    const blobs = createFsBlobStore(dir);
    const app = await buildApp({ db, blobs, config: base, resolveUser: async (req) => (req.headers['x-test-user'] as string) ?? null });
    const call = (method: 'POST' | 'PUT', url: string, payload?: object) =>
      app.inject({ method, url, payload, headers: { origin: APP, 'x-test-user': 'u1' } });
    const t = (await call('POST', '/api/tenants', { name: 'A' })).json().id;
    const mk = async (slug: string) => (await call('POST', `/api/tenants/${t}/resources`, { title: slug, slug, source: 'graph TD; A-->B' })).json().id;
    const okPng = makePng(4, 4), failPng = makePng(5, 5);
    const r1 = await mk('ok');
    expect((await call('POST', `/api/tenants/${t}/resources/${r1}/publish`, { version: 1, visibility: 'public', light: okPng.toString('base64') })).statusCode).toBe(201);

    // Fallo parcial: la inserción de la publicación falla DESPUÉS de escribir el blob.
    const r2 = await mk('fail');
    await pg.query(`CREATE FUNCTION public.boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'boom'; END $$`);
    await pg.query('CREATE TRIGGER boom BEFORE INSERT ON forge.publication FOR EACH ROW EXECUTE FUNCTION public.boom()');
    expect((await call('POST', `/api/tenants/${t}/resources/${r2}/publish`, { version: 1, visibility: 'public', light: failPng.toString('base64') })).statusCode).toBe(500);
    const orphan = sha256Hex(failPng), kept = sha256Hex(okPng);
    expect(await blobs.get(orphan)).not.toBeNull();
    expect((await pg.query('SELECT 1 FROM forge.artifact WHERE sha256 = $1', [orphan])).rows).toEqual([]);
    expect((await pg.query<{ status: string }>('SELECT status FROM forge.resource_version WHERE resource_id = $1', [r2])).rows[0]!.status).toBe('draft');
    await pg.exec('DROP TRIGGER boom ON forge.publication');

    const later = () => Date.now() + 2 * 3_600_000;
    const common = { dir, ...gcDb(pg), graceMs: 3_600_000, now: later };

    // Dentro del periodo de gracia: nada es candidato.
    expect((await collectOrphanBlobs({ ...common, now: Date.now, apply: true })).removed).toBe(0);
    const dry = await collectOrphanBlobs(common);
    expect(dry.orphans).toEqual([orphan]); expect(dry.referenced).toBe(1); expect(dry.removed).toBe(0);
    expect(await blobs.get(orphan)).not.toBeNull();

    const real = await collectOrphanBlobs({ ...common, apply: true });
    expect(real.removed).toBe(1);
    expect(await blobs.get(orphan)).toBeNull();
    expect(await blobs.get(kept)).toEqual(okPng);
    // Idempotente.
    expect((await collectOrphanBlobs({ ...common, apply: true })).removed).toBe(0);
    // Tras el fallo, reintentar la publicación funciona y vuelve a escribir el blob.
    expect((await call('POST', `/api/tenants/${t}/resources/${r2}/publish`, { version: 1, visibility: 'public', light: failPng.toString('base64') })).statusCode).toBe(201);
    expect(await blobs.get(orphan)).toEqual(failPng);
    await app.close();
  });

  it('concurrencia: no borra si la referencia aparece o el archivo se reescribe antes del borrado', async () => {
    const dir = await tmp(); const s = createFsBlobStore(dir);
    const a = await s.put(Buffer.from('a')), b = await s.put(Buffer.from('b'));
    const old = new Date(Date.now() - 5 * 3_600_000);
    for (const h of [a, b]) await utimes(join(dir, h.slice(0, 2), h), old, old);
    const calls = new Map<string, number>();
    const r = await collectOrphanBlobs({
      dir, graceMs: 3_600_000, apply: true,
      // `a` se referencia por una publicación que confirma entre el escaneo y el borrado.
      isReferenced: async (sha) => { const n = (calls.get(sha) ?? 0) + 1; calls.set(sha, n); return sha === a && n > 1; },
      // `b` lo reescribe una publicación en curso (mtime nuevo) antes de que el GC obtenga el bloqueo.
      withExclusive: async (fn) => { await s.put(Buffer.from('b')); return fn(); },
    });
    expect(r.orphans.sort()).toEqual([a, b].sort());
    expect(r.removed).toBe(0);
    expect(await s.get(a)).not.toBeNull();
    expect(await s.get(b)).not.toBeNull();
  });

  it('nunca toca archivos que no reconoce y limpia temporales antiguos', async () => {
    const dir = await tmp();
    await mkdir(join(dir, 'ab'), { recursive: true });
    const keep = join(dir, 'ab', 'README'), stale = join(dir, 'ab', 'ab12.1.ff.tmp');
    await writeFile(keep, 'x'); await writeFile(stale, 'y');
    const old = new Date(Date.now() - 5 * 3_600_000);
    await utimes(keep, old, old); await utimes(stale, old, old);
    const r = await collectOrphanBlobs({ dir, graceMs: 3_600_000, apply: true, isReferenced: async () => false, withExclusive: (fn) => fn() });
    expect(r.removed).toBe(1);
    expect((await stat(keep)).isFile()).toBe(true);
    await expect(stat(stale)).rejects.toThrow();
  });

  it('publicar toma el bloqueo compartido del GC dentro de la transacción', async () => {
    const src = await readFile(join(ROOT, 'src/server/modules/publish/routes.ts'), 'utf8');
    const lock = src.indexOf('pg_advisory_xact_lock_shared'), put = src.indexOf('blobs.put(');
    expect(lock).toBeGreaterThan(0);
    expect(lock).toBeLessThan(put);
  });
});

describe('H4 privilegios del recolector', () => {
  it('forge_blob_gc solo lee artifact.sha256; forge_definer ya no toca artifact', async () => {
    const { pg } = await freshDb();
    const q = async (sql: string) => (await pg.query<{ ok: boolean }>(sql)).rows[0]!.ok;
    expect(await q("SELECT has_column_privilege('forge_blob_gc','forge.artifact','sha256','SELECT') AS ok")).toBe(true);
    expect(await q("SELECT has_column_privilege('forge_blob_gc','forge.artifact','tenant_id','SELECT') AS ok")).toBe(false);
    expect(await q("SELECT has_table_privilege('forge_blob_gc','forge.artifact','INSERT,UPDATE,DELETE') AS ok")).toBe(false);
    for (const t of ['forge.tenant', 'forge.membership', 'forge.resource', 'forge.publication']) {
      expect(await q(`SELECT has_table_privilege('forge_blob_gc','${t}','SELECT,INSERT,UPDATE,DELETE') AS ok`)).toBe(false);
    }
    expect(await q("SELECT NOT rolbypassrls AND NOT rolcanlogin AS ok FROM pg_roles WHERE rolname='forge_blob_gc'")).toBe(true);
    expect(await q("SELECT has_column_privilege('forge_definer','forge.artifact','sha256','SELECT') AS ok")).toBe(false);
  });

  it('forge_blob_gc ve sha256 de todas las organizaciones y nada más', async () => {
    const { pg } = await freshDb();
    await pg.exec('SET ROLE forge_blob_gc');
    try {
      await expect(pg.query('SELECT sha256 FROM forge.artifact LIMIT 1')).resolves.toBeDefined();
      await expect(pg.query('SELECT tenant_id FROM forge.artifact LIMIT 1')).rejects.toThrow(/permission denied/);
      await expect(pg.query('SELECT 1 FROM forge.tenant LIMIT 1')).rejects.toThrow(/permission denied/);
    } finally {
      await pg.exec('RESET ROLE');
    }
    const pol = await pg.query<{ qual: string }>(
      "SELECT qual FROM pg_policies WHERE tablename='artifact' AND policyname='blob_gc_read_artifact' AND cmd='SELECT'");
    expect(pol.rows[0]?.qual).toBe('true');
  });

  it('el CLI del GC usa el rol dedicado', async () => {
    const src = await readFile(join(ROOT, 'src/server/db/blob-gc-cli.ts'), 'utf8');
    expect(src).toContain("SET ROLE forge_blob_gc");
    expect(src).not.toContain('SET ROLE forge_definer');
  });
});

describe('H1 01-roles.sh exige contraseñas distintas', () => {
  const run = async (env: Record<string, string>) => {
    const { spawnSync } = await import('node:child_process');
    const bin = await mkdtemp(join(tmpdir(), 'forge-psql-'));
    await writeFile(join(bin, 'psql'), '#!/bin/sh\ncat >/dev/null\nexit 0\n', { mode: 0o755 });
    return spawnSync('bash', [join(ROOT, 'deploy/postgres/init/01-roles.sh')], {
      env: { PATH: `${bin}:${process.env.PATH}`, POSTGRES_USER: 'postgres', POSTGRES_DB: 'forge', ...env },
      encoding: 'utf8',
    });
  };
  const A = STRONG, B = 'Yq4Wn8Ke2Rb6Tm9Lp3Vc7Hx5', C = 'Gd5Fs1Jk8Mz3Px7Qw2Nb6Rt4';

  it('acepta tres contraseñas distintas', async () => {
    expect((await run({ POSTGRES_PASSWORD: A, FORGE_OWNER_PASSWORD: B, FORGE_APP_PASSWORD: C })).status).toBe(0);
  });

  it.each([
    ['POSTGRES = OWNER', { POSTGRES_PASSWORD: A, FORGE_OWNER_PASSWORD: A, FORGE_APP_PASSWORD: C }],
    ['POSTGRES = APP', { POSTGRES_PASSWORD: A, FORGE_OWNER_PASSWORD: B, FORGE_APP_PASSWORD: A }],
    ['OWNER = APP', { POSTGRES_PASSWORD: A, FORGE_OWNER_PASSWORD: B, FORGE_APP_PASSWORD: B }],
  ])('rechaza %s sin imprimir el secreto', async (_n, env) => {
    const r = await run(env);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/each role needs its own password/);
    expect(r.stderr + r.stdout).not.toContain(env.POSTGRES_PASSWORD);
  });
});
