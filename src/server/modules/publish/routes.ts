import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { PublishBody } from '../../../shared/api.js';
import type { Database } from '../../db/client.js';
import { NotFoundError, withPublicTransaction, withTenantTransaction } from '../../db/tx.js';
import { HttpError } from '../../errors.js';
import { BLOB_GC_LOCK, sha256Hex, type BlobStore } from '../blob/store.js';
import { validatePng } from '../png/validate.js';

const Params = z.object({ t: z.string(), r: z.uuid() });
export const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
export const newToken = () => randomBytes(32).toString('base64url');
export const PUBLISH_BODY_LIMIT = 6 * 1024 * 1024;

async function decode(b64: string | undefined) {
  if (b64 === undefined) return undefined;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) throw new HttpError(422, 'invalid_png:base64');
  const buf = Buffer.from(b64, 'base64');
  return { buf, info: await validatePng(buf) };
}

/** S13: publicar crea un token propio (256 bits, se guarda su SHA-256); revocar invalida la siguiente solicitud. */
export function publishRoutes(app: FastifyInstance, db: Database, blobs: BlobStore, opts: { runOrigin: string }) {
  app.post('/api/tenants/:t/resources/:r/publish', { bodyLimit: PUBLISH_BODY_LIMIT }, async (req, reply) => {
    const { t, r } = Params.parse(req.params);
    const body = PublishBody.parse(req.body);
    // H3: secuencial para no ocupar dos cupos del limitador con una sola solicitud.
    const light = await decode(body.light);
    const dark = await decode(body.dark);
    const token = newToken();
    const out = await withTenantTransaction(db, req.userId!, t, async (ctx) => {
      ctx.requireRole('editor');
      const v = (await ctx.tx.query<{ id: string; status: string; source: string }>(
        'SELECT id, status, source FROM forge.resource_version WHERE resource_id = $1 AND n = $2 FOR UPDATE', [r, body.version])).rows[0];
      if (!v) throw new NotFoundError();
      if (body.source !== undefined && body.source !== v.source) throw new HttpError(409, 'source_changed');
      if (v.status === 'draft') {
        if (!light) throw new HttpError(422, 'light_png_required');
        // H4: bloqueo compartido hasta COMMIT; el recolector de huérfanos (exclusivo) no puede
        // borrar un blob escrito aquí mientras esta transacción siga abierta.
        await ctx.tx.query('SELECT pg_advisory_xact_lock_shared($1)', [BLOB_GC_LOCK]);
        await ctx.tx.query("UPDATE forge.resource_version SET status = 'published', published_at = now() WHERE id = $1", [v.id]);
        for (const [variant, a] of [['light', light], ['dark', dark]] as const) {
          if (!a) continue;
          const sha = await blobs.put(a.buf);
          await ctx.tx.query(
            'INSERT INTO forge.artifact (tenant_id, version_id, variant, mime, sha256, size_bytes, width, height) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
            [t, v.id, variant, 'image/png', sha, a.info.size, a.info.width, a.info.height]);
        }
      } else if (light || dark) {
        throw new HttpError(409, 'version_immutable');
      }
      await ctx.tx.query('UPDATE forge.publication SET revoked_at = now() WHERE resource_id = $1 AND revoked_at IS NULL', [r]);
      await ctx.tx.query(
        'INSERT INTO forge.publication (tenant_id, resource_id, version_id, visibility, token_hash, created_by) VALUES ($1,$2,$3,$4,$5,$6)',
        [t, r, v.id, body.visibility, sha256Hex(token), ctx.userId]);
      return { visibility: body.visibility, url: `${opts.runOrigin}/p/${token}/`, createdAt: new Date().toISOString() };
    });
    return reply.code(201).send(out);
  });

  app.post('/api/tenants/:t/resources/:r/revoke', async (req, reply) => {
    const { t, r } = Params.parse(req.params);
    await withTenantTransaction(db, req.userId!, t, async (ctx) => {
      ctx.requireRole('editor');
      const res = await ctx.tx.query('UPDATE forge.publication SET revoked_at = now() WHERE resource_id = $1 AND revoked_at IS NULL RETURNING id', [r]);
      if (!res.rows[0]) throw new NotFoundError();
    });
    return reply.code(204).send();
  });
}

/** Cabeceras del origen run para la entrega pública. Nunca `immutable` (S13). */
export const RUN_ASSET_HEADERS = {
  'content-security-policy': "default-src 'none'; sandbox",
  'x-content-type-options': 'nosniff',
  'cross-origin-resource-policy': 'same-origin',
  'referrer-policy': 'no-referrer',
} as const;

type PubRow = { visibility: 'public' | 'unlisted'; title: string; variant: string; sha256: string; width: number; height: number };
async function lookup(db: Database, token: string): Promise<PubRow[]> {
  if (!TOKEN_RE.test(token)) return [];
  return withPublicTransaction(db, sha256Hex(token), async (tx) => (await tx.query<PubRow>(
    `SELECT p.visibility, r.title, a.variant, a.sha256, a.width, a.height
       FROM forge.publication p
       JOIN forge.resource r ON r.id = p.resource_id
       JOIN forge.artifact a ON a.version_id = p.version_id
      WHERE p.token_hash = current_setting('app.pub_token_hash', true) AND p.revoked_at IS NULL`)).rows);
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Rutas públicas: solo se registran en el origen run. Cada solicitud consulta la BD. */
export function publicRoutes(app: FastifyInstance, db: Database, blobs: BlobStore) {
  app.get('/p/:token/:variant.png', async (req, reply) => {
    const { token, variant } = req.params as { token: string; variant: string };
    const row = (await lookup(db, token)).find((x) => x.variant === variant);
    const bytes = row && (await blobs.get(row.sha256));
    if (!row || !bytes) return reply.code(404).headers(RUN_ASSET_HEADERS).header('cache-control', 'no-store').send();
    const etag = `"${row.sha256}"`;
    reply.headers(RUN_ASSET_HEADERS).header('content-type', 'image/png');
    if (row.visibility === 'unlisted') reply.header('cache-control', 'no-store');
    else {
      reply.header('cache-control', 'no-cache').header('etag', etag);
      if (req.headers['if-none-match'] === etag) return reply.code(304).send();
    }
    return reply.send(bytes);
  });

  app.get('/p/:token/', async (req, reply) => {
    const { token } = req.params as { token: string };
    const rows = await lookup(db, token);
    reply.header('x-content-type-options', 'nosniff').header('referrer-policy', 'no-referrer')
      .header('cache-control', 'no-store').header('cross-origin-resource-policy', 'same-origin')
      .header('content-security-policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors *");
    const light = rows.find((r) => r.variant === 'light');
    if (!light) return reply.code(404).type('text/plain').send('Not found');
    if (light.visibility === 'unlisted') reply.header('x-robots-tag', 'noindex');
    const dark = rows.some((r) => r.variant === 'dark');
    const title = esc(light.title);
    return reply.type('text/html; charset=utf-8').send(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>html,body{margin:0;background:Canvas;color:CanvasText;color-scheme:light dark}img{display:block;max-width:100%;height:auto;margin:auto}</style></head>
<body><picture>${dark ? '<source srcset="dark.png" media="(prefers-color-scheme: dark)">' : ''}<img src="light.png" alt="${title}" width="${light.width}" height="${light.height}"></picture></body></html>`);
  });
}
