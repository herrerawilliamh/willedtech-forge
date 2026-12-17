import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

/** Mapeo uniforme de errores. 404 no revela existencia (S9). */
export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err: Error & { status?: number; statusCode?: number; code?: string }, req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: 'bad_request', issues: err.issues.map((i) => ({ path: i.path, message: i.message })) });
    if (err.code === 'P0409') return reply.code(409).send({ error: 'version_immutable' });
    if (err.code === '23505') return reply.code(409).send({ error: 'conflict' });
    if (err.code === '42501') return reply.code(404).send({ error: 'not_found' });
    const status = err.status ?? err.statusCode ?? 500;
    if (status === 503) return reply.code(503).header('retry-after', '5').send({ error: err.message });
    if (status >= 500) { req.log.error(err); return reply.code(500).send({ error: 'internal' }); }
    return reply.code(status).send({ error: status === 404 ? 'not_found' : err.message });
  });
}
export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
