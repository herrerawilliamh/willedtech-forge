import type { FastifyReply, FastifyRequest } from 'fastify';
import { HttpError } from '../../errors.js';

/** Resuelve el usuario de la sesión (Better Auth en producción; stub en pruebas). */
export type SessionResolver = (req: FastifyRequest) => Promise<string | null>;
/** Handler de Better Auth (Request → Response web estándar). */
export type AuthHandler = (req: Request) => Promise<Response>;

declare module 'fastify' {
  interface FastifyRequest { userId?: string }
}

export function requireUser(resolve: SessionResolver) {
  return async (req: FastifyRequest, _reply: FastifyReply) => {
    const id = await resolve(req);
    if (!id) throw new HttpError(401, 'unauthenticated');
    req.userId = id;
  };
}

/** CSRF: toda mutación con cookie debe venir del origen de la app (Origin exacto). */
export function requireSameOrigin(appOrigin: string) {
  return async (req: FastifyRequest) => {
    if (req.method === 'GET' || req.method === 'HEAD') return;
    if (req.headers.origin !== appOrigin) throw new HttpError(403, 'bad_origin');
  };
}
