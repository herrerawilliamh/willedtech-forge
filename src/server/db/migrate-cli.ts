import { resolve } from 'node:path';
import pg from 'pg';
import { assertMigratorRole, migrate } from './migrate.js';

/**
 * Ejecuta las migraciones con MIGRATION_DATABASE_URL. Solo como forge_owner exacto: rechaza
 * superusuario, BYPASSRLS, forge_app y cualquier otro rol (F01/F05). Nunca imprime la URL.
 */
const url = process.env.MIGRATION_DATABASE_URL;
if (!url) throw new Error('MIGRATION_DATABASE_URL required');
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await assertMigratorRole(client);
  const applied = await migrate(client, resolve(import.meta.dirname, '../../../../migrations'));
  console.log(applied.length ? `applied: ${applied.join(', ')}` : 'up to date');
} finally {
  await client.end();
}
