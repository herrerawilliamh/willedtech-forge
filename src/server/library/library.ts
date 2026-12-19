import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { MAX_SOURCE } from '../../runtime/protocol.js';
import { MAX_HTML_BYTES } from '../../shared/package.js';

/** id de proyecto y de paquete: también es nombre de carpeta, así que nunca sale de la raíz. */
export const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Nombres que Windows reserva para dispositivos (no se pueden usar como carpeta). */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/;
export const ProjectId = z.string().max(60).regex(ID_RE).refine((s) => !WINDOWS_RESERVED.test(s));
export const Titulo = z.string().trim().min(1).max(160);

export const TIPOS_PROYECTO = ['diagrama', 'interactivo', 'simulacion'] as const;
export type Tipo = (typeof TIPOS_PROYECTO)[number];
/** Cómo se creó cada versión (spec §6.1). Los proyectos del hito 1 son todos `mermaid`. */
export type Origen =
  | { forma: 'mermaid' }
  | { forma: 'plantilla'; plantilla: string; plantillaVersion: number; valores: unknown }
  | { forma: 'codigo' }
  /** Generado por la IA: la descripción que lo pidió y el modelo que respondió. Como código, nunca vuelve a plantilla. */
  | { forma: 'ia'; descripcion: string; modelo: string };
export type Proyecto = { id: string; titulo: string; tipo: Tipo; creado: string; version: number };
export type Version = { n: number; creado: string; origen: Origen; fuente: string };
export type Library = {
  root: string;
  list(): Promise<Proyecto[]>;
  /** Sin `opts`: diagrama Mermaid (hito 1). */
  create(id: string, titulo: string, fuente: string, opts?: { tipo: Tipo; origen: Origen }): Promise<Proyecto>;
  get(id: string): Promise<{ proyecto: Proyecto; ultima: Version }>;
  /** Sin `origen`: conserva la forma de la última versión (salvo plantilla, que exige sus valores). */
  /**
   * Guarda una versión nueva. Con `esperada`, solo si la vigente sigue siendo esa y escribiendo
   * exactamente la siguiente: si otra escritura se adelantó, `version_cambio` (nunca salta de número).
   */
  save(id: string, fuente: string, origen?: Origen, opts?: { esperada?: number }): Promise<Version>;
  getVersion(id: string, n: number): Promise<Version>;
  /** Mueve el proyecto a `<root>/.papelera/<id>-<fecha>-<azar>`: se puede recuperar a mano. */
  remove(id: string): Promise<void>;
};

export type LibraryErrorCode =
  | 'id_invalido' | 'titulo_invalido' | 'ya_existe' | 'no_existe' | 'fuente_grande' | 'ya_es_codigo' | 'forma_invalida' | 'version_cambio';
export class LibraryError extends Error {
  constructor(readonly code: LibraryErrorCode) { super(code); }
}

const ProyectoFile = z.object({
  id: ProjectId, titulo: z.string(), tipo: z.enum(TIPOS_PROYECTO), creado: z.string(), version: z.number().int().min(1),
});
export const OrigenSchema = z.discriminatedUnion('forma', [
  z.object({ forma: z.literal('mermaid') }),
  z.object({ forma: z.literal('plantilla'), plantilla: z.string().min(1).max(60), plantillaVersion: z.number().int().min(1), valores: z.unknown() }),
  z.object({ forma: z.literal('codigo') }),
  z.object({ forma: z.literal('ia'), descripcion: z.string().max(4000), modelo: z.string().max(100) }),
]);
const VersionFile = z.object({
  n: z.number().int().min(1), creado: z.string(), origen: OrigenSchema, fuente: z.string(),
});

const parseJson = (raw: string): unknown => { try { return JSON.parse(raw); } catch { return undefined; } };
const isCode = (e: unknown, code: string) => (e as NodeJS.ErrnoException)?.code === code;

function checkId(id: unknown): string {
  const r = ProjectId.safeParse(id);
  if (!r.success) throw new LibraryError('id_invalido');
  return r.data;
}
/** Límite por tipo: Mermaid en caracteres (como el runtime); HTML en bytes UTF-8. */
function checkFuente(fuente: unknown, tipo: Tipo): string {
  if (typeof fuente !== 'string') throw new LibraryError('fuente_grande');
  const grande = tipo === 'diagrama' ? fuente.length > MAX_SOURCE : Buffer.byteLength(fuente, 'utf8') > MAX_HTML_BYTES;
  if (grande) throw new LibraryError('fuente_grande');
  return fuente;
}
/** Diagrama ⇔ mermaid; interactivo/simulacion ⇔ plantilla o código. */
function checkOrigen(tipo: Tipo, origen: Origen) {
  if ((tipo === 'diagrama') !== (origen.forma === 'mermaid')) throw new LibraryError('forma_invalida');
}
/** Transiciones de forma: código o IA nunca vuelven a plantilla; plantilla solo pasa a código explícitamente. */
function nextOrigen(ultima: Origen, pedido: Origen | undefined): Origen {
  if (!pedido) {
    // Guardar texto a mano sobre una plantilla dejaría valores viejos: se exige pasar a código.
    if (ultima.forma === 'plantilla') throw new LibraryError('forma_invalida');
    // Editar a mano lo que hizo la IA: la descripción ya no describe la fuente.
    if (ultima.forma === 'ia') return { forma: 'codigo' };
    return ultima;
  }
  if (pedido.forma === 'plantilla') {
    if (ultima.forma === 'codigo' || ultima.forma === 'ia') throw new LibraryError('ya_es_codigo');
    if (ultima.forma === 'plantilla' && ultima.plantilla !== pedido.plantilla) throw new LibraryError('forma_invalida');
  }
  return pedido;
}
const sameOrigen = (a: Origen, b: Origen) => JSON.stringify(a) === JSON.stringify(b);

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

  /** Crea `<n>.json` con el primer número libre desde `from` (con `exacta`, solo `from`, atómico con `wx`). */
  async function writeNewVersion(id: string, from: number, fuente: string, origen: Origen, exacta = false): Promise<Version> {
    for (let n = from; ; n++) {
      const v: Version = { n, creado: new Date().toISOString(), origen, fuente };
      try {
        await writeFile(join(versionsDir(id), `${n}.json`), JSON.stringify(v, null, 2), { flag: 'wx' });
        return v;
      } catch (e) {
        if (!isCode(e, 'EEXIST')) throw e;
        if (exacta) throw new LibraryError('version_cambio');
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

    async create(id, titulo, fuente, opts) {
      id = checkId(id);
      const t = Titulo.safeParse(titulo);
      if (!t.success) throw new LibraryError('titulo_invalido');
      const { tipo, origen }: { tipo: Tipo; origen: Origen } = opts ?? { tipo: 'diagrama', origen: { forma: 'mermaid' } };
      checkOrigen(tipo, origen);
      fuente = checkFuente(fuente, tipo);
      await mkdir(root, { recursive: true });
      try { await mkdir(dir(id)); } catch (e) {
        if (isCode(e, 'EEXIST')) throw new LibraryError('ya_existe');
        throw e;
      }
      await mkdir(versionsDir(id));
      const v = await writeNewVersion(id, 1, fuente, origen);
      const p: Proyecto = { id, titulo: t.data, tipo, creado: v.creado, version: v.n };
      await writeJsonAtomic(join(dir(id), 'proyecto.json'), p);
      return p;
    },

    async get(id) {
      id = checkId(id);
      const proyecto = await readProyecto(id);
      const ultima = await latest(id);
      return { proyecto: { ...proyecto, version: ultima.n }, ultima };
    },

    async save(id, fuente, pedido, opts) {
      id = checkId(id);
      const proyecto = await readProyecto(id);
      fuente = checkFuente(fuente, proyecto.tipo);
      const ultima = await latest(id);
      const esperada = opts?.esperada;
      if (esperada !== undefined && ultima.n !== esperada) throw new LibraryError('version_cambio');
      const origen = nextOrigen(ultima.origen, pedido);
      checkOrigen(proyecto.tipo, origen);
      if (ultima.fuente === fuente && sameOrigen(ultima.origen, origen)) return ultima;
      const v = await writeNewVersion(id, ultima.n + 1, fuente, origen, esperada !== undefined);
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
