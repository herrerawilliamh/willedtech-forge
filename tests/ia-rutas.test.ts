import { request } from 'node:http';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/app.js';
import { loadLocalConfig } from '../src/server/config.js';
import { CodedError } from '../src/server/courses/courses.js';
import { almacenMemoria, type AlmacenClave } from '../src/server/ia/clave.js';
import type { GeneradorIA, PedidoIA } from '../src/server/ia/generador.js';
import { createLibrary, type Library } from '../src/server/library/library.js';
import { PLANTILLAS } from '../src/shared/templates/index.js';

const H = { host: 'localhost:8620' };
const W = { host: 'localhost:8620', origin: 'http://localhost:8620' };
// Clave de mentira con el formato de Anthropic: ninguna prueba llama a la API real.
const CLAVE = 'sk-ant-api03-PRUEBA_falsa-0123456789abcdefXYZ';
const HTML_OK = (t = 'Hola') => `<!doctype html><html lang="es"><head><title>${t}</title></head><body><button>${t}</button></body></html>`;
const HTML_MALO = '<!doctype html><html lang="es"><head><script src="https://cdn.example.com/x.js"></script></head><body></body></html>';

let base: string;
let app: FastifyInstance;
let clave: AlmacenClave;
let library: Library;
let llamadas: { p: PedidoIA; clave: string; signal: AbortSignal }[];
let respuestas: (string | ((p: PedidoIA, s: AbortSignal) => Promise<string>))[];

/** Generador falso: devuelve en orden los HTML de `respuestas` (el último se repite). */
const generador: GeneradorIA = async (p, k, signal) => {
  llamadas.push({ p, clave: k, signal });
  const r = respuestas.length > 1 ? respuestas.shift()! : respuestas[0]!;
  const html = typeof r === 'string' ? r : await r(p, signal);
  return { titulo: 'Título de la IA', html, notas: 'Notas de la IA.', modelo: 'claude-opus-5-5' };
};

async function montar(opts: { timeoutMs?: number } = {}) {
  const config = loadLocalConfig({ FORGE_BIBLIOTECA: join(base, 'bib') });
  library = createLibrary(config.libraryRoot);
  app = await buildApp({ library, config, clave, generador, iaTimeoutMs: opts.timeoutMs });
}

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'forge-ia-rutas-'));
  clave = almacenMemoria(CLAVE);
  llamadas = [];
  respuestas = [HTML_OK()];
  await montar();
});
afterEach(async () => { await app.close(); await rm(base, { recursive: true, force: true }); });

const crear = (payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/api/ia/crear', headers: W, payload });
const cambios = (id: string, payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: `/api/proyectos/${id}/ia`, headers: W, payload });
const CREAR = { id: 'ia-agua', titulo: 'Ciclo del agua', tipo: 'interactivo', descripcion: 'Arrastrar conceptos al ciclo del agua' };
const versiones = async (id: string) => (await readdir(join(base, 'bib', id, 'versiones'))).sort();

async function archivos(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await archivos(p)); else out.push(p);
  }
  return out;
}

describe('modo IA: crear y pedir cambios', () => {
  it('crear → 201, versión 1 con forma ia, descripción y modelo', async () => {
    const r = await crear(CREAR);
    expect(r.statusCode).toBe(201);
    const d = r.json();
    expect(d.proyecto).toMatchObject({ id: 'ia-agua', titulo: 'Ciclo del agua', tipo: 'interactivo', version: 1 });
    expect(d.ultima.origen).toEqual({ forma: 'ia', descripcion: CREAR.descripcion, modelo: 'claude-opus-5-5' });
    expect(d.ultima.fuente).toBe(HTML_OK());
    expect(d.notas).toBe('Notas de la IA.');
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]!.p).toEqual({ descripcion: CREAR.descripcion, tipo: 'interactivo' });
    expect(llamadas[0]!.clave).toBe(CLAVE);
  });

  it('pedir cambios: el generador recibe la fuente vigente y queda la versión 2', async () => {
    await crear(CREAR);
    respuestas = [HTML_OK('Cambiado')];
    const r = await cambios('ia-agua', { descripcion: 'Agrega un botón de reinicio' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ n: 2, fuente: HTML_OK('Cambiado'), origen: { forma: 'ia', descripcion: 'Agrega un botón de reinicio' } });
    expect(llamadas[1]!.p).toEqual({ descripcion: 'Agrega un botón de reinicio', tipo: 'interactivo', actual: HTML_OK() });
    expect(await versiones('ia-agua')).toEqual(['1.json', '2.json']);
  });

  it('falla una vez y luego acierta → 2 llamadas, la segunda con erroresPrevios', async () => {
    respuestas = [HTML_MALO, HTML_OK()];
    const r = await crear(CREAR);
    expect(r.statusCode).toBe(201);
    expect(llamadas).toHaveLength(2);
    expect(llamadas[0]!.p.erroresPrevios).toBeUndefined();
    expect(llamadas[1]!.p.erroresPrevios!.join(' ')).toContain('https://cdn.example.com/x.js');
    expect(llamadas[1]!.p.actual).toBe(HTML_MALO);
  });

  it('falla dos veces → 422 ia_invalido con errores y sin proyecto en disco', async () => {
    respuestas = [HTML_MALO];
    const r = await crear(CREAR);
    expect(r.statusCode).toBe(422);
    expect(r.json().error).toBe('ia_invalido');
    expect(r.json().errores.join(' ')).toContain('URL externa');
    expect(llamadas).toHaveLength(2);
    expect((await app.inject({ url: '/api/proyectos/ia-agua', headers: H })).statusCode).toBe(404);
  });

  it('pedir cambios que fallan dos veces → 422 y sin versión nueva', async () => {
    await crear(CREAR);
    respuestas = ['<!doctype html><html><head><meta http-equiv="refresh" content="0"></head><body></body></html>'];
    const r = await cambios('ia-agua', { descripcion: 'Rómpelo' });
    expect(r.statusCode).toBe(422);
    expect(r.json().error).toBe('ia_invalido');
    expect(await versiones('ia-agua')).toEqual(['1.json']);
  });

  it('sin clave → 409 ia_sin_clave y el generador no se llama', async () => {
    await clave.borrar();
    expect((await crear(CREAR)).json()).toEqual({ error: 'ia_sin_clave' });
    expect((await crear(CREAR)).statusCode).toBe(409);
    expect(llamadas).toHaveLength(0);
  });

  it('cuerpo inválido, id existente o sin Origin → sin llamar al generador', async () => {
    expect((await crear({ ...CREAR, descripcion: '' })).statusCode).toBe(400);
    expect((await crear({ ...CREAR, descripcion: 'x'.repeat(4001) })).statusCode).toBe(400);
    expect((await crear({ ...CREAR, tipo: 'diagrama' })).statusCode).toBe(400);
    expect((await crear({ ...CREAR, id: '../x' })).json().error).toBe('id_invalido');
    expect((await app.inject({ method: 'POST', url: '/api/ia/crear', headers: H, payload: CREAR })).statusCode).toBe(403);
    expect(llamadas).toHaveLength(0);
    await crear(CREAR);
    expect((await crear(CREAR)).json().error).toBe('ya_existe');
    expect(llamadas).toHaveLength(1);
  });

  it('el error del proveedor llega como código y no guarda nada', async () => {
    respuestas = [async () => { throw new CodedError('ia_limite'); }];
    const r = await crear(CREAR);
    expect(r.statusCode).toBe(429);
    expect(r.json()).toEqual({ error: 'ia_limite' });
    expect((await app.inject({ url: '/api/proyectos/ia-agua', headers: H })).statusCode).toBe(404);
  });

  it('timeout de la ruta → 503 ia_no_disponible y la señal abortada', async () => {
    await app.close();
    await montar({ timeoutMs: 30 });
    respuestas = [(_p, s) => new Promise((_ok, ko) => s.addEventListener('abort', () => ko(new CodedError('ia_cancelada'))))];
    const r = await crear(CREAR);
    expect(r.statusCode).toBe(503);
    expect(r.json().error).toBe('ia_no_disponible');
    expect(llamadas[0]!.signal.aborted).toBe(true);
  });

  it('el docente cierra la conexión → la señal se aborta y no se guarda nada', async () => {
    let avisar!: () => void;
    const empezo = new Promise<void>((ok) => { avisar = ok; });
    let termino!: () => void;
    const fin = new Promise<void>((ok) => { termino = ok; });
    respuestas = [(_p, s) => new Promise((_ok, ko) => {
      avisar();
      s.addEventListener('abort', () => { ko(new CodedError('ia_cancelada')); setTimeout(termino, 20); });
    })];
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.server.address() as AddressInfo;
    const cuerpo = JSON.stringify(CREAR);
    const req = request({
      host: '127.0.0.1', port, method: 'POST', path: '/api/ia/crear',
      headers: { ...W, 'content-type': 'application/json', 'content-length': Buffer.byteLength(cuerpo) },
    });
    req.on('error', () => {});
    req.end(cuerpo);
    await empezo;
    req.destroy();
    await fin;
    expect(llamadas[0]!.signal.aborted).toBe(true);
    expect((await app.inject({ url: '/api/proyectos/ia-agua', headers: H })).statusCode).toBe(404);
  });

  it('el docente edita mientras la IA trabaja → 409 version_cambio y no se guarda sobre su cambio', async () => {
    await crear(CREAR);
    let avisar!: () => void;
    const empezo = new Promise<void>((ok) => { avisar = ok; });
    let soltar!: () => void;
    const listo = new Promise<void>((ok) => { soltar = ok; });
    respuestas = [async () => { avisar(); await listo; return HTML_OK('IA'); }];
    const pendiente = cambios('ia-agua', { descripcion: 'Otro cambio' });
    await empezo;
    const mano = await app.inject({ method: 'PUT', url: '/api/proyectos/ia-agua', headers: W, payload: { codigo: HTML_OK('Mano') } });
    expect(mano.statusCode).toBe(200);
    soltar();
    const r = await pendiente;
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toBe('version_cambio');
    expect(await versiones('ia-agua')).toEqual(['1.json', '2.json']);
    const ultima = (await library.get('ia-agua')).ultima;
    expect(ultima.fuente).toBe(HTML_OK('Mano'));
  });

  it('save con versión esperada: si otra escritura ganó el número, no salta al siguiente', async () => {
    await crear(CREAR);
    await expect(library.save('ia-agua', HTML_OK('B'), { forma: 'codigo' }, { esperada: 0 })).rejects.toMatchObject({ code: 'version_cambio' });
    const v = await library.save('ia-agua', HTML_OK('C'), { forma: 'codigo' }, { esperada: 1 });
    expect(v.n).toBe(2);
    expect(await versiones('ia-agua')).toEqual(['1.json', '2.json']);
  });

  it('doble envío sobre el mismo recurso → el segundo da 409 ia_ocupada sin llamar al modelo', async () => {
    await crear(CREAR);
    llamadas = [];
    let avisar!: () => void;
    const empezo = new Promise<void>((ok) => { avisar = ok; });
    let soltar!: () => void;
    const listo = new Promise<void>((ok) => { soltar = ok; });
    respuestas = [async () => { avisar(); await listo; return HTML_OK('IA'); }];
    const primero = cambios('ia-agua', { descripcion: 'Uno' });
    await empezo;
    const segundo = await cambios('ia-agua', { descripcion: 'Dos' });
    expect(segundo.statusCode).toBe(409);
    expect(segundo.json().error).toBe('ia_ocupada');
    soltar();
    expect((await primero).statusCode).toBe(200);
    expect(llamadas).toHaveLength(1);
    // Al terminar se libera: un nuevo pedido funciona.
    respuestas = [HTML_OK('Otra')];
    expect((await cambios('ia-agua', { descripcion: 'Tres' })).statusCode).toBe(200);
  });

  it('dos crear simultáneos con el mismo id → uno 201 y otro 409 ia_ocupada, una sola llamada', async () => {
    let soltar!: () => void;
    const listo = new Promise<void>((ok) => { soltar = ok; });
    let avisar!: () => void;
    const empezo = new Promise<void>((ok) => { avisar = ok; });
    respuestas = [async () => { avisar(); await listo; return HTML_OK(); }];
    const a = crear(CREAR);
    await empezo;
    const b = await crear(CREAR);
    expect(b.statusCode).toBe(409);
    expect(b.json().error).toBe('ia_ocupada');
    soltar();
    expect((await a).statusCode).toBe(201);
    expect(llamadas).toHaveLength(1);
  });

  it('un fallo o cancelación libera el recurso para el siguiente pedido', async () => {
    await crear(CREAR);
    respuestas = [async () => { throw new CodedError('ia_limite'); }];
    expect((await cambios('ia-agua', { descripcion: 'Uno' })).statusCode).toBe(429);
    respuestas = [HTML_OK('Bien')];
    expect((await cambios('ia-agua', { descripcion: 'Dos' })).statusCode).toBe(200);
  });

  it('tras generar, ningún archivo de la biblioteca contiene la clave', async () => {
    await crear(CREAR);
    await cambios('ia-agua', { descripcion: 'Otro cambio' });
    const todos = await archivos(join(base, 'bib'));
    expect(todos.length).toBeGreaterThan(0);
    for (const f of todos) expect(await readFile(f, 'utf8')).not.toContain(CLAVE);
  });

  it('plantilla: pedir cambios exige pasarACodigo; después la plantilla da 409 ya_es_codigo', async () => {
    const defecto = PLANTILLAS.pendulo!.defecto;
    await app.inject({ method: 'POST', url: '/api/proyectos', headers: W, payload: { id: 'ia-pend', titulo: 'P', plantilla: 'pendulo', valores: defecto } });
    const sin = await cambios('ia-pend', { descripcion: 'Más grande' });
    expect(sin.statusCode).toBe(400);
    expect(sin.json().error).toBe('forma_invalida');
    expect(llamadas).toHaveLength(0);
    const r = await cambios('ia-pend', { descripcion: 'Más grande', pasarACodigo: true });
    expect(r.statusCode).toBe(200);
    expect(r.json().origen.forma).toBe('ia');
    expect(llamadas[0]!.p.tipo).toBe('simulacion');
    const p = await app.inject({ method: 'PUT', url: '/api/proyectos/ia-pend', headers: W, payload: { plantilla: 'pendulo', valores: defecto } });
    expect(p.statusCode).toBe(409);
    expect(p.json().error).toBe('ya_es_codigo');
  });

  it('diagrama: pedir cambios → 400 forma_invalida sin llamar al generador', async () => {
    await app.inject({ method: 'POST', url: '/api/proyectos', headers: W, payload: { id: 'ia-diag', titulo: 'D', fuente: 'flowchart LR\nA-->B' } });
    expect((await cambios('ia-diag', { descripcion: 'x' })).json().error).toBe('forma_invalida');
    expect(llamadas).toHaveLength(0);
  });

  it('editar a mano un proyecto ia lo deja como código', async () => {
    await crear(CREAR);
    const r = await app.inject({ method: 'PUT', url: '/api/proyectos/ia-agua', headers: W, payload: { codigo: HTML_OK('Mano') } });
    expect(r.json().origen).toEqual({ forma: 'codigo' });
    expect((await library.get('ia-agua')).ultima.n).toBe(2);
  });
});
