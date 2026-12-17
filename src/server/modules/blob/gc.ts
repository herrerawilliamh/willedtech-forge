import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { SHA_RE } from './store.js';

/**
 * H4: reconciliación de blobs huérfanos (escritos por una publicación que luego hizo ROLLBACK).
 * - Por defecto es un informe (dry-run); solo borra con `apply: true`.
 * - Nunca toca archivos más recientes que `graceMs` (escrituras en curso).
 * - Antes de borrar, bajo el bloqueo exclusivo `withExclusive` (pg_advisory_xact_lock sobre
 *   BLOB_GC_LOCK), revalida que el hash no esté referenciado por ningún artefacto, de ninguna
 *   organización ni versión, y que el archivo siga siendo antiguo. Las publicaciones sostienen el
 *   mismo bloqueo en modo compartido desde antes de escribir el blob hasta su COMMIT, de modo que
 *   un blob recién escrito queda referenciado o su transacción ya terminó.
 * - Idempotente: ENOENT se ignora; ejecuciones concurrentes se serializan por el bloqueo.
 */
export type GcOptions = {
  dir: string;
  isReferenced: (sha: string) => Promise<boolean>;
  withExclusive: <T>(fn: () => Promise<T>) => Promise<T>;
  graceMs?: number;
  apply?: boolean;
  now?: () => number;
};
export type GcReport = { scanned: number; referenced: number; young: number; orphans: string[]; staleTmp: string[]; removed: number };

export const GC_DEFAULT_GRACE_MS = 24 * 60 * 60 * 1000;

async function mtimeMs(p: string): Promise<number | null> {
  try { return (await stat(p)).mtimeMs; } catch { return null; }
}

export async function collectOrphanBlobs(o: GcOptions): Promise<GcReport> {
  const grace = o.graceMs ?? GC_DEFAULT_GRACE_MS;
  const now = o.now ?? Date.now;
  const report: GcReport = { scanned: 0, referenced: 0, young: 0, orphans: [], staleTmp: [], removed: 0 };
  let shards: string[];
  try { shards = (await readdir(o.dir)).filter((d) => /^[0-9a-f]{2}$/.test(d)); } catch { return report; }
  const candidates: { sha?: string; path: string; name: string }[] = [];
  for (const shard of shards.sort()) {
    for (const name of (await readdir(join(o.dir, shard))).sort()) {
      const p = join(o.dir, shard, name);
      const isBlob = SHA_RE.test(name) && name.startsWith(shard);
      const isTmp = /\.tmp$/.test(name);
      if (!isBlob && !isTmp) continue; // nunca borra lo que no reconoce
      report.scanned++;
      const m = await mtimeMs(p);
      if (m === null) continue;
      if (now() - m < grace) { report.young++; continue; }
      if (isTmp) { report.staleTmp.push(join(shard, name)); candidates.push({ path: p, name }); continue; }
      if (await o.isReferenced(name)) { report.referenced++; continue; }
      report.orphans.push(name);
      candidates.push({ sha: name, path: p, name });
    }
  }
  if (!o.apply || !candidates.length) return report;
  await o.withExclusive(async () => {
    for (const c of candidates) {
      const m = await mtimeMs(c.path);
      if (m === null || now() - m < grace) continue;
      if (c.sha && (await o.isReferenced(c.sha))) continue;
      await rm(c.path, { force: true });
      report.removed++;
    }
  });
  return report;
}
