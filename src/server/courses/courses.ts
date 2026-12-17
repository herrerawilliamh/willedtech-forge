import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, sep } from 'node:path';
import { z } from 'zod';
import { ProjectId } from '../library/library.js';
import type { PackageFiles } from '../package/manifest.js';
import { validatePackage } from '../package/validate.js';

/** Error con código para la API (`errors.ts` lo traduce a HTTP). */
export class CodedError extends Error {
  constructor(readonly code: string, readonly detalles?: string[]) { super(code); }
}

const MAX_RECIENTES = 10;
const CourseConfig = z.object({
  cursosRecientes: z.array(z.string()).default([]),
  raicesCursos: z.array(z.string()).optional(),
});

export type CourseStore = {
  recientes(): Promise<string[]>;
  recordar(ruta: string): Promise<void>;
  buscar(): Promise<{ ruta: string; nombre: string }[]>;
};

const isInside = (child: string, parent: string) => child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);
const isDir = async (p: string) => (await stat(p).catch(() => null))?.isDirectory() ?? false;
const isFile = async (p: string) => (await stat(p).catch(() => null))?.isFile() ?? false;

/**
 * Acepta solo la carpeta raíz de un curso de Author: ruta absoluta, sin `..`,
 * con `openclass.config.json` y `public/` (que no puede ser un enlace hacia fuera).
 * Devuelve la ruta real (sin enlaces simbólicos).
 */
export async function checkCourse(ruta: string): Promise<string> {
  if (typeof ruta !== 'string' || !ruta || ruta.length > 1000 || !isAbsolute(ruta) || ruta.split(/[\\/]/).includes('..')) {
    throw new CodedError('curso_invalido');
  }
  const real = await realpath(ruta).catch(() => null);
  if (!real || !(await isDir(real))) throw new CodedError('curso_invalido');
  if (!(await isFile(join(real, 'openclass.config.json')))) throw new CodedError('curso_invalido');
  const pub = await realpath(join(real, 'public')).catch(() => null);
  if (!pub || !(await isDir(pub)) || !isInside(pub, real) || pub === real) throw new CodedError('curso_invalido');
  return real;
}

/** Crea `dir` y comprueba que, resueltos los enlaces, siga dentro del curso. */
async function ensureInside(dir: string, curso: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  const real = await realpath(dir);
  if (!isInside(real, curso) || real === curso) throw new CodedError('curso_invalido');
  return real;
}

/** Una exportación por curso+id a la vez dentro de este proceso. */
const locks = new Map<string, Promise<unknown>>();
async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(fn);
  locks.set(key, run);
  try { return await run; } finally { if (locks.get(key) === run) locks.delete(key); }
}

async function previousVersion(dir: string): Promise<string> {
  try {
    const v = JSON.parse(await readFile(join(dir, 'forge.json'), 'utf8')).version;
    return Number.isInteger(v) && v > 0 ? String(v) : '0';
  } catch { return '0'; }
}

/**
 * Escribe el paquete en `<curso>/public/actividades/forge-<id>/`:
 * 1) todo en un `.tmp` propio, 2) valida, 3) mueve la versión anterior a `respaldos/forge-<id>-v<n>[-k]/`,
 * 4) renombra el `.tmp` al destino. Nunca queda una carpeta a medio escribir en el destino;
 * ante un error se borra solo el `.tmp` propio (y se devuelve la anterior a su sitio si ya se había movido;
 * si esa restauración falla, se lanza `restauracion_fallida` con la ruta del respaldo).
 * `curso` debe venir de `checkCourse`.
 */
export async function writePackage(curso: string, id: string, files: PackageFiles): Promise<{ carpeta: string; respaldo?: string }> {
  if (!ProjectId.safeParse(id).success) throw new CodedError('id_invalido');
  const v = validatePackage(files);
  if (!v.ok) throw new CodedError('paquete_invalido', v.errores);
  if (v.manifest.id !== id) throw new CodedError('paquete_invalido', ['forge.json: id no coincide con el proyecto.']);

  return withLock(`${curso}\0${id}`, async () => {
    const actividades = await ensureInside(join(curso, 'public', 'actividades'), curso);
    const destino = join(actividades, `forge-${id}`);
    const tmp = join(actividades, `.forge-${id}-${randomBytes(6).toString('hex')}.tmp`);
    let respaldo: string | undefined;
    try {
      await mkdir(tmp);
      for (const [ruta, buf] of files) {
        const file = join(tmp, ...ruta.split('/'));
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, buf, { flag: 'wx' });
      }
      const prev = await lstat(destino).catch(() => null);
      if (prev) {
        if (!prev.isDirectory()) throw new CodedError('curso_invalido');
        const respaldos = await ensureInside(join(curso, 'respaldos'), curso);
        const baseName = `forge-${id}-v${await previousVersion(destino)}`;
        let k = 1;
        do {
          respaldo = join(respaldos, k === 1 ? baseName : `${baseName}-${k}`);
          k++;
        } while (existsSync(respaldo));
        await rename(destino, respaldo);
      }
      try {
        await rename(tmp, destino);
      } catch (e) {
        if (respaldo) {
          const r = respaldo;
          respaldo = undefined;
          try {
            await rename(r, destino);
          } catch {
            // El destino quedó vacío: no se oculta; se informa dónde quedó la versión anterior para recuperarla.
            throw new CodedError('restauracion_fallida', [`La versión anterior quedó en ${r}; cópiala a ${destino}.`]);
          }
        }
        throw e;
      }
      return respaldo ? { carpeta: destino, respaldo } : { carpeta: destino };
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
}

async function writeJsonAtomic(file: string, data: unknown) {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(data, null, 2), { flag: 'wx' });
    await rename(tmp, file);
  } finally {
    await rm(tmp, { force: true });
  }
}

/** Cursos recientes y raíces donde buscar cursos, en `<biblioteca>/config.json`. */
export function createCourseStore(libraryRoot: string, opts: { raicesPorDefecto?: string[] } = {}): CourseStore {
  const file = join(libraryRoot, 'config.json');
  const defaults = opts.raicesPorDefecto ?? (existsSync('D:\\OpenClass\\Cursos') ? ['D:\\OpenClass\\Cursos'] : []);

  async function load() {
    try {
      const r = CourseConfig.safeParse(JSON.parse(await readFile(file, 'utf8')));
      if (r.success) return { cursosRecientes: r.data.cursosRecientes, raicesCursos: r.data.raicesCursos ?? defaults };
    } catch { /* sin config: valores por defecto */ }
    return { cursosRecientes: [] as string[], raicesCursos: defaults };
  }

  return {
    async recientes() { return (await load()).cursosRecientes; },
    async recordar(ruta) {
      const c = await load();
      const cursosRecientes = [ruta, ...c.cursosRecientes.filter((r) => r !== ruta)].slice(0, MAX_RECIENTES);
      await writeJsonAtomic(file, { cursosRecientes, raicesCursos: c.raicesCursos });
    },
    async buscar() {
      const out: { ruta: string; nombre: string }[] = [];
      for (const raiz of (await load()).raicesCursos) {
        if (!isAbsolute(raiz)) continue;
        const names = await readdir(raiz, { withFileTypes: true }).catch(() => []);
        for (const d of names) {
          if (!d.isDirectory() || d.name.startsWith('.')) continue;
          const ruta = join(raiz, d.name);
          if (await isFile(join(ruta, 'openclass.config.json'))) out.push({ ruta, nombre: d.name });
        }
      }
      return out.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    },
  };
}
