import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, buildRunApp } from '../src/server/app.js';
import { loadLocalConfig, type LocalConfig } from '../src/server/config.js';
import { createLibrary } from '../src/server/library/library.js';
import { PLANTILLAS } from '../src/shared/templates/index.js';

const APP = 'http://localhost:8620';
const H = { host: 'localhost:8620' };
const W = { host: 'localhost:8620', origin: APP };

let base: string;
let config: LocalConfig;
let app: FastifyInstance;
let run: FastifyInstance;

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'forge-srv-'));
  const webDir = join(base, 'web');
  const runtimeDir = join(base, 'runtime');
  await mkdir(webDir); await mkdir(runtimeDir);
  await writeFile(join(webDir, 'index.html'), '<!doctype html><title>Forge</title><meta name="n" content="__CSP_NONCE__">');
  await writeFile(join(runtimeDir, 'index.html'), '<!doctype html><title>runtime</title>');
  config = { ...loadLocalConfig({ FORGE_BIBLIOTECA: join(base, 'bib') }), webDir, runtimeDir };
  app = await buildApp({ library: createLibrary(config.libraryRoot), config });
  run = await buildRunApp({ config });
});
afterAll(async () => { await app?.close(); await run?.close(); await rm(base, { recursive: true, force: true }); });

describe('config', () => {
  it('puertos y orígenes por defecto', () => {
    const c = loadLocalConfig({ FORGE_BIBLIOTECA: '/x' });
    expect(c).toMatchObject({ appPort: 8620, runPort: 8621, appOrigin: APP, runOrigin: 'http://127.0.0.1:8621', libraryRoot: '/x' });
  });
  it('rechaza los puertos de Author y puertos repetidos', () => {
    expect(() => loadLocalConfig({ FORGE_APP_PORT: '8600' })).toThrow();
    expect(() => loadLocalConfig({ FORGE_RUN_PORT: '8610' })).toThrow();
    expect(() => loadLocalConfig({ FORGE_APP_PORT: '9000', FORGE_RUN_PORT: '9000' })).toThrow();
    expect(() => loadLocalConfig({ FORGE_APP_PORT: 'abc' })).toThrow();
  });
});

describe('guarda de Host (DNS rebinding)', () => {
  it('acepta localhost:8620 y 127.0.0.1:8620', async () => {
    expect((await app.inject({ url: '/api/proyectos', headers: H })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/proyectos', headers: { host: '127.0.0.1:8620' } })).statusCode).toBe(200);
  });
  it('rechaza cualquier otro Host', async () => {
    for (const host of ['evil.test:8620', 'localhost:8621', 'localhost', 'evil.localhost:8620']) {
      const r = await app.inject({ url: '/api/proyectos', headers: { host } });
      expect(r.statusCode, host).toBe(403);
    }
    expect((await app.inject({ url: '/api/health', headers: { host: 'evil.test:8620' } })).statusCode).toBe(403);
    expect((await app.inject({ url: '/', headers: { host: 'evil.test:8620' } })).statusCode).toBe(403);
  });
  it('health no exige Origin', async () => {
    const r = await app.inject({ url: '/api/health', headers: H });
    expect(r.json()).toEqual({ ok: true });
  });
});

describe('guarda de Origin (CSRF)', () => {
  const body = { id: 'pendulo', titulo: 'Péndulo', fuente: 'graph TD;A-->B' };
  it('POST sin Origin → 403', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/proyectos', headers: H, payload: body });
    expect(r.statusCode).toBe(403);
  });
  it('POST con Origin ajeno → 403', async () => {
    for (const origin of ['http://evil.test', 'http://127.0.0.1:8620', 'http://localhost:8621', 'null']) {
      const r = await app.inject({ method: 'POST', url: '/api/proyectos', headers: { ...H, origin }, payload: body });
      expect(r.statusCode, origin).toBe(403);
    }
  });
  it('POST con Origin de la app → 201; repetirlo → 409', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/proyectos', headers: W, payload: body });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ id: 'pendulo', titulo: 'Péndulo', version: 1 });
    const again = await app.inject({ method: 'POST', url: '/api/proyectos', headers: W, payload: body });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ error: 'ya_existe' });
  });
  it('PUT guarda una versión nueva y GET la devuelve', async () => {
    const put = await app.inject({ method: 'PUT', url: '/api/proyectos/pendulo', headers: W, payload: { fuente: 'graph LR;A-->C' } });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toMatchObject({ n: 2, fuente: 'graph LR;A-->C' });
    const get = await app.inject({ url: '/api/proyectos/pendulo', headers: H });
    expect(get.json()).toMatchObject({ proyecto: { id: 'pendulo', version: 2 }, ultima: { n: 2 } });
    const list = await app.inject({ url: '/api/proyectos', headers: H });
    expect(list.json().proyectos.map((p: { id: string }) => p.id)).toEqual(['pendulo']);
  });
  it('DELETE sin Origin → 403; con Origin → 204, luego 404 y fuera de la lista', async () => {
    await app.inject({ method: 'POST', url: '/api/proyectos', headers: W, payload: { id: 'borrame', titulo: 'B', fuente: 'graph TD;A' } });
    expect((await app.inject({ method: 'DELETE', url: '/api/proyectos/borrame', headers: H })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: '/api/proyectos/borrame', headers: W })).statusCode).toBe(204);
    expect((await app.inject({ method: 'DELETE', url: '/api/proyectos/borrame', headers: W })).statusCode).toBe(404);
    const list = await app.inject({ url: '/api/proyectos', headers: H });
    expect(list.json().proyectos.map((p: { id: string }) => p.id)).not.toContain('borrame');
  });
  it('PUT sin Origin → 403', async () => {
    const r = await app.inject({ method: 'PUT', url: '/api/proyectos/pendulo', headers: H, payload: { fuente: 'x' } });
    expect(r.statusCode).toBe(403);
  });
});

describe('errores de la biblioteca', () => {
  it('id inválido → 400, inexistente → 404, fuente grande → 400', async () => {
    const bad = await app.inject({ method: 'POST', url: '/api/proyectos', headers: W, payload: { id: 'A B', titulo: 'x', fuente: 'x' } });
    expect(bad.statusCode).toBe(400);
    expect((await app.inject({ url: '/api/proyectos/nada', headers: H })).json()).toEqual({ error: 'no_existe' });
    expect((await app.inject({ url: '/api/proyectos/nada', headers: H })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/proyectos/..%2F..%2Fetc', headers: H })).statusCode).toBe(400);
    const big = await app.inject({ method: 'PUT', url: '/api/proyectos/pendulo', headers: W, payload: { fuente: 'x'.repeat(50_001) } });
    expect(big.statusCode).toBe(400);
    expect(big.json()).toEqual({ error: 'fuente_grande' });
  });
  it('campos extra o faltantes → 400 bad_request', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/proyectos', headers: W, payload: { id: 'x', titulo: 'x', fuente: 'x', extra: 1 } });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('bad_request');
  });
});

describe('recursos HTML: plantillas y código (hito 2)', () => {
  const post = (payload: unknown, headers: Record<string, string> = W) => app.inject({ method: 'POST', url: '/api/proyectos', headers, payload: payload as object });
  const put = (id: string, payload: unknown, headers: Record<string, string> = W) => app.inject({ method: 'PUT', url: `/api/proyectos/${id}`, headers, payload: payload as object });
  const defecto = PLANTILLAS.pendulo!.defecto;

  it('crea desde la plantilla péndulo y guarda versiones solo si cambian los valores', async () => {
    const r = await post({ id: 'h2-pend', titulo: 'Péndulo', plantilla: 'pendulo', valores: defecto });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ tipo: 'simulacion', version: 1 });
    const g = (await app.inject({ url: '/api/proyectos/h2-pend', headers: H })).json();
    expect(g.ultima.origen).toMatchObject({ forma: 'plantilla', plantilla: 'pendulo', plantillaVersion: 1, valores: defecto });
    expect(g.ultima.fuente).toContain('<!doctype html>');
    expect((await put('h2-pend', { plantilla: 'pendulo', valores: { ...defecto, largo: 2 } })).json().n).toBe(2);
    expect((await put('h2-pend', { plantilla: 'pendulo', valores: { ...defecto, largo: 2 } })).json().n).toBe(2);
  });

  it('pasar a código y luego guardar con la plantilla → 409 ya_es_codigo', async () => {
    await post({ id: 'h2-cod', titulo: 'P', plantilla: 'pendulo', valores: defecto });
    // Sin la confirmación explícita no pasa a código.
    expect((await put('h2-cod', { codigo: '<p>a</p>' })).json()).toEqual({ error: 'forma_invalida' });
    const c = await put('h2-cod', { codigo: '<p>a</p>', pasarACodigo: true });
    expect(c.json()).toMatchObject({ n: 2, origen: { forma: 'codigo' } });
    const r = await put('h2-cod', { plantilla: 'pendulo', valores: defecto });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: 'ya_es_codigo' });
    const g = (await app.inject({ url: '/api/proyectos/h2-cod', headers: H })).json();
    expect(g.ultima).toMatchObject({ n: 2, origen: { forma: 'codigo' }, fuente: '<p>a</p>' });
    expect((await put('h2-cod', { fuente: '<p>b</p>' })).json()).toMatchObject({ n: 3, origen: { forma: 'codigo' } });
  });

  it('valores inválidos → 400 valores_invalidos con el campo', async () => {
    const r = await post({ id: 'h2-mal', titulo: 'P', plantilla: 'pendulo', valores: { ...defecto, gravedad: 100 } });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: 'valores_invalidos', campo: 'gravedad' });
    expect((await post({ id: 'h2-mal', titulo: 'P', plantilla: 'nada', valores: {} })).json()).toEqual({ error: 'valores_invalidos', campo: 'plantilla' });
    expect((await post({ id: 'h2-mal', titulo: 'P', plantilla: '__proto__', valores: {} })).json()).toEqual({ error: 'valores_invalidos', campo: 'plantilla' });
    const q = await post({ id: 'h2-mal', titulo: 'P', plantilla: 'preguntas', valores: { titulo: 'T', preguntas: [] } });
    expect(q.json()).toEqual({ error: 'valores_invalidos', campo: 'preguntas' });
  });

  it('código: 1 000 001 bytes → 400 fuente_grande; 900 KB → 201', async () => {
    const grande = await post({ id: 'h2-grande', titulo: 'G', tipo: 'interactivo', codigo: 'x'.repeat(1_000_001) });
    expect(grande.statusCode).toBe(400);
    expect(grande.json()).toEqual({ error: 'fuente_grande' });
    const ok = await post({ id: 'h2-ok', titulo: 'G', tipo: 'interactivo', codigo: 'x'.repeat(900_000) });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({ tipo: 'interactivo' });
  });

  it('GET /api/plantillas da campos y defecto', async () => {
    const r = await app.inject({ url: '/api/plantillas', headers: H });
    expect(r.statusCode).toBe(200);
    const ps = r.json().plantillas as { id: string; defecto: unknown; generar?: unknown }[];
    expect(ps.map((p) => p.id).sort()).toEqual(['pendulo', 'preguntas']);
    expect(ps.find((p) => p.id === 'preguntas')!.defecto).toEqual(PLANTILLAS.preguntas!.defecto);
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('las rutas nuevas sin Origin → 403', async () => {
    expect((await post({ id: 'h2-x', titulo: 'P', plantilla: 'pendulo', valores: defecto }, H)).statusCode).toBe(403);
    expect((await post({ id: 'h2-x', titulo: 'P', tipo: 'interactivo', codigo: '<p>' }, H)).statusCode).toBe(403);
    expect((await put('h2-pend', { plantilla: 'pendulo', valores: defecto }, H)).statusCode).toBe(403);
    expect((await put('h2-pend', { codigo: '<p>', pasarACodigo: true }, H)).statusCode).toBe(403);
  });
});

describe('cabeceras', () => {
  it('toda respuesta /api trae cache-control: no-store', async () => {
    for (const url of ['/api/health', '/api/meta', '/api/proyectos', '/api/proyectos/nada', '/api/no-existe']) {
      const r = await app.inject({ url, headers: H });
      expect(r.headers['cache-control'], url).toBe('no-store');
    }
  });
  it('meta da el origen del motor', async () => {
    expect((await app.inject({ url: '/api/meta', headers: H })).json()).toEqual({ runOrigin: 'http://127.0.0.1:8621' });
  });
  it('GET / conserva la CSP de la app con frame-src del motor', async () => {
    const r = await app.inject({ url: '/', headers: H });
    expect(r.statusCode).toBe(200);
    const csp = String(r.headers['content-security-policy']);
    expect(csp).toContain('frame-src http://127.0.0.1:8621');
    // Barrera contra la navegación del iframe de la vista (location = url armada): solo puede ir al origen run.
    expect(/frame-src ([^;]*)/.exec(csp)?.[1]?.trim()).toBe('http://127.0.0.1:8621');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(r.body).not.toContain('__CSP_NONCE__');
  });
  it('la interfaz por 127.0.0.1:8620 redirige a localhost:8620 (un solo origen para escribir)', async () => {
    const r = await app.inject({ url: '/proyecto/x', headers: { host: '127.0.0.1:8620' } });
    expect(r.statusCode).toBe(302);
    expect(r.headers.location).toBe('http://localhost:8620/proyecto/x');
  });
});

describe('motor (origen run)', () => {
  const R = { host: '127.0.0.1:8621' };
  it('solo sirve /runtime/', async () => {
    expect((await run.inject({ url: '/runtime/x', headers: R })).statusCode).toBe(404);
    expect((await run.inject({ url: '/p/abc/', headers: R })).statusCode).toBe(404);
    const ok = await run.inject({ url: '/runtime/index.html', headers: R });
    expect(ok.statusCode).toBe(200);
    expect(String(ok.headers['content-security-policy'])).toContain('frame-ancestors http://localhost:8620');
    expect(ok.headers['x-content-type-options']).toBe('nosniff');
  });
  it('rechaza un Host ajeno', async () => {
    expect((await run.inject({ url: '/runtime/index.html', headers: { host: 'evil.test:8621' } })).statusCode).toBe(403);
  });
});
