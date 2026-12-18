import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/app.js';
import { loadLocalConfig } from '../src/server/config.js';
import { checkCourse, createCourseStore, writePackage } from '../src/server/courses/courses.js';
import { createLibrary } from '../src/server/library/library.js';
import { buildDiagramPackage } from '../src/server/package/diagram.js';
import { PLANTILLAS } from '../src/shared/templates/index.js';
import { makePng } from './helpers/png.js';

const H = { host: 'localhost:8620' };
const W = { host: 'localhost:8620', origin: 'http://localhost:8620' };
const LINEA = '<!-- .slide: class="oc-demo oc-l-web" data-background-iframe="{{BASE_URL}}actividades/forge-pendulo/index.html" data-background-interactive -->';
const png = makePng(4, 4).toString('base64');

let base: string;
let curso: string;
let app: FastifyInstance;

async function fakeCourse(dir: string) {
  await mkdir(join(dir, 'public'), { recursive: true });
  await writeFile(join(dir, 'openclass.config.json'), '{}');
}
const exportar = (body: Record<string, unknown>, id = 'pendulo') =>
  app.inject({ method: 'POST', url: `/api/proyectos/${id}/exportar`, headers: W, payload: { curso, descripcion: 'Diagrama del péndulo', claro: png, oscuro: png, ...body } });
const listActividades = async () => (await readdir(join(curso, 'public', 'actividades')).catch(() => [])).filter((n) => !n.startsWith('.'));

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'forge-exp-'));
  curso = join(base, 'cursos', 'curso-a');
  await fakeCourse(curso);
  const config = loadLocalConfig({ FORGE_BIBLIOTECA: join(base, 'bib') });
  const library = createLibrary(config.libraryRoot);
  await library.create('pendulo', 'Péndulo', 'graph TD;A-->B');
  app = await buildApp({ library, config, cursos: createCourseStore(config.libraryRoot, { raicesPorDefecto: [join(base, 'cursos')] }) });
});
afterEach(async () => { await app.close(); await rm(base, { recursive: true, force: true }); });

describe('exportar a un curso de Author', () => {
  it('escribe el paquete y devuelve la línea exacta', async () => {
    const r = await exportar({});
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body).toMatchObject({ version: 1, linea: LINEA });
    expect(body.respaldo).toBeUndefined();
    const dir = join(curso, 'public', 'actividades', 'forge-pendulo');
    expect(body.carpeta).toBe(dir);
    expect((await readdir(dir)).sort()).toEqual(['forge.json', 'index.html']);
    const m = JSON.parse(await readFile(join(dir, 'forge.json'), 'utf8'));
    expect(m).toMatchObject({ contrato: 'forge-paquete-v1', id: 'pendulo', version: 1, descripcion: 'Diagrama del péndulo' });
  });

  it('re-exportar guarda la anterior en respaldos y deja la nueva completa', async () => {
    expect((await exportar({})).statusCode).toBe(200);
    await app.inject({ method: 'PUT', url: '/api/proyectos/pendulo', headers: W, payload: { fuente: 'graph LR;X-->Y' } });
    const r = await exportar({});
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ version: 2, respaldo: join(curso, 'respaldos', 'forge-pendulo-v1') });
    expect(JSON.parse(await readFile(join(curso, 'public', 'actividades', 'forge-pendulo', 'forge.json'), 'utf8')).version).toBe(2);
    expect(JSON.parse(await readFile(join(curso, 'respaldos', 'forge-pendulo-v1', 'forge.json'), 'utf8')).version).toBe(1);
    // misma versión otra vez: el respaldo no pisa el anterior
    expect((await exportar({})).json().respaldo).toBe(join(curso, 'respaldos', 'forge-pendulo-v2'));
    expect((await exportar({})).json().respaldo).toBe(join(curso, 'respaldos', 'forge-pendulo-v2-2'));
    expect(await readdir(join(curso, 'public', 'actividades'))).toEqual(['forge-pendulo']);
  });

  it('rechaza cursos inválidos sin escribir nada', async () => {
    const otro = join(base, 'cursos', 'otro');
    await mkdir(join(otro, 'public'), { recursive: true });
    const sinPublic = join(base, 'cursos', 'sin-public');
    await mkdir(sinPublic, { recursive: true });
    await writeFile(join(sinPublic, 'openclass.config.json'), '{}');
    await fakeCourse(join(base, 'cursos', 'hermano'));
    for (const c of ['relativo/x', otro, `${curso}/../hermano`, sinPublic, join(base, 'no-existe'), '', join(curso, 'openclass.config.json')]) {
      const r = await exportar({ curso: c });
      expect(r.statusCode, c).toBe(400);
      expect(r.json(), c).toEqual({ error: 'curso_invalido' });
    }
    expect(await listActividades()).toEqual([]);
    expect(await readdir(join(base, 'cursos', 'hermano', 'public'))).toEqual([]);
    expect(await readdir(join(otro, 'public'))).toEqual([]);
  });

  it('un PNG inválido → 400 y nada escrito', async () => {
    const r = await exportar({ claro: Buffer.from('no es png').toString('base64') });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('png_invalido');
    expect((await exportar({ oscuro: '%%%' })).statusCode).toBe(400);
    expect(await readdir(join(curso, 'public'))).toEqual([]);
  });

  it('proyecto inexistente → 404; sin Origin → 403; versión que cambió → 409', async () => {
    expect((await exportar({}, 'nada')).statusCode).toBe(404);
    const sin = await app.inject({ method: 'POST', url: '/api/proyectos/pendulo/exportar', headers: H, payload: { curso } });
    expect(sin.statusCode).toBe(403);
    const v = await exportar({ version: 7 });
    expect(v.statusCode).toBe(409);
    expect(v.json()).toEqual({ error: 'version_cambio' });
    expect(await readdir(join(curso, 'public'))).toEqual([]);
  });

  it('GET /api/cursos recuerda el curso usado y encuentra cursos en las raíces', async () => {
    const antes = (await app.inject({ url: '/api/cursos', headers: H })).json();
    expect(antes.recientes).toEqual([]);
    expect(antes.encontrados).toEqual([{ ruta: curso, nombre: 'curso-a' }]);
    await exportar({});
    const r = await app.inject({ url: '/api/cursos', headers: H });
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.json().recientes).toEqual([curso]);
  });
});

describe('exportar recursos HTML (hito 2)', () => {
  const exportarHtml = (id: string, body: Record<string, unknown> = {}) =>
    app.inject({ method: 'POST', url: `/api/proyectos/${id}/exportar`, headers: W, payload: { curso, descripcion: 'Simulación del péndulo', ...body } });
  const crear = (payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/api/proyectos', headers: W, payload });

  it('exporta una simulación sin PNG y responde con la línea', async () => {
    expect((await crear({ id: 'pend-h', titulo: 'Péndulo', plantilla: 'pendulo', valores: PLANTILLAS.pendulo!.defecto })).statusCode).toBe(201);
    const r = await exportarHtml('pend-h');
    expect(r.statusCode).toBe(200);
    expect(r.json().linea).toContain('actividades/forge-pend-h/index.html');
    const dir = join(curso, 'public', 'actividades', 'forge-pend-h');
    expect((await readdir(dir)).sort()).toEqual(['forge.json', 'index.html']);
    expect(JSON.parse(await readFile(join(dir, 'forge.json'), 'utf8'))).toMatchObject({ tipo: 'simulacion', id: 'pend-h', version: 1 });
    const html = await readFile(join(dir, 'index.html'), 'utf8');
    expect(html).not.toContain('forge-sonda');
  });

  it('simulación con claro/oscuro → 400 cuerpo_invalido; diagrama sin PNG → 400 cuerpo_invalido', async () => {
    await crear({ id: 'pend-h', titulo: 'Péndulo', plantilla: 'pendulo', valores: PLANTILLAS.pendulo!.defecto });
    const r = await exportarHtml('pend-h', { claro: png, oscuro: png });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: 'cuerpo_invalido' });
    const d = await exportarHtml('pendulo');
    expect(d.statusCode).toBe(400);
    expect(d.json()).toEqual({ error: 'cuerpo_invalido' });
    expect(await listActividades()).toEqual([]);
  });

  it('código con un CDN → 400 paquete_invalido con la URL y nada escrito', async () => {
    await crear({ id: 'cdn', titulo: 'CDN', tipo: 'interactivo', codigo: '<script src="https://cdn.jsdelivr.net/npm/x"></script>' });
    const r = await exportarHtml('cdn');
    expect(r.statusCode).toBe(400);
    const body = r.json();
    expect(body.error).toBe('paquete_invalido');
    expect(body.errores.some((e: string) => e.includes('https://cdn.jsdelivr.net/npm/x'))).toBe(true);
    expect(await listActividades()).toEqual([]);
  });
});

describe('writePackage', () => {
  it('si falla mover la versión anterior, la carpeta anterior queda intacta', async () => {
    const files1 = await buildDiagramPackage({ id: 'p', titulo: 'P', descripcion: 'd', version: 1, claro: makePng(), oscuro: makePng(), exportado: new Date().toISOString() });
    const real = await checkCourse(curso);
    await writePackage(real, 'p', files1);
    await writeFile(join(curso, 'respaldos'), 'un archivo donde va la carpeta de respaldos');
    const files2 = await buildDiagramPackage({ id: 'p', titulo: 'P', descripcion: 'd', version: 2, claro: makePng(), oscuro: makePng(), exportado: new Date().toISOString() });
    await expect(writePackage(real, 'p', files2)).rejects.toThrow();
    const m = JSON.parse(await readFile(join(curso, 'public', 'actividades', 'forge-p', 'forge.json'), 'utf8'));
    expect(m.version).toBe(1);
    expect((await readdir(join(curso, 'public', 'actividades'))).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('no escribe un paquete que no pasa la validación', async () => {
    const real = await checkCourse(curso);
    await expect(writePackage(real, 'p', new Map([['index.html', Buffer.from('<p>x</p>')]]))).rejects.toThrow();
    await expect(writePackage(real, '../x', new Map())).rejects.toThrow();
    expect(await listActividades()).toEqual([]);
  });

  it('dos exportaciones simultáneas dejan un paquete completo y un respaldo', async () => {
    const real = await checkCourse(curso);
    const mk = (v: number) => buildDiagramPackage({ id: 'p', titulo: 'P', descripcion: 'd', version: v, claro: makePng(), oscuro: makePng(), exportado: new Date().toISOString() });
    await writePackage(real, 'p', await mk(1));
    await Promise.all([writePackage(real, 'p', await mk(2)), writePackage(real, 'p', await mk(3))]);
    expect((await readdir(join(curso, 'public', 'actividades')))).toEqual(['forge-p']);
    expect((await readdir(join(curso, 'respaldos'))).length).toBe(2);
  });
});
