import { PGlite } from '@electric-sql/pglite';
import { join } from 'node:path';
import { createSerialDatabase, type Database, type Queryable } from '../../src/server/db/client.js';
import { migrate } from '../../src/server/db/migrate.js';
import { rolesSql } from './roles.js';

export const MIGRATIONS = join(import.meta.dirname, '../../migrations');

/**
 * Postgres (PGlite) con los roles de deploy/postgres/init/01-roles.sh y las migraciones
 * aplicadas como forge_owner (SET ROLE: las comprobaciones de permisos usan forge_owner, nunca
 * el superusuario). Después vuelve al superusuario para preparar datos de prueba.
 */
export async function freshDb(): Promise<{ db: Database; pg: PGlite; admin: Queryable }> {
  const pg = new PGlite();
  await pg.exec(rolesSql('postgres'));
  const admin = pg as unknown as Queryable;
  await pg.exec('SET ROLE forge_owner');
  try {
    await migrate(admin, MIGRATIONS);
  } finally {
    await pg.exec('RESET ROLE');
  }
  return { db: createSerialDatabase(admin), pg, admin };
}

export async function asApp<T>(pg: PGlite, userId: string, sql: string, params: unknown[] = []): Promise<T[]> {
  return pg.transaction(async (tx) => {
    await tx.query('SET LOCAL ROLE forge_app');
    await tx.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    return (await tx.query<T>(sql, params)).rows;
  });
}
