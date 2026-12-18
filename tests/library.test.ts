import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLibrary, LibraryError, type Library } from '../src/server/library/library.js';
import { resolveLibraryRoot } from '../src/server/library/paths.js';
import { MAX_SOURCE } from '../src/runtime/protocol.js';

let base: string;
let root: string;
let lib: Library;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'forge-lib-'));
  root = join(base, 'bib');
  lib = createLibrary(root);
});
afterEach(async () => { await rm(base, { recursive: true, force: true }); });

const codeOf = async (p: Promise<unknown>) => {
  try { await p; } catch (e) { return e instanceof LibraryError ? e.code : `otro:${String(e)}`; }
  return 'sin_error';
};

describe('biblioteca', () => {
  it('crea un proyecto en la versión 1 y lo lee', async () => {
    const p = await lib.create('pendulo', 'Péndulo', 'graph TD;A-->B');
    expect(p).toMatchObject({ id: 'pendulo', titulo: 'Péndulo', tipo: 'diagrama', version: 1 });
    const { proyecto, ultima } = await lib.get('pendulo');
    expect(proyecto.version).toBe(1);
    expect(ultima).toMatchObject({ n: 1, origen: { forma: 'mermaid' }, fuente: 'graph TD;A-->B' });
    expect(JSON.parse(await readFile(join(root, 'pendulo', 'versiones', '1.json'), 'utf8')).fuente).toBe('graph TD;A-->B');
  });

  it('rechaza ids inválidos sin crear carpetas fuera de la raíz', async () => {
    for (const id of ['../x', 'A', '', 'a'.repeat(61), 'con', 'a--b', '-a', 'a/b']) {
      expect(await codeOf(lib.create(id, 'T', 'x'))).toBe('id_invalido');
    }
    expect(await readdir(base)).toEqual(expect.not.arrayContaining(['x']));
    expect(await codeOf(lib.get('../x'))).toBe('id_invalido');
    expect(await codeOf(lib.save('A', 'x'))).toBe('id_invalido');
  });

  it('no deja crear dos veces el mismo id', async () => {
    await lib.create('pendulo', 'Péndulo', 'a');
    expect(await codeOf(lib.create('pendulo', 'Otro', 'b'))).toBe('ya_existe');
    expect((await lib.get('pendulo')).ultima.fuente).toBe('a');
  });

  it('guardar la misma fuente no crea versión; una distinta sí', async () => {
    await lib.create('p', 'P', 'a');
    expect((await lib.save('p', 'a')).n).toBe(1);
    expect((await lib.save('p', 'b')).n).toBe(2);
    expect((await lib.get('p')).proyecto.version).toBe(2);
    expect((await lib.getVersion('p', 1)).fuente).toBe('a');
    expect(await codeOf(lib.getVersion('p', 9))).toBe('no_existe');
  });

  it('dos guardados simultáneos crean dos versiones distintas', async () => {
    await lib.create('p', 'P', 'x');
    const vs = await Promise.all([lib.save('p', 'a'), lib.save('p', 'b')]);
    expect(vs.map((v) => v.n).sort()).toEqual([2, 3]);
    const files = (await readdir(join(root, 'p', 'versiones'))).sort();
    expect(files).toEqual(['1.json', '2.json', '3.json']);
    const fuentes = await Promise.all([2, 3].map(async (n) => (await lib.getVersion('p', n)).fuente));
    expect(fuentes.sort()).toEqual(['a', 'b']);
    expect((await lib.get('p')).proyecto.version).toBe(3);
  });

  it('rechaza fuentes mayores que MAX_SOURCE', async () => {
    expect(await codeOf(lib.create('p', 'P', 'x'.repeat(MAX_SOURCE + 1)))).toBe('fuente_grande');
    await lib.create('p', 'P', 'x');
    expect(await codeOf(lib.save('p', 'x'.repeat(MAX_SOURCE + 1)))).toBe('fuente_grande');
  });

  it('get y save de un proyecto que no existe dan no_existe', async () => {
    expect(await codeOf(lib.get('nada'))).toBe('no_existe');
    expect(await codeOf(lib.save('nada', 'x'))).toBe('no_existe');
  });

  it('list ignora carpetas sin proyecto.json válido', async () => {
    expect(await lib.list()).toEqual([]);
    await lib.create('b', 'B', 'x');
    await lib.create('a', 'A', 'x');
    await mkdir(join(root, 'vacia'));
    await mkdir(join(root, 'roto'));
    await writeFile(join(root, 'roto', 'proyecto.json'), '{no es json');
    await mkdir(join(root, 'ajeno'));
    await writeFile(join(root, 'ajeno', 'proyecto.json'), JSON.stringify({ id: 'otro', titulo: 'x' }));
    await writeFile(join(root, 'config.json'), '{}');
    expect((await lib.list()).map((p) => p.id)).toEqual(['a', 'b']);
  });
});

describe('resolveLibraryRoot', () => {
  it('usa FORGE_BIBLIOTECA tal cual', () => {
    expect(resolveLibraryRoot({ FORGE_BIBLIOTECA: 'C:/x' })).toBe('C:/x');
  });
  it('borrar mueve el proyecto a .papelera (recuperable) y deja libre el id', async () => {
    await lib.create('malo', 'Malo', 'graph TD;A');
    await lib.remove('malo');
    expect((await lib.list()).map((p) => p.id)).not.toContain('malo');
    expect(await codeOf(lib.get('malo'))).toBe('no_existe');
    const papelera = await readdir(join(root, '.papelera'));
    expect(papelera).toHaveLength(1);
    expect(papelera[0]).toMatch(/^malo-\d{8}T\d{6}/);
    expect(JSON.parse(await readFile(join(root, '.papelera', papelera[0]!, 'versiones', '1.json'), 'utf8')).fuente).toBe('graph TD;A');
    await lib.create('malo', 'Otra vez', 'graph TD;B'); // el id queda libre
    await lib.remove('malo');
    expect(await readdir(join(root, '.papelera'))).toHaveLength(2);
  });
  it('borrar un id inexistente o inválido no toca nada', async () => {
    expect(await codeOf(lib.remove('nada'))).toBe('no_existe');
    expect(await codeOf(lib.remove('../x'))).toBe('id_invalido');
  });
  it('sin variable termina en WillEdTech Forge', () => {
    expect(resolveLibraryRoot({}).endsWith('WillEdTech Forge')).toBe(true);
  });
});
