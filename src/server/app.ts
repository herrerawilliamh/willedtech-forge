import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { LocalConfig } from './config.js';
import { registerErrorHandler } from './errors.js';
import { requireLocalHost, requireSameOrigin } from './guards.js';
import type { Library } from './library/library.js';
import { createCourseStore, type CourseStore } from './courses/courses.js';
import { almacenMemoria, type AlmacenClave } from './ia/clave.js';
import { generadorClaude, type GeneradorIA } from './ia/generador.js';
import { exportRoutes } from './routes/export.js';
import { iaRoutes } from './routes/ia.js';
import { libraryRoutes } from './routes/library.js';
import { vistaApiRoutes, vistaRunRoutes } from './routes/vista.js';
import { createVistaStore, type VistaStore } from './vista/store.js';

/** `vistas`: el mismo almacén para la app (PUT /api/vista) y el motor (GET /vista/<token>/). */
/** `logger`: true (consola) o un destino propio (pruebas). `clave`: sin ella, la clave solo vive en memoria. */
/** `generador`: Claude por defecto; las pruebas inyectan un doble (ninguna llama a la API real). */
export type Deps = {
  library: Library; config: LocalConfig; cursos?: CourseStore; vistas?: VistaStore; clave?: AlmacenClave;
  generador?: GeneradorIA; iaTimeoutMs?: number;
  logger?: boolean | { level?: string; stream: { write(s: string): void } };
};

/** La clave de IA nunca debe llegar a un registro, aunque alguien active el registro de cuerpos o cabeceras. */
export const LOG_REDACT = ['req.body.clave', 'body.clave', 'clave', 'req.headers.authorization', 'req.headers["x-api-key"]'];
const loggerOpts = (l: Deps['logger']) => (l ? { ...(l === true ? {} : l), redact: LOG_REDACT } : false);

/** CSP del origen app: sin inline, el render de Mermaid vive en el iframe sandbox del origen run. */
export function appCsp(runOrigin: string) {
  return {
    defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], imgSrc: ["'self'", 'data:', runOrigin],
    connectSrc: ["'self'"], frameSrc: [runOrigin], frameAncestors: ["'none'"], formAction: ["'self'"],
    baseUri: ["'none'"], objectSrc: ["'none'"],
  };
}

const RUN_HEADERS = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };

/** Origen app (http://localhost:<app>): interfaz y API local que lee y escribe archivos del docente. */
export async function buildApp(d: Deps): Promise<FastifyInstance> {
  const { config } = d;
  const app = Fastify({ logger: loggerOpts(d.logger), bodyLimit: 512 * 1024 });
  registerErrorHandler(app);
  const loopbackHost = `127.0.0.1:${config.appPort}`;
  app.addHook('onRequest', requireLocalHost([`localhost:${config.appPort}`, loopbackHost]));
  // Las escrituras solo se aceptan desde APP_ORIGIN: la interfaz abierta por 127.0.0.1 se lleva a localhost.
  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'GET' && !req.url.startsWith('/api/') && req.headers.host?.toLowerCase() === loopbackHost) {
      return reply.redirect(`${config.appOrigin}${req.url}`, 302);
    }
  });
  app.addHook('onSend', async (req, reply) => { if (req.url.startsWith('/api/')) reply.header('cache-control', 'no-store'); });
  // Nonce por respuesta: CodeMirror inserta <style> y lo firma con EditorView.cspNonce (sin 'unsafe-inline').
  await app.register(helmet, { enableCSPNonces: true, contentSecurityPolicy: { directives: appCsp(config.runOrigin) }, crossOriginEmbedderPolicy: false });

  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/meta', async () => ({ runOrigin: config.runOrigin }));

  await app.register(async (api) => {
    api.addHook('onRequest', requireSameOrigin(config.appOrigin));
    libraryRoutes(api, d.library);
    exportRoutes(api, d.library, d.cursos ?? createCourseStore(config.libraryRoot));
    vistaApiRoutes(api, d.vistas ?? createVistaStore(), config);
    iaRoutes(api, { clave: d.clave ?? almacenMemoria(), generador: d.generador ?? generadorClaude(), library: d.library, timeoutMs: d.iaTimeoutMs });
  });

  const indexHtml = config.webDir && existsSync(join(config.webDir, 'index.html'))
    ? readFileSync(join(config.webDir, 'index.html'), 'utf8') : null;
  if (config.webDir && indexHtml) await app.register(fastifyStatic, { root: config.webDir, wildcard: false, index: false });
  app.setNotFoundHandler((req, reply) => {
    if (!indexHtml || req.url.startsWith('/api/') || req.method !== 'GET') return reply.code(404).send({ error: 'not_found' });
    return reply.header('cache-control', 'no-cache').type('text/html; charset=utf-8')
      .send(indexHtml.replaceAll('__CSP_NONCE__', reply.cspNonce.style));
  });
  return app;
}

/** Origen run (http://127.0.0.1:<run>): solo el motor de render aislado. Nunca sirve la app ni la API. */
export async function buildRunApp(d: { config: LocalConfig; vistas?: VistaStore; logger?: boolean }): Promise<FastifyInstance> {
  const { config } = d;
  const app = Fastify({ logger: d.logger ?? false, bodyLimit: 1024 });
  registerErrorHandler(app);
  app.addHook('onRequest', requireLocalHost([`127.0.0.1:${config.runPort}`, `localhost:${config.runPort}`]));
  if (config.runtimeDir && existsSync(config.runtimeDir)) {
    await app.register(fastifyStatic, {
      root: config.runtimeDir, prefix: '/runtime/',
      setHeaders(res) {
        res.header('x-content-type-options', 'nosniff');
        res.header('cross-origin-resource-policy', 'cross-origin');
        // El iframe sandbox tiene origen opaco: los módulos ES se piden en modo CORS (Origin: null).
        res.header('access-control-allow-origin', '*');
        res.header('referrer-policy', 'no-referrer');
        res.header('content-security-policy',
          `default-src 'none'; script-src ${config.runOrigin}; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; frame-ancestors ${config.appOrigin}`);
      },
    });
  }
  vistaRunRoutes(app, d.vistas ?? createVistaStore(), config);
  app.setNotFoundHandler((_req, reply) => reply.code(404).headers(RUN_HEADERS).header('cache-control', 'no-store').send({ error: 'not_found' }));
  return app;
}
