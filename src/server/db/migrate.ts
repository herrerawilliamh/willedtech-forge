import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Queryable } from './client.js';

/** Clave del candado consultivo que serializa a los ejecutores de migraciones (F04). */
export const MIGRATION_LOCK = 7_301_946_120;

/**
 * Control de transacción o de rol de sesión dentro de un archivo: rompería la atomicidad
 * archivo + registro o dejaría la conexión con otro rol. `BEGIN` sin `;` (cuerpos plpgsql) y
 * `SET LOCAL ROLE` (termina con la transacción) sí se admiten. `END;` no se puede distinguir del cierre
 * de un bloque plpgsql: no se usa como COMMIT en las migraciones (revisión humana).
 */
const TX_CONTROL = /^\s*(?:BEGIN(?:\s+(?:TRANSACTION|WORK))?\s*;|BEGIN\s+(?:ISOLATION|READ|NOT\s+DEFERRABLE|DEFERRABLE)\b|(?:START\s+TRANSACTION|COMMIT|ROLLBACK|ABORT|SAVEPOINT|RELEASE\s+SAVEPOINT|PREPARE\s+TRANSACTION|SET\s+(?:SESSION\s+)?ROLE|SET\s+SESSION\s+AUTHORIZATION)\b)|\bCONCURRENTLY\b/im;

/** Único rol autorizado a migrar: dueño del esquema, sin superusuario ni BYPASSRLS (F01/F05). */
export const MIGRATOR_ROLE = 'forge_owner';

/**
 * Exige que la sesión sea exactamente forge_owner (session_user y current_user), sin
 * superusuario ni BYPASSRLS. Cualquier otro rol, incluso uno ordinario, se rechaza.
 */
export async function assertMigratorRole(conn: Queryable): Promise<void> {
  const { rows } = await conn.query<{ s: string; c: string; sup: boolean; bypass: boolean }>(
    'SELECT session_user AS s, current_user AS c, r.rolsuper AS sup, r.rolbypassrls AS bypass FROM pg_roles r WHERE r.rolname = session_user');
  const r = rows[0];
  if (!r || r.s !== MIGRATOR_ROLE || r.c !== MIGRATOR_ROLE || r.sup || r.bypass) {
    throw new Error(`migrations must run as ${MIGRATOR_ROLE} (not superuser, BYPASSRLS or any other role)`);
  }
}

export function assertMigrationSql(name: string, sql: string): void {
  if (TX_CONTROL.test(sql)) throw new Error(`migration ${name} must not contain transaction or role control statements`);
}

/**
 * Aplica migrations/*.sql en orden, una vez cada una (F04):
 * - Cada archivo y su fila en public.forge_migrations se confirman en la MISMA transacción:
 *   un fallo no deja cambios parciales ni registro; corregir el archivo y reintentar es seguro.
 * - pg_advisory_xact_lock serializa ejecutores concurrentes; el registro se vuelve a leer con el
 *   candado tomado, así que un segundo ejecutor nunca reaplica lo que el primero confirmó.
 */
export async function migrate(conn: Queryable, dir: string): Promise<string[]> {
  const files = (await readdir(dir)).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
  const sources = new Map<string, string>();
  for (const f of files) {
    const sql = await readFile(join(dir, f), 'utf8');
    assertMigrationSql(f, sql);
    sources.set(f, sql);
  }
  const multi = (conn as Queryable & { exec?: (s: string) => Promise<unknown> }).exec;
  const run = (sql: string) => (multi ? multi.call(conn, sql) : conn.query(sql));
  const applied: string[] = [];
  for (const f of files) {
    await conn.query('BEGIN');
    try {
      await conn.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
      await conn.query('CREATE TABLE IF NOT EXISTS public.forge_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
      const done = await conn.query('SELECT 1 FROM public.forge_migrations WHERE name = $1', [f]);
      if (done.rows.length === 0) {
        await run(sources.get(f)!);
        await conn.query('INSERT INTO public.forge_migrations (name) VALUES ($1)', [f]);
        applied.push(f);
      }
      await conn.query('COMMIT');
    } catch (e) {
      if (applied.at(-1) === f) applied.pop();
      await conn.query('ROLLBACK').catch(() => undefined);
      throw e;
    }
  }
  return applied;
}
