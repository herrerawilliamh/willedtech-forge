import type { FastifyInstance } from 'fastify';
import { CreateTenantBody, type TenantDto } from '../../../shared/api.js';
import type { Database } from '../../db/client.js';
import { withUserTransaction } from '../../db/tx.js';

export function tenantRoutes(app: FastifyInstance, db: Database) {
  app.get('/api/tenants', async (req) => {
    const rows = await withUserTransaction(db, req.userId!, async (tx) => (await tx.query<TenantDto>(
      `SELECT t.id, t.name, m.role FROM forge.membership m JOIN forge.tenant t ON t.id = m.tenant_id
       WHERE m.user_id = current_setting('app.user_id', true) AND m.status = 'active' ORDER BY t.name`)).rows);
    return { tenants: rows };
  });
  app.post('/api/tenants', async (req, reply) => {
    const body = CreateTenantBody.parse(req.body);
    const id = await withUserTransaction(db, req.userId!, async (tx) =>
      (await tx.query<{ id: string }>('SELECT forge.create_tenant($1) AS id', [body.name])).rows[0]!.id);
    return reply.code(201).send({ id, name: body.name, role: 'owner' } satisfies TenantDto);
  });
}
