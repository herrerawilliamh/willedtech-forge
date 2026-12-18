import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/app.js';
import { loadLocalConfig } from '../src/server/config.js';
import { almacenMemoria, almacenWindows, PS_ARGS, type AlmacenClave } from '../src/server/ia/clave.js';
import { createLibrary } from '../src/server/library/library.js';

const H = { host: 'localhost:8620' };
const W = { host: 'localhost:8620', origin: 'http://localhost:8620' };
// Clave de mentira con el formato de Anthropic: nunca se usa una real en pruebas.
const CLAVE = 'sk-ant-api03-PRUEBA_falsa-0123456789abcdefXYZ';

let base: string;
let app: FastifyInstance;
let clave: AlmacenClave;
let registros: string[];

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'forge-ia-clave-'));
  registros = [];
  const config = loadLocalConfig({ FORGE_BIBLIOTECA: join(base, 'bib') });
  clave = almacenMemoria();
  app = await buildApp({
    library: createLibrary(config.libraryRoot), config, clave,
    logger: { level: 'trace', stream: { write: (s: string) => { registros.push(s); } } },
  });
});
afterEach(async () => { await app.close(); await rm(base, { recursive: true, force: true }); });

const estado = async () => {
  const r = await app.inject({ url: '/api/ia/estado', headers: H });
  expect(r.statusCode).toBe(200);
  return r;
};
const guardar = (payload: unknown, headers: Record<string, string> = W) =>
  app.inject({ method: 'PUT', url: '/api/ia/clave', headers, payload: payload as Record<string, unknown> });

describe('clave de IA del docente', () => {
  it('sin clave: estado configurada:false y el modelo', async () => {
    expect((await estado()).json()).toEqual({ configurada: false, modelo: 'claude-opus-5-5' });
  });

  it('PUT con clave válida → 204; estado configurada:true sin la clave en el cuerpo', async () => {
    const r = await guardar({ clave: CLAVE });
    expect(r.statusCode).toBe(204);
    expect(r.body).toBe('');
    const e = await estado();
    expect(e.json()).toMatchObject({ configurada: true });
    expect(e.body).not.toContain(CLAVE);
    expect(await clave.leer()).toBe(CLAVE);
  });

  it('PUT sin Origin → 403 y no guarda', async () => {
    expect((await guardar({ clave: CLAVE }, H)).statusCode).toBe(403);
    expect(await clave.leer()).toBeNull();
  });

  it('formato inválido → 400 cuerpo_invalido, sin eco del valor', async () => {
    for (const payload of [{ clave: 'hola' }, { clave: 'sk-ant-corta' }, { clave: `${CLAVE}'; rm -rf /` }, { clave: CLAVE, extra: 1 }, {}]) {
      const r = await guardar(payload);
      expect(r.statusCode, JSON.stringify(payload)).toBe(400);
      expect(r.json()).toEqual({ error: 'cuerpo_invalido' });
      expect(r.body).not.toContain('sk-ant');
    }
    expect(await clave.leer()).toBeNull();
  });

  it('DELETE → 204 y luego configurada:false', async () => {
    await guardar({ clave: CLAVE });
    expect((await app.inject({ method: 'DELETE', url: '/api/ia/clave', headers: W })).statusCode).toBe(204);
    expect((await estado()).json()).toMatchObject({ configurada: false });
    expect((await app.inject({ method: 'DELETE', url: '/api/ia/clave', headers: H })).statusCode).toBe(403);
  });

  it('ningún registro contiene la clave; el logger redacta req.body.clave', async () => {
    await guardar({ clave: CLAVE });
    await estado();
    // Si alguien activa el registro de cuerpos, la redacción la tapa.
    app.log.info({ body: { clave: CLAVE } }, 'cuerpo');
    app.log.info({ clave: CLAVE }, 'clave');
    expect(registros.length).toBeGreaterThan(2);
    expect(registros.join('\n')).not.toContain(CLAVE);
    expect(registros.filter((r) => r.includes('[Redacted]'))).toHaveLength(2);
  });
});

describe('almacén de Windows (PasswordVault vía PowerShell)', () => {
  it('la clave nunca va en los argumentos: entra por stdin en el script', async () => {
    const scripts: string[] = [];
    const w = almacenWindows(async (script) => { scripts.push(script); return ''; });
    await w.guardar(CLAVE);
    expect(PS_ARGS.join(' ')).not.toContain('sk-ant');
    expect(PS_ARGS).toContain('-Command');
    expect(PS_ARGS.at(-1)).toBe('-');
    expect(scripts[0]).toContain(CLAVE);
    expect(scripts[0]).toContain('PasswordVault');
    expect(scripts[0]).toContain("'WillEdTech Forge'");
    expect(scripts[0]).toContain("'anthropic'");
  });

  it('rechaza guardar algo que no es una clave (no se inyecta en el script)', async () => {
    const scripts: string[] = [];
    const w = almacenWindows(async (script) => { scripts.push(script); return ''; });
    await expect(w.guardar("sk-ant-aaaaaaaaaaaaaaaaaaaaaaaa'; Remove-Item C:\\")).rejects.toThrow();
    expect(scripts).toEqual([]);
  });

  it('leer: vacío → null; con valor → la clave sin espacios', async () => {
    expect(await almacenWindows(async () => '').leer()).toBeNull();
    expect(await almacenWindows(async () => `${CLAVE}\r\n`).leer()).toBe(CLAVE);
  });

  it('un fallo de PowerShell no arrastra su salida (podría traer la clave) al error', async () => {
    const w = almacenWindows(async () => { throw new Error(`falló con ${CLAVE}`); });
    const e = await w.guardar(CLAVE).catch((x: Error) => x);
    expect(e).toBeInstanceOf(Error);
    expect(String((e as Error).message)).not.toContain(CLAVE);
    expect(JSON.stringify(e)).not.toContain(CLAVE);
  });
});
