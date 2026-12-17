import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CreateResourceBody, SaveDraftBody, type ResourceDetailDto, type ResourceDto } from '../../../shared/api.js';
import type { Database, Queryable } from '../../db/client.js';
import { NotFoundError, withTenantTransaction } from '../../db/tx.js';
import { HttpError } from '../../errors.js';

const Params = z.object({ t: z.string(), r: z.uuid().optional() });

export async function loadDetail(tx: Queryable, resourceId: string): Promise<ResourceDetailDto> {
  const r = (await tx.query<{ id: string; slug: string; title: string; updated_at: Date }>(
    'SELECT id, slug, title, updated_at FROM forge.resource WHERE id = $1', [resourceId])).rows[0];
  if (!r) throw new NotFoundError();
  const v = (await tx.query<{ n: number; status: 'draft' | 'published'; source: string }>(
    'SELECT n, status, source FROM forge.resource_version WHERE resource_id = $1 ORDER BY n DESC LIMIT 1', [resourceId])).rows[0]!;
  const p = (await tx.query<{ visibility: 'public' | 'unlisted'; created_at: Date }>(
    'SELECT visibility, created_at FROM forge.publication WHERE resource_id = $1 AND revoked_at IS NULL', [resourceId])).rows[0];
  return {
    id: r.id, slug: r.slug, title: r.title, updatedAt: new Date(r.updated_at).toISOString(),
    latest: { n: v.n, status: v.status, source: v.source },
    publication: p ? { visibility: p.visibility, url: null, createdAt: new Date(p.created_at).toISOString() } : null,
  };
}

export function resourceRoutes(app: FastifyInstance, db: Database, opts: { maxResourcesPerTenant: number }) {
  app.get('/api/tenants/:t/resources', async (req) => {
    const { t } = Params.parse(req.params);
    return withTenantTransaction(db, req.userId!, t, async ({ tx }) => ({
      resources: (await tx.query<{ id: string; slug: string; title: string; updated_at: Date }>(
        'SELECT id, slug, title, updated_at FROM forge.resource ORDER BY updated_at DESC LIMIT 500')).rows
        .map((r): ResourceDto => ({ id: r.id, slug: r.slug, title: r.title, updatedAt: new Date(r.updated_at).toISOString() })),
    }));
  });

  app.post('/api/tenants/:t/resources', async (req, reply) => {
    const { t } = Params.parse(req.params);
    const body = CreateResourceBody.parse(req.body);
    const out = await withTenantTransaction(db, req.userId!, t, async (ctx) => {
      ctx.requireRole('editor');
      // Cuota por tenant (serializada por el bloqueo del tenant para evitar carreras).
      // ::uuid::text canoniza mayúsculas: la misma organización siempre toma la misma clave de bloqueo.
      await ctx.tx.query('SELECT pg_advisory_xact_lock(hashtext($1::uuid::text))', [t]);
      const c = (await ctx.tx.query<{ c: number }>('SELECT count(*)::int AS c FROM forge.resource')).rows[0]!.c;
      if (c >= opts.maxResourcesPerTenant) throw new HttpError(429, 'quota_exceeded');
      const id = (await ctx.tx.query<{ id: string }>(
        'INSERT INTO forge.resource (tenant_id, slug, title, created_by) VALUES ($1,$2,$3,$4) RETURNING id',
        [t, body.slug, body.title, ctx.userId])).rows[0]!.id;
      await ctx.tx.query(
        'INSERT INTO forge.resource_version (tenant_id, resource_id, n, source, created_by) VALUES ($1,$2,1,$3,$4)',
        [t, id, body.source, ctx.userId]);
      return loadDetail(ctx.tx, id);
    });
    return reply.code(201).send(out);
  });

  app.get('/api/tenants/:t/resources/:r', async (req) => {
    const { t, r } = Params.parse(req.params);
    return withTenantTransaction(db, req.userId!, t, ({ tx }) => loadDetail(tx, r!));
  });

  /** Guarda el borrador: actualiza el último si es draft; si está publicado, crea n+1. */
  app.put('/api/tenants/:t/resources/:r/draft', async (req) => {
    const { t, r } = Params.parse(req.params);
    const body = SaveDraftBody.parse(req.body);
    return withTenantTransaction(db, req.userId!, t, async (ctx) => {
      ctx.requireRole('editor');
      const v = (await ctx.tx.query<{ n: number; status: string }>(
        'SELECT n, status FROM forge.resource_version WHERE resource_id = $1 ORDER BY n DESC LIMIT 1 FOR UPDATE', [r])).rows[0];
      if (!v) throw new NotFoundError();
      if (v.status === 'draft') {
        await ctx.tx.query('UPDATE forge.resource_version SET source = $1 WHERE resource_id = $2 AND n = $3', [body.source, r, v.n]);
      } else {
        await ctx.tx.query(
          'INSERT INTO forge.resource_version (tenant_id, resource_id, n, source, created_by) VALUES ($1,$2,$3,$4,$5)',
          [t, r, v.n + 1, body.source, ctx.userId]);
      }
      await ctx.tx.query('UPDATE forge.resource SET updated_at = now() WHERE id = $1', [r]);
      return loadDetail(ctx.tx, r!);
    });
  });

  /** Edición directa de una versión concreta: 409 si está publicada (inmutable). */
  app.put('/api/tenants/:t/resources/:r/versions/:n', async (req) => {
    const { t, r } = Params.parse(req.params);
    const n = z.coerce.number().int().min(1).parse((req.params as { n: string }).n);
    const body = SaveDraftBody.parse(req.body);
    return withTenantTransaction(db, req.userId!, t, async (ctx) => {
      ctx.requireRole('editor');
      const res = await ctx.tx.query<{ n: number }>(
        'UPDATE forge.resource_version SET source = $1 WHERE resource_id = $2 AND n = $3 RETURNING n', [body.source, r, n]);
      if (!res.rows[0]) throw new NotFoundError();
      return loadDetail(ctx.tx, r!);
    });
  });
}
