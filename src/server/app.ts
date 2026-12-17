import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.js';
import type { Database } from './db/client.js';
import { registerErrorHandler } from './errors.js';
import { requireSameOrigin, requireUser, type AuthHandler, type SessionResolver } from './modules/auth/session.js';
import type { BlobStore } from './modules/blob/store.js';
import { publicRoutes, publishRoutes, RUN_ASSET_HEADERS } from './modules/publish/routes.js';
import { resourceRoutes } from './modules/resources/routes.js';
import { tenantRoutes } from './modules/tenants/routes.js';

/** H2: sin lista explícita no se confía en ningún proxy; nunca `true` (cualquier X-Forwarded-For). */
export const trustProxyOf = (c: Config): string[] | false => (c.trustProxy?.length ? c.trustProxy : false);

export type Deps = { db: Database; blobs: BlobStore; config: Config; resolveUser: SessionResolver; authHandler?: AuthHandler; logger?: boolean };

/** CSP del origen app: sin inline, el render de Mermaid vive en el iframe sandbox del origen run. */
export function appCsp(runOrigin: string) {
  return {
    defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], imgSrc: ["'self'", 'data:', runOrigin],
    connectSrc: ["'self'"], frameSrc: [runOrigin], frameAncestors: ["'none'"], formAction: ["'self'"],
    baseUri: ["'none'"], objectSrc: ["'none'"],
  };
}

export async function buildApp(d: Deps): Promise<FastifyInstance> {
  const app = Fastify({ logger: d.logger ?? false, bodyLimit: 64 * 1024, trustProxy: trustProxyOf(d.config) });
  registerErrorHandler(app);
  // Nonce por respuesta: CodeMirror inserta <style> y lo firma con EditorView.cspNonce (sin 'unsafe-inline').
  await app.register(helmet, { enableCSPNonces: true, contentSecurityPolicy: { directives: appCsp(d.config.runOrigin) }, crossOriginEmbedderPolicy: false });
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });

  app.get('/api/health', async () => ({ ok: true }));
  // Sin sesión: la SPA necesita saber dónde vive el runtime (origen RUN) en tiempo de ejecución.
  app.get('/api/meta', async (_req, reply) => reply.header('cache-control', 'no-store').send({ runOrigin: d.config.runOrigin }));

  if (d.authHandler) {
    const handler = d.authHandler;
    app.route({
      method: ['GET', 'POST'], url: '/api/auth/*', config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      async handler(req, reply) {
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
        const res = await handler(new Request(new URL(req.url, d.config.appOrigin), {
          method: req.method, headers, body: req.method === 'GET' ? undefined : JSON.stringify(req.body ?? {}),
        }));
        reply.code(res.status);
        res.headers.forEach((v, k) => { if (k !== 'set-cookie') reply.header(k, v); });
        const cookies = res.headers.getSetCookie();
        if (cookies.length) reply.header('set-cookie', cookies);
        return reply.send(Buffer.from(await res.arrayBuffer()));
      },
    });
  }

  await app.register(async (api) => {
    api.addHook('onRequest', requireSameOrigin(d.config.appOrigin));
    api.addHook('preHandler', requireUser(d.resolveUser));
    api.addHook('onSend', async (_req, reply) => { reply.header('cache-control', 'no-store'); });
    tenantRoutes(api, d.db);
    resourceRoutes(api, d.db, { maxResourcesPerTenant: d.config.maxResourcesPerTenant });
    publishRoutes(api, d.db, d.blobs, { runOrigin: d.config.runOrigin });
  });

  if (d.config.webDir && existsSync(d.config.webDir)) {
    const indexHtml = readFileSync(join(d.config.webDir, 'index.html'), 'utf8');
    await app.register(fastifyStatic, { root: d.config.webDir, wildcard: false, index: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.method !== 'GET') return reply.code(404).send({ error: 'not_found' });
      const nonce = reply.cspNonce.style;
      return reply.header('cache-control', 'no-cache').type('text/html; charset=utf-8')
        .send(indexHtml.replaceAll('__CSP_NONCE__', nonce));
    });
  }
  return app;
}

/** El token de /p/:token/ es la credencial de una publicación no listada: nunca va al registro. */
export const redactToken = (url: string) => url.replace(/^\/p\/[^/?#]+/, '/p/[token]');

/** Origen run: entrega pública y runtime de render. Nunca sirve la app ni cookies de sesión. */
export async function buildRunApp(
  d: Pick<Deps, 'db' | 'blobs' | 'config' | 'logger'> & { logStream?: { write: (s: string) => void } },
): Promise<FastifyInstance> {
  const logger = d.logger ? {
    ...(d.logStream ? { stream: d.logStream } : {}),
    serializers: {
      req: (req: { method: string; url: string; host?: string; ip?: string }) =>
        ({ method: req.method, url: redactToken(req.url), host: req.host, remoteAddress: req.ip }),
    },
  } : false;
  const app = Fastify({ logger, bodyLimit: 1024, trustProxy: trustProxyOf(d.config) });
  registerErrorHandler(app);
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute' });
  publicRoutes(app, d.db, d.blobs);
  if (d.config.runtimeDir && existsSync(d.config.runtimeDir)) {
    await app.register(fastifyStatic, {
      root: d.config.runtimeDir, prefix: '/runtime/',
      setHeaders(res) {
        res.header('x-content-type-options', 'nosniff');
        res.header('cross-origin-resource-policy', 'cross-origin');
        // El iframe sandbox tiene origen opaco: los módulos ES se piden en modo CORS (Origin: null).
        res.header('access-control-allow-origin', '*');
        res.header('referrer-policy', 'no-referrer');
        res.header('content-security-policy',
          `default-src 'none'; script-src ${d.config.runOrigin}; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; frame-ancestors ${d.config.appOrigin}`);
      },
    });
  }
  app.get('/health', async () => ({ ok: true }));
  // El 404 por defecto de Fastify registra la URL cruda (con el token); este no la registra ni la devuelve.
  app.setNotFoundHandler((_req, reply) => reply.code(404).headers(RUN_ASSET_HEADERS).header('cache-control', 'no-store').send({ error: 'not_found' }));
  return app;
}
