import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, buildRunApp } from '../src/server/app.js';
import { loadLocalConfig } from '../src/server/config.js';
import { createLibrary } from '../src/server/library/library.js';
import { buildHtmlPackage } from '../src/server/package/html.js';
import { injectProbe, ocupaZonaReservada, probeJs } from '../src/server/vista/probe.js';
import { createVistaStore } from '../src/server/vista/store.js';
import { PACKAGE_CSP } from '../src/shared/package.js';
import { PLANTILLAS } from '../src/shared/templates/index.js';

const APP = 'http://localhost:8620';
const W = { host: 'localhost:8620', origin: APP };
const RUN_HOST = { host: '127.0.0.1:8621' };
const DOCENTE = '<!doctype html><html><head><title>t</title></head><body><p id="docente">Hola</p></body></html>';

let base: string;
let app: FastifyInstance;
let run: FastifyInstance;

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'forge-vista-'));
  const config = loadLocalConfig({ FORGE_BIBLIOTECA: join(base, 'bib') });
  const vistas = createVistaStore();
  app = await buildApp({ library: createLibrary(config.libraryRoot), config, vistas });
  run = await buildRunApp({ config, vistas });
});
afterAll(async () => { await app?.close(); await run?.close(); await rm(base, { recursive: true, force: true }); });

const ponerVista = (html: string, headers: Record<string, string> = W) =>
  app.inject({ method: 'PUT', url: '/api/vista', headers, payload: { html } });
const pathOf = (url: string) => new URL(url).pathname;

describe('PUT /api/vista', () => {
  it('sin Origin → 403; con Origin → url en el origen run', async () => {
    expect((await ponerVista(DOCENTE, { host: 'localhost:8620' })).statusCode).toBe(403);
    expect((await ponerVista(DOCENTE, { host: 'localhost:8620', origin: 'http://127.0.0.1:8621' })).statusCode).toBe(403);
    const r = await ponerVista(DOCENTE);
    expect(r.statusCode).toBe(200);
    expect(r.json().url).toMatch(/^http:\/\/127\.0\.0\.1:8621\/vista\/[0-9a-f]{32}\/$/);
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('HTML de más de 1 000 000 bytes → 400 fuente_grande', async () => {
    const r = await ponerVista('x'.repeat(1_000_001));
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: 'fuente_grande' });
  });
});

describe('GET /vista/<token>/ (origen run)', () => {
  it('sirve el HTML con las cabeceras exactas y la sonda antes del código del docente', async () => {
    const { url } = (await ponerVista(DOCENTE)).json();
    const r = await run.inject({ url: pathOf(url), headers: RUN_HOST });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(r.headers['content-security-policy']).toBe(`${PACKAGE_CSP}; frame-ancestors ${APP}`);
    expect(r.headers['content-security-policy']).toContain("form-action 'none'");
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    const body = r.body;
    expect(body.indexOf('forge-sonda')).toBeGreaterThan(-1);
    expect(body.indexOf('forge-sonda')).toBeLessThan(body.indexOf('<title>t</title>'));
    expect(body.indexOf('<head><script>')).toBeGreaterThan(-1);
    expect(body).toContain('<p id="docente">Hola</p>');
  });

  it('la vista no se sirve desde el origen app ni con otro Host', async () => {
    const { url } = (await ponerVista(DOCENTE)).json();
    const enApp = await app.inject({ url: pathOf(url), headers: { host: 'localhost:8620' } });
    expect(enApp.statusCode).toBe(404);
    expect(enApp.body).not.toContain('forge-sonda');
    expect((await run.inject({ url: pathOf(url), headers: { host: 'evil.test:8621' } })).statusCode).toBe(403);
  });

  it('token inventado → 404', async () => {
    expect((await run.inject({ url: `/vista/${'a'.repeat(32)}/`, headers: RUN_HOST })).statusCode).toBe(404);
    expect((await run.inject({ url: '/vista/../runtime/', headers: RUN_HOST })).statusCode).toBe(404);
  });
});

describe('VistaStore', () => {
  it('token de 32 hex; vencido → undefined', async () => {
    const s = createVistaStore({ ttlMs: 1 });
    const t = s.put('<p>');
    expect(t).toMatch(/^[0-9a-f]{32}$/);
    await new Promise((r) => setTimeout(r, 5));
    expect(s.get(t)).toBeUndefined();
  });

  it('token vencido por HTTP → 404', async () => {
    const config = loadLocalConfig({ FORGE_BIBLIOTECA: join(base, 'bib2') });
    const vistas = createVistaStore({ ttlMs: 1 });
    const r2 = await buildRunApp({ config, vistas });
    const t = vistas.put('<p>');
    await new Promise((r) => setTimeout(r, 5));
    expect((await r2.inject({ url: `/vista/${t}/`, headers: RUN_HOST })).statusCode).toBe(404);
    await r2.close();
  });

  it('con max: 2, la tercera vista descarta la primera', () => {
    const s = createVistaStore({ max: 2 });
    const [a, b, c] = [s.put('a'), s.put('b'), s.put('c')];
    expect(s.get(a)).toBeUndefined();
    expect(s.get(b)).toBe('b');
    expect(s.get(c)).toBe('c');
  });
});

describe('sonda', () => {
  it('ocupaZonaReservada', () => {
    expect(ocupaZonaReservada({ x: 1100, y: 680, w: 60, h: 30 }, 1280, 720)).toBe(true);
    expect(ocupaZonaReservada({ x: 100, y: 100, w: 60, h: 30 }, 1280, 720)).toBe(false);
    expect(ocupaZonaReservada({ x: 1030, y: 600, w: 10, h: 10 }, 1280, 720)).toBe(false);
    // Escalada: en 640×360 la zona es 120×32.
    expect(ocupaZonaReservada({ x: 530, y: 335, w: 10, h: 10 }, 640, 360)).toBe(true);
    expect(ocupaZonaReservada({ x: 500, y: 300, w: 10, h: 10 }, 640, 360)).toBe(false);
  });

  it('la función incrustada con toString() funciona sola', () => {
    const f = new Function(`return (${ocupaZonaReservada.toString()})`)() as typeof ocupaZonaReservada;
    expect(f({ x: 1100, y: 680, w: 60, h: 30 }, 1280, 720)).toBe(true);
    expect(f({ x: 100, y: 100, w: 60, h: 30 }, 1280, 720)).toBe(false);
  });

  it('la sonda solo escribe al origen de la app y es JS válido', () => {
    const js = probeJs(APP);
    expect(js).toContain(`postMessage(m, destino)`);
    expect(js).toContain(`var destino = "${APP}"`);
    expect(() => new Function(js)).not.toThrow();
  });

  it('sin <head> la sonda va al inicio, tras el doctype', () => {
    expect(injectProbe('<!doctype html><p>x</p>', APP).startsWith('<!doctype html><script>')).toBe(true);
    expect(injectProbe('<p>x</p>', APP).startsWith('<script>')).toBe(true);
  });

  it('el paquete exportado nunca lleva la sonda', () => {
    const html = PLANTILLAS.preguntas!.generar(PLANTILLAS.preguntas!.defecto);
    const files = buildHtmlPackage({ id: 'q', titulo: 'Q', descripcion: 'd', version: 1, tipo: 'interactivo', html, exportado: '2026-12-18T10:00:00.000Z' });
    for (const buf of files.values()) expect(buf.toString('utf8')).not.toContain('forge-sonda');
  });
});
