import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Fallos inyectados en `rename`: cada llamada consulta `fallos` (true = falla esa llamada).
const fallos: boolean[] = [];
vi.mock('node:fs/promises', async (orig) => {
  const real = await orig<typeof import('node:fs/promises')>();
  return {
    ...real,
    rename: async (a: string, b: string) => {
      if (fallos.shift()) throw Object.assign(new Error('EPERM inyectado'), { code: 'EPERM' });
      return real.rename(a, b);
    },
  };
});

const { checkCourse, CodedError, writePackage } = await import('../src/server/courses/courses.js');
const { buildDiagramPackage } = await import('../src/server/package/diagram.js');
const { makePng } = await import('./helpers/png.js');

let base: string;
let curso: string;
const mk = (version: number) =>
  buildDiagramPackage({ id: 'p', titulo: 'P', descripcion: 'd', version, claro: makePng(), oscuro: makePng(), exportado: new Date().toISOString() });
const versionEn = async (dir: string) => JSON.parse(await readFile(join(dir, 'forge.json'), 'utf8')).version;

beforeEach(async () => {
  fallos.length = 0;
  base = await mkdtemp(join(tmpdir(), 'forge-rest-'));
  curso = join(base, 'curso');
  await mkdir(join(curso, 'public'), { recursive: true });
  await writeFile(join(curso, 'openclass.config.json'), '{}');
});
afterEach(async () => { fallos.length = 0; await rm(base, { recursive: true, force: true }); });

describe('writePackage: restauración de la versión anterior', () => {
  it('si falla instalar el .tmp, devuelve la anterior a su sitio y propaga el error original', async () => {
    const real = await checkCourse(curso);
    await writePackage(real, 'p', await mk(1));
    fallos.push(false, true); // 1) destino → respaldo OK, 2) tmp → destino falla
    await expect(writePackage(real, 'p', await mk(2))).rejects.toThrow('EPERM inyectado');
    const act = join(curso, 'public', 'actividades');
    expect(await versionEn(join(act, 'forge-p'))).toBe(1);
    expect(await readdir(act)).toEqual(['forge-p']);
  });

  it('si también falla la restauración, informa restauracion_fallida con la ruta del respaldo y no lo borra', async () => {
    const real = await checkCourse(curso);
    await writePackage(real, 'p', await mk(1));
    fallos.push(false, true, true); // respaldo OK, instalar falla, restaurar falla
    const err = await writePackage(real, 'p', await mk(2)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CodedError);
    expect((err as InstanceType<typeof CodedError>).code).toBe('restauracion_fallida');
    const respaldo = join(real, 'respaldos', 'forge-p-v1');
    expect((err as InstanceType<typeof CodedError>).detalles?.join()).toContain(respaldo);
    expect(await versionEn(respaldo)).toBe(1);
    expect((await readdir(join(curso, 'public', 'actividades'))).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });
});
