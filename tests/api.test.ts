import type { FastifyInstance } from 'fastify';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildApp, buildRunApp, redactToken } from '../src/server/app.js';
import { createMemoryBlobStore } from '../src/server/modules/blob/store.js';
import { freshDb } from './helpers/pglite.js';
import { makePng } from './helpers/png.js';
import type { PGlite } from '@electric-sql/pglite';

const APP = 'https://forge.test', RUN = 'https://run.forge.test';
let app: FastifyInstance, run: FastifyInstance, pg: PGlite;

beforeAll(async () => {
  const f = await freshDb(); pg = f.pg;
  const blobs = createMemoryBlobStore();
  const config = { appOrigin: APP, runOrigin: RUN, maxResourcesPerTenant: 2, secureCookies: true };
  app = await buildApp({ db: f.db, blobs, config, resolveUser: async (req) => (req.headers['x-test-user'] as string) ?? null });
  run = await buildRunApp({ db: f.db, blobs, config });
});

const call = (user: string | null, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
  app.inject({ method, url, payload, headers: { origin: APP, ...(user ? { 'x-test-user': user } : {}) } });

describe('API L1', () => {
  let t = '', r = '', url = '';
  it('401 sin sesión y 403 con Origin ajeno', async () => {
    expect((await call(null, 'GET', '/api/tenants')).statusCode).toBe(401);
    const bad = await app.inject({ method: 'POST', url: '/api/tenants', payload: { name: 'x' }, headers: { origin: 'https://evil.test', 'x-test-user': 'a' } });
    expect(bad.statusCode).toBe(403);
  });
  it('cabeceras de seguridad del origen app', async () => {
    const res = await call('a', 'GET', '/api/tenants');
    expect(res.headers['content-security-policy']).toContain(`frame-src ${RUN}`);
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['cache-control']).toBe('no-store');
  });
  it('crea tenant y recurso; otro usuario recibe 404', async () => {
    t = (await call('a', 'POST', '/api/tenants', { name: 'Equipo A' })).json().id;
    const c = await call('a', 'POST', `/api/tenants/${t}/resources`, { slug: 'flujo', title: 'Flujo', source: 'graph TD; A-->B' });
    expect(c.statusCode).toBe(201); r = c.json().id;
    expect((await call('b', 'GET', `/api/tenants/${t}/resources/${r}`)).statusCode).toBe(404);
    expect((await call('b', 'GET', `/api/tenants/${t}/resources`)).statusCode).toBe(404);
    expect((await call('a', 'GET', '/api/tenants')).json().tenants).toHaveLength(1);
  });
  it('400 por cuerpo inválido y 413 por cuerpo grande', async () => {
    expect((await call('a', 'POST', `/api/tenants/${t}/resources`, { slug: 'Bad Slug', title: 'x', source: '' })).statusCode).toBe(400);
    expect((await call('a', 'PUT', `/api/tenants/${t}/resources/${r}/draft`, { source: 'x'.repeat(70_000) })).statusCode).toBe(413);
  });
  it('cuota de recursos por tenant', async () => {
    await call('a', 'POST', `/api/tenants/${t}/resources`, { slug: 'dos', title: 'Dos', source: '' });
    expect((await call('a', 'POST', `/api/tenants/${t}/resources`, { slug: 'tres', title: 'Tres', source: '' })).statusCode).toBe(429);
    // El mismo UUID en mayúsculas toma la misma clave de bloqueo y la misma cuota.
    expect((await call('a', 'POST', `/api/tenants/${t.toUpperCase()}/resources`, { slug: 'cuatro', title: 'Cuatro', source: '' })).statusCode).toBe(429);
  });
  it('409 si el fuente dibujado no coincide con la versión guardada', async () => {
    const res = await call('a', 'POST', `/api/tenants/${t}/resources/${r}/publish`, { version: 1, visibility: 'unlisted', source: 'graph TD; otro', light: makePng(4, 4).toString('base64') });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('source_changed');
  });
  it('el registro del origen run no guarda tokens de publicación', () => {
    expect(redactToken('/p/XLGrZa3gscZJwYCg9GCOWIavIuaiwa21VvX0y1OMptA/light.png')).toBe('/p/[token]/light.png');
    expect(redactToken('/runtime/?parent=x')).toBe('/runtime/?parent=x');
  });
  it('registro del origen run: ninguna línea contiene el token, ni en rutas inexistentes', async () => {
    const lines: string[] = [];
    const f = await freshDb();
    const logged = await buildRunApp({
      db: f.db, blobs: createMemoryBlobStore(), logger: true,
      config: { appOrigin: APP, runOrigin: RUN, maxResourcesPerTenant: 2, secureCookies: true },
      logStream: { write: (s: string) => { lines.push(s); } },
    });
    const tok = 'XLGrZa3gscZJwYCg9GCOWIavIuaiwa21VvX0y1OMptA';
    for (const u of [`/p/${tok}/`, `/p/${tok}/light.png`, `/p/${tok}/no/existe`]) {
      const res = await logged.inject({ method: 'GET', url: u });
      expect(res.statusCode).toBe(404);
      expect(res.body).not.toContain(tok);
    }
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('')).not.toContain(tok);
  });
  it('rechaza PNG inválido al publicar (422)', async () => {
    const res = await call('a', 'POST', `/api/tenants/${t}/resources/${r}/publish`, { version: 1, visibility: 'unlisted', light: Buffer.from('<svg onload=alert(1)>').toString('base64') });
    expect(res.statusCode).toBe(422);
  });
  it('publica y sirve PNG con cabeceras del origen run (S13/S14)', async () => {
    const res = await call('a', 'POST', `/api/tenants/${t}/resources/${r}/publish`, { version: 1, visibility: 'unlisted', source: 'graph TD; A-->B', light: makePng(4, 4).toString('base64') });
    expect(res.statusCode).toBe(201); url = res.json().url;
    expect(url.startsWith(`${RUN}/p/`)).toBe(true);
    const path = new URL(url).pathname;
    const img = await run.inject({ method: 'GET', url: `${path}light.png` });
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
    expect(img.headers['x-content-type-options']).toBe('nosniff');
    expect(img.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(img.headers['cache-control']).toBe('no-store');
    expect(String(img.headers['cache-control'])).not.toContain('immutable');
    expect((await run.inject({ method: 'GET', url: path })).statusCode).toBe(200);
    // la URL no contiene el hash del blob
    const sha = (await pg.query<{ sha256: string }>('SELECT sha256 FROM forge.artifact')).rows[0]!.sha256;
    expect(url).not.toContain(sha);
    // la app no expone rutas públicas
    expect((await app.inject({ method: 'GET', url: `${path}light.png` })).statusCode).toBe(404);
  });
  it('409 al editar una versión publicada; el borrador crea n+1', async () => {
    expect((await call('a', 'PUT', `/api/tenants/${t}/resources/${r}/versions/1`, { source: 'x' })).statusCode).toBe(409);
    const d = await call('a', 'PUT', `/api/tenants/${t}/resources/${r}/draft`, { source: 'graph LR; X-->Y' });
    expect(d.json().latest).toMatchObject({ n: 2, status: 'draft' });
  });
  it('revocar → 404 en la siguiente solicitud de página y archivo (S13)', async () => {
    expect((await call('a', 'POST', `/api/tenants/${t}/resources/${r}/revoke`)).statusCode).toBe(204);
    const path = new URL(url).pathname;
    expect((await run.inject({ method: 'GET', url: `${path}light.png` })).statusCode).toBe(404);
    expect((await run.inject({ method: 'GET', url: path })).statusCode).toBe(404);
  });
  it('token mal formado → 404', async () => {
    expect((await run.inject({ method: 'GET', url: '/p/abc/light.png' })).statusCode).toBe(404);
  });
});
