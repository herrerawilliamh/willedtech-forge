import pg from 'pg';
import { collectOrphanBlobs, GC_DEFAULT_GRACE_MS } from '../modules/blob/gc.js';
import { BLOB_GC_LOCK } from '../modules/blob/store.js';

/**
 * H4: reconciliación de blobs. Uso: node dist/server/server/db/blob-gc-cli.js [--apply] [--grace-hours=N]
 * Sin --apply solo informa. Se conecta con MIGRATION_DATABASE_URL y lee referencias como
 * forge_blob_gc (NOLOGIN; solo SELECT de artifact.sha256 en todas las organizaciones, sin BYPASSRLS
 * ni acceso a tenant/membership). Nunca imprime la URL.
 */
const url = process.env.MIGRATION_DATABASE_URL;
const dir = process.env.BLOB_DIR;
if (!url || !dir) throw new Error('MIGRATION_DATABASE_URL and BLOB_DIR required');
const apply = process.argv.includes('--apply');
const g = process.argv.find((a) => a.startsWith('--grace-hours='));
const graceMs = g ? Number(g.split('=')[1]) * 3_600_000 : GC_DEFAULT_GRACE_MS;
if (!(graceMs >= 3_600_000)) throw new Error('--grace-hours must be >= 1');

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query('SET ROLE forge_blob_gc');
  const report = await collectOrphanBlobs({
    dir, apply, graceMs,
    isReferenced: async (sha) => (await client.query('SELECT 1 FROM forge.artifact WHERE sha256 = $1 LIMIT 1', [sha])).rowCount! > 0,
    withExclusive: async (fn) => {
      await client.query('BEGIN');
      try {
        await client.query('SELECT pg_advisory_xact_lock($1)', [BLOB_GC_LOCK]);
        const r = await fn();
        await client.query('COMMIT');
        return r;
      } catch (e) { await client.query('ROLLBACK'); throw e; }
    },
  });
  console.log(JSON.stringify({ apply, ...report, orphans: report.orphans.length, staleTmp: report.staleTmp.length }));
} finally {
  await client.end();
}
