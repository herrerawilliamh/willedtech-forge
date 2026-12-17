import type { Database, Queryable } from './client.js';

export type Role = 'owner' | 'editor' | 'viewer';
const RANK: Record<Role, number> = { viewer: 1, editor: 2, owner: 3 };

export class NotFoundError extends Error {
  readonly status = 404;
  constructor() { super('not_found'); }
}
export class ForbiddenError extends Error {
  readonly status = 404; // 404 uniforme: no revelar existencia (S9)
  constructor() { super('not_found'); }
}

export interface TenantContext {
  tx: Queryable;
  tenantId: string;
  userId: string;
  role: Role;
  requireRole(min: Role): void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Única puerta de acceso a datos de tenant (I3).
 * - SET LOCAL ROLE forge_app: aunque la conexión fuera de un rol más amplio, la transacción corre con RLS.
 * - Lee la membresía activa sin bloqueo de fila (S12): no bloquea la revocación. Las políticas
 *   reevalúan app_is_member() en cada sentencia (READ COMMITTED), así que una revocación
 *   confirmada aplica a toda sentencia que empiece después; la sentencia en curso termina.
 * - Todos los GUC con is_local=true → no sobreviven al COMMIT/ROLLBACK (sin contexto residual).
 */
export async function withTenantTransaction<T>(
  db: Database,
  userId: string,
  tenantId: string,
  fn: (ctx: TenantContext) => Promise<T>,
): Promise<T> {
  if (!UUID.test(tenantId)) throw new NotFoundError();
  return db.withConnection(async (conn) => {
    await conn.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    try {
      await conn.query('SET LOCAL ROLE forge_app');
      await conn.query("SELECT set_config('app.user_id', $1, true)", [userId]);
      const m = await conn.query<{ role: Role }>(
        "SELECT role FROM forge.membership WHERE tenant_id = $1 AND user_id = $2 AND status = 'active'",
        [tenantId, userId],
      );
      const role = m.rows[0]?.role;
      if (!role) throw new NotFoundError();
      await conn.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.role', $2, true)", [tenantId, role]);
      const ctx: TenantContext = {
        tx: conn, tenantId, userId, role,
        requireRole(min) { if (RANK[role] < RANK[min]) throw new ForbiddenError(); },
      };
      const out = await fn(ctx);
      await conn.query('COMMIT');
      return out;
    } catch (err) {
      await conn.query('ROLLBACK').catch(() => undefined);
      throw err;
    }
  });
}

/** Transacción de usuario sin tenant (listar mis tenants, crear tenant). */
export async function withUserTransaction<T>(db: Database, userId: string, fn: (tx: Queryable) => Promise<T>): Promise<T> {
  return db.withConnection(async (conn) => {
    await conn.query('BEGIN');
    try {
      await conn.query('SET LOCAL ROLE forge_app');
      await conn.query("SELECT set_config('app.user_id', $1, true)", [userId]);
      const out = await fn(conn);
      await conn.query('COMMIT');
      return out;
    } catch (err) {
      await conn.query('ROLLBACK').catch(() => undefined);
      throw err;
    }
  });
}

/** Transacción pública (sin sesión) restringida a una publicación por hash de token. */
export async function withPublicTransaction<T>(db: Database, tokenHash: string, fn: (tx: Queryable) => Promise<T>): Promise<T> {
  return db.withConnection(async (conn) => {
    await conn.query('BEGIN READ ONLY');
    try {
      await conn.query('SET LOCAL ROLE forge_public');
      await conn.query("SELECT set_config('app.pub_token_hash', $1, true)", [tokenHash]);
      const out = await fn(conn);
      await conn.query('COMMIT');
      return out;
    } catch (err) {
      await conn.query('ROLLBACK').catch(() => undefined);
      throw err;
    }
  });
}
