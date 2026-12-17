/**
 * Abstracción mínima de conexión. Producción: pg.Pool (node-postgres).
 * Pruebas: PGlite (Postgres real en WASM, sin servicios externos).
 * Este módulo y tx.ts son los únicos que pueden tocar conexiones (regla de lint).
 */
export interface Queryable {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export interface Database {
  /** Presta una conexión exclusiva durante fn. */
  withConnection<T>(fn: (conn: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function createPgDatabase(connectionString: string, max = 10): Promise<Database> {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString, max });
  return {
    async withConnection(fn) {
      const client = await pool.connect();
      try {
        return await fn(client as unknown as Queryable);
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

/** Adaptador para PGlite: una sola conexión serializada con un mutex. */
export function createSerialDatabase(conn: Queryable & { close?: () => Promise<void> }): Database {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    withConnection(fn) {
      const run = tail.then(() => fn(conn));
      tail = run.catch(() => undefined);
      return run;
    },
    async close() {
      await conn.close?.();
    },
  };
}
