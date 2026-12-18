import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { MAX_HTML_BYTES, PACKAGE_CSP } from '../../shared/package.js';
import type { LocalConfig } from '../config.js';
import { CodedError } from '../courses/courses.js';
import { injectProbe } from '../vista/probe.js';
import type { VistaStore } from '../vista/store.js';
import { HTML_BODY_LIMIT } from './library.js';

const VistaBody = z.object({ html: z.string() }).strict();

/** Origen app: `PUT /api/vista` guarda el HTML y devuelve la URL de la vista en el origen run. */
export function vistaApiRoutes(api: FastifyInstance, vistas: VistaStore, config: LocalConfig) {
  api.put('/api/vista', { bodyLimit: HTML_BODY_LIMIT }, async (req) => {
    const { html } = VistaBody.parse(req.body);
    if (Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) throw new CodedError('fuente_grande');
    return { url: `${config.runOrigin}/vista/${vistas.put(html)}/` };
  });
}

/** Origen run: sirve la vista con la CSP del paquete (y solo enmarcable por la app) más la sonda. */
export function vistaRunRoutes(run: FastifyInstance, vistas: VistaStore, config: LocalConfig) {
  run.get<{ Params: { token: string } }>('/vista/:token/', async (req, reply) => {
    const html = vistas.get(req.params.token);
    if (html === undefined) return reply.callNotFound();
    return reply.headers({
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': `${PACKAGE_CSP}; frame-ancestors ${config.appOrigin}`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    }).send(injectProbe(html, config.appOrigin));
  });
}
