import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

/** Errores con código propio (biblioteca, cursos, paquete) → estado HTTP y `{ error: code }`. */
const CODE_STATUS: Record<string, number> = {
  id_invalido: 400, titulo_invalido: 400, fuente_grande: 400, curso_invalido: 400, paquete_invalido: 400, png_invalido: 400,
  valores_invalidos: 400, forma_invalida: 400, cuerpo_invalido: 400,
  ya_existe: 409, version_cambio: 409, ya_es_codigo: 409, no_existe: 404, restauracion_fallida: 500,
};

export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err: Error & { status?: number; statusCode?: number; code?: string; detalles?: string[]; campo?: string }, req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: 'bad_request', issues: err.issues.map((i) => ({ path: i.path, message: i.message })) });
    if (err.code && Object.hasOwn(CODE_STATUS, err.code)) {
      const body: Record<string, unknown> = { error: err.code };
      if (err.detalles) {
        body.detalles = err.detalles;
        // `errores`: nombre del contrato del hito 2 para los mensajes del validador (se mantiene `detalles` por compatibilidad).
        if (err.code === 'paquete_invalido') body.errores = err.detalles;
      }
      if (err.campo !== undefined) body.campo = err.campo;
      return reply.code(CODE_STATUS[err.code]!).send(body);
    }
    const status = err.status ?? err.statusCode ?? 500;
    if (status === 503) return reply.code(503).header('retry-after', '5').send({ error: err.message });
    if (status >= 500) { req.log.error(err); return reply.code(500).send({ error: 'internal' }); }
    return reply.code(status).send({ error: status === 404 ? 'not_found' : err.message });
  });
}
