import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Almacén direccionado por contenido. La URL pública nunca deriva de este hash (S13). */
export interface BlobStore {
  put(bytes: Buffer): Promise<string>;
  get(sha256: string): Promise<Buffer | null>;
}
export const SHA_RE = /^[0-9a-f]{64}$/;
export const sha256Hex = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

/**
 * H4: clave del bloqueo consultivo que coordina publicaciones y recolector de huérfanos.
 * La publicación lo toma en modo compartido antes de escribir blobs y lo conserva hasta COMMIT;
 * el recolector lo toma en exclusivo para revalidar referencias y borrar (ver blob/gc.ts).
 */
export const BLOB_GC_LOCK = 0x466f72676542; // "ForgeB"

export function createFsBlobStore(dir: string): BlobStore {
  const path = (h: string) => join(dir, h.slice(0, 2), h);
  return {
    async put(bytes) {
      const h = sha256Hex(bytes);
      await mkdir(join(dir, h.slice(0, 2)), { recursive: true });
      // Sufijo aleatorio: dos escrituras concurrentes del mismo contenido no chocan en 'wx'.
      const tmp = `${path(h)}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`;
      try {
        await writeFile(tmp, bytes, { flag: 'wx' });
        // rename atómico: siempre deja un archivo completo y renueva su mtime (periodo de gracia del GC).
        await rename(tmp, path(h));
      } catch (e) {
        await rm(tmp, { force: true });
        throw e;
      }
      return h;
    },
    async get(h) {
      if (!SHA_RE.test(h)) return null;
      try { return await readFile(path(h)); } catch { return null; }
    },
  };
}

export function createMemoryBlobStore(): BlobStore {
  const m = new Map<string, Buffer>();
  return {
    async put(b) { const h = sha256Hex(b); m.set(h, Buffer.from(b)); return h; },
    async get(h) { return m.get(h) ?? null; },
  };
}
