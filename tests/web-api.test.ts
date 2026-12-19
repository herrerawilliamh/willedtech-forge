import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, describe as describeErr } from '../src/web/api.js';

type Call = { url: string; init: RequestInit };
function mockFetch(status: number, body: unknown) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }));
  return calls;
}
afterEach(() => { vi.unstubAllGlobals(); });

describe('cliente de la API local', () => {
  it('exportar envía POST con JSON a /api/proyectos/<id>/exportar', async () => {
    const calls = mockFetch(200, { carpeta: 'c', version: 1, linea: 'l' });
    const body = { curso: 'D:/c', descripcion: 'd', claro: 'AA==', oscuro: 'AA==', version: 1 };
    expect(await api.exportar('pendulo', body)).toEqual({ carpeta: 'c', version: 1, linea: 'l' });
    expect(calls[0]!.url).toBe('/api/proyectos/pendulo/exportar');
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.credentials).toBe('same-origin');
    expect(new Headers(calls[0]!.init.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual(body);
  });

  it('el id va codificado en la URL', async () => {
    const calls = mockFetch(200, {});
    await api.proyecto('a/../b');
    expect(calls[0]!.url).toBe('/api/proyectos/a%2F..%2Fb');
  });

  it('las demás rutas usan el método y la URL esperados', async () => {
    const calls = mockFetch(200, {});
    await api.proyectos(); await api.crear('p', 'P', 'x'); await api.guardar('p', 'y'); await api.cursos();
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
      'GET /api/proyectos', 'POST /api/proyectos', 'PUT /api/proyectos/p', 'GET /api/cursos',
    ]);
    expect(calls.every((c) => c.init.credentials === 'same-origin')).toBe(true);
  });

  it('curso_invalido se explica en español', async () => {
    mockFetch(400, { error: 'curso_invalido' });
    const err = await api.exportar('pendulo', { curso: 'x', descripcion: 'd', claro: '', oscuro: '' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(describeErr(err)).toBe('Esa carpeta no es un curso de Author (falta openclass.config.json).');
  });

  it('id_invalido y ya_existe se explican en español', () => {
    expect(describeErr(new ApiError(400, 'id_invalido'))).toBe('Usa solo minúsculas, números y guiones.');
    expect(describeErr(new ApiError(409, 'ya_existe'))).toBe('Ya hay un recurso con ese identificador.');
  });
});

describe('cliente de la API local (hito 2)', () => {
  it('guardarPlantilla envía PUT con {plantilla, valores}', async () => {
    const calls = mockFetch(200, { n: 2 });
    await api.guardarPlantilla('pend', 'pendulo', { largo: 2 });
    expect(calls[0]!.url).toBe('/api/proyectos/pend');
    expect(calls[0]!.init.method).toBe('PUT');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ plantilla: 'pendulo', valores: { largo: 2 } });
  });

  it('guardarCodigo solo manda pasarACodigo cuando se pide', async () => {
    const calls = mockFetch(200, { n: 2 });
    await api.guardarCodigo('pend', '<p>');
    await api.guardarCodigo('pend', '<p>', true);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ codigo: '<p>' });
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ codigo: '<p>', pasarACodigo: true });
  });

  it('crear desde plantilla, código y vista', async () => {
    const calls = mockFetch(200, {});
    await api.crearDesdePlantilla('q', 'Q', 'preguntas', { titulo: 'T' });
    await api.crearCodigo('c', 'C', 'interactivo', '<p>');
    await api.vista('<p>');
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([['POST', '/api/proyectos'], ['POST', '/api/proyectos'], ['PUT', '/api/vista']]);
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ id: 'c', titulo: 'C', tipo: 'interactivo', codigo: '<p>' });
  });

  it('describe: textos del hito 2', async () => {
    expect(describeErr(new ApiError(409, 'ya_es_codigo'))).toBe('Este recurso ya está en código; edítalo en el editor.');
    expect(describeErr(new ApiError(400, 'cuerpo_invalido'))).toBe('Petición inválida.');
    mockFetch(400, { error: 'valores_invalidos', campo: 'gravedad' });
    const e1 = await api.guardarPlantilla('p', 'pendulo', {}).catch((e: unknown) => e);
    expect(describeErr(e1)).toBe('Revisa el campo «gravedad».');
    mockFetch(400, { error: 'paquete_invalido', errores: ['index.html: usa una URL externa: https://x'], detalles: ['index.html: usa una URL externa: https://x'] });
    const e2 = await api.exportar('p', { curso: 'c', descripcion: 'd' }).catch((e: unknown) => e);
    expect(describeErr(e2)).toBe('El recurso no cumple las reglas de Author: index.html: usa una URL externa: https://x');
  });
});

describe('cliente de la API local (hito 3, modo IA)', () => {
  it('iaCrear hace POST con el cuerpo esperado y pasa la señal', async () => {
    const calls = mockFetch(201, { proyecto: {}, ultima: {}, notas: '' });
    const ctl = new AbortController();
    await api.iaCrear('agua', 'Agua', 'interactivo', 'Un juego', ctl.signal);
    expect(calls[0]!.url).toBe('/api/ia/crear');
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.signal).toBe(ctl.signal);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ id: 'agua', titulo: 'Agua', tipo: 'interactivo', descripcion: 'Un juego' });
  });

  it('iaCambios, estado y clave usan el método y la URL esperados', async () => {
    const calls = mockFetch(200, {});
    const ctl = new AbortController();
    await api.iaCambios('a/b', 'Más grande', ctl.signal);
    await api.iaCambios('p', 'x', ctl.signal, true);
    await api.iaEstado(); await api.iaGuardarClave('sk-ant-x'); await api.iaBorrarClave();
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
      'POST /api/proyectos/a%2Fb/ia', 'POST /api/proyectos/p/ia', 'GET /api/ia/estado', 'PUT /api/ia/clave', 'DELETE /api/ia/clave',
    ]);
    expect(calls[0]!.init.signal).toBe(ctl.signal);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ descripcion: 'Más grande' });
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ descripcion: 'x', pasarACodigo: true });
    expect(JSON.parse(String(calls[3]!.init.body))).toEqual({ clave: 'sk-ant-x' });
  });

  it.each([
    ['ia_sin_clave', 'Configura tu clave de Anthropic para usar la IA.'],
    ['ia_clave_invalida', 'La clave no es válida. Revísala en Configurar IA.'],
    ['ia_sin_credito', 'Tu cuenta de Anthropic no tiene crédito disponible.'],
    ['ia_limite', 'Demasiadas peticiones seguidas. Espera un minuto.'],
    ['ia_no_disponible', 'El servicio de IA no responde. Inténtalo más tarde.'],
    ['ia_rechazo', 'La IA no quiso generar esto. Reformula la descripción.'],
    ['ia_corte', 'El recurso salió demasiado largo. Pide algo más sencillo.'],
    ['ia_cancelada', 'Generación cancelada.'],
    ['ia_ocupada', 'La IA ya está trabajando en este recurso. Espera a que termine.'],
  ])('describe %s', (code, texto) => {
    expect(describeErr(new ApiError(400, code))).toBe(texto);
  });

  it('describe ia_invalido con la lista de errores', () => {
    expect(describeErr(new ApiError(422, 'ia_invalido', ['index.html: usa localStorage']))).toBe(
      'La IA generó código que no cumple las reglas de Author: index.html: usa localStorage');
  });

  it('una petición abortada se describe como cancelada', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('aborted', 'AbortError'); }));
    const e = await api.iaCrear('a', 'A', 'interactivo', 'x', new AbortController().signal).catch((x: unknown) => x);
    expect(describeErr(e)).toBe('Generación cancelada.');
  });
});
