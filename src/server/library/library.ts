import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { MAX_SOURCE } from '../../runtime/protocol.js';

/** id de proyecto y de paquete: también es nombre de carpeta, así que nunca sale de la raíz. */
export const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Nombres que Windows reserva para dispositivos (no se pueden usar como carpeta). */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/;
export const ProjectId = z.string().max(60).regex(ID_RE).refine((s) => !WINDOWS_RESERVED.test(s));
export const Titulo = z.string().trim().min(1).max(160);

export type Proyecto = { id: string; titulo: string; tipo: 'diagrama'; creado: string; version: number };
export type Version = { n: number; creado: string; origen: { forma: 'mermaid' }; fuente: string };
export type Library = {
  root: string;
  list(): Promise<Proyecto[]>;
  create(id: string, titulo: string, fuente: string): Promise<Proyecto>;
  get(id: string): Promise<{ proyecto: Proyecto; ultima: Version }>;
  save(id: string, fuente: string): Promise<Version>;
  getVersion(id: string, n: number): Promise<Version>;
  /** Mueve el proyecto a `<root>/.papelera/<id>-<fecha>-<azar>`: se puede recuperar a mano. */
  remove(id: string): Promise<void>;
};

export type LibraryErrorCode = 'id_invalido' | 'titulo_invalido' | 'ya_existe' | 'no_existe' | 'fuente_grande';
export class LibraryError extends Error {
  constructor(readonly code: LibraryErrorCode) { super(code); }
}

const ProyectoFile = z.object({
  id: ProjectId, titulo: z.string(), tipo: z.literal('diagrama'), creado: z.string(), version: z.number().int().min(1),
});
const VersionFile = z.object({
  n: z.number().int().min(1), creado: z.string(), origen: z.object({ forma: z.literal('mermaid') }), fuente: z.string(),
});

const parseJson = (raw: string): unknown => { try { return JSON.parse(raw); } catch { return undefined; } };
const isCode = (e: unknown, code: string) => (e as NodeJS.ErrnoException)?.code === code;

function checkId(id: unknown): string {
  const r = ProjectId.safeParse(id);
  if (!r.success) throw new LibraryError('id_invalido');
  return r.data;
}
function checkFuente(fuente: unknown): string {
  if (typeof fuente !== 'string' || fuente.length > MAX_SOURCE) throw new LibraryError('fuente_grande');
  return fuente;
}

/** Escribe completo en un temporal propio y lo renombra: nadie lee un JSON a medias. */
async function writeJsonAtomic(file: string, data: unknown) {
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(data, null, 2), { flag: 'wx' });
    await rename(tmp, file);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
}

/**
 * Biblioteca en archivos: `<root>/<id>/proyecto.json` y `<root>/<id>/versiones/<n>.json`.
 * Las versiones son inmutables; la numeración usa `wx` (falla si existe) y reintenta n+1,
 * así dos guardados simultáneos nunca se pisan. La versión vigente es la mayor en disco.
 */
export function createLibrary(root: string): Library {
  const dir = (id: string) => join(root, id);
  const versionsDir = (id: string) => join(root, id, 'versiones');

  async function versionNumbers(id: string): Promise<number[]> {
    let names: string[];
    try { names = await readdir(versionsDir(id)); } catch (e) {
      if (isCode(e, 'ENOENT')) throw new LibraryError('no_existe');
      throw e;
    }
    return names.map((f) => /^([1-9][0-9]{0,8})\.json$/.exec(f)?.[1]).filter((s): s is string => !!s).map(Number).sort((a, b) => a - b);
  }

  async function readProyecto(id: string): Promise<Proyecto> {
    let raw: string;
    try { raw = await readFile(join(dir(id), 'proyecto.json'), 'utf8'); } catch (e) {
      if (isCode(e, 'ENOENT') || isCode(e, 'ENOTDIR')) throw new LibraryError('no_existe');
      throw e;
    }
    const p = ProyectoFile.safeParse(parseJson(raw));
    if (!p.success || p.data.id !== id) throw new LibraryError('no_existe');
    return p.data;
  }

  async function readVersion(id: string, n: number): Promise<Version> {
    let raw: string;
    try { raw = await readFile(join(versionsDir(id), `${n}.json`), 'utf8'); } catch (e) {
      if (isCode(e, 'ENOENT')) throw new LibraryError('no_existe');
      throw e;
    }
    const v = VersionFile.safeParse(parseJson(raw));
    if (!v.success || v.data.n !== n) throw new LibraryError('no_existe');
    return v.data;
  }

  async function latest(id: string): Promise<Version> {
    const ns = await versionNumbers(id);
    const n = ns.at(-1);
    if (!n) throw new LibraryError('no_existe');
    return readVersion(id, n);
  }

  /** Crea `<n>.json` con el primer número libre desde `from`. */
  async function writeNewVersion(id: string, from: number, fuente: string): Promise<Version> {
    for (let n = from; ; n++) {
      const v: Version = { n, creado: new Date().toISOString(), origen: { forma: 'mermaid' }, fuente };
      try {
        await writeFile(join(versionsDir(id), `${n}.json`), JSON.stringify(v, null, 2), { flag: 'wx' });
        return v;
      } catch (e) {
        if (!isCode(e, 'EEXIST')) throw e;
      }
    }
  }

  return {
    root,
    async list() {
      let names: string[];
      try { names = await readdir(root); } catch (e) {
        if (isCode(e, 'ENOENT')) return [];
        throw e;
      }
      const out: Proyecto[] = [];
      for (const name of names.sort()) {
        if (!ProjectId.safeParse(name).success) continue;
        try {
          const p = await readProyecto(name);
          const ns = await versionNumbers(name);
          out.push({ ...p, version: ns.at(-1) ?? p.version });
        } catch { /* carpeta ajena o rota: se ignora */ }
      }
      return out;
    },

    async create(id, titulo, fuente) {
      id = checkId(id);
      const t = Titulo.safeParse(titulo);
      if (!t.success) throw new LibraryError('titulo_invalido');
      fuente = checkFuente(fuente);
      await mkdir(root, { recursive: true });
      try { await mkdir(dir(id)); } catch (e) {
        if (isCode(e, 'EEXIST')) throw new LibraryError('ya_existe');
        throw e;
      }
      await mkdir(versionsDir(id));
      const v = await writeNewVersion(id, 1, fuente);
      const p: Proyecto = { id, titulo: t.data, tipo: 'diagrama', creado: v.creado, version: v.n };
      await writeJsonAtomic(join(dir(id), 'proyecto.json'), p);
      return p;
    },

    async get(id) {
      id = checkId(id);
      const proyecto = await readProyecto(id);
      const ultima = await latest(id);
      return { proyecto: { ...proyecto, version: ultima.n }, ultima };
    },

    async save(id, fuente) {
      id = checkId(id);
      fuente = checkFuente(fuente);
      const proyecto = await readProyecto(id);
      const ultima = await latest(id);
      if (ultima.fuente === fuente) return ultima;
      const v = await writeNewVersion(id, ultima.n + 1, fuente);
      // proyecto.json es informativo (la vigente es la mayor en disco); nunca baja de número.
      const n = (await versionNumbers(id)).at(-1) ?? v.n;
      if (n > proyecto.version) await writeJsonAtomic(join(dir(id), 'proyecto.json'), { ...proyecto, version: n });
      return v;
    },

    async remove(id) {
      id = checkId(id);
      await readProyecto(id); // no_existe si no es un proyecto de Forge
      const papelera = join(root, '.papelera');
      await mkdir(papelera, { recursive: true });
      const fecha = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
      await rename(dir(id), join(papelera, `${id}-${fecha}-${randomBytes(3).toString('hex')}`));
    },

    async getVersion(id, n) {
      id = checkId(id);
      if (!Number.isInteger(n) || n < 1) throw new LibraryError('no_existe');
      await readProyecto(id);
      return readVersion(id, n);
    },
  };
}
