import type { FastifyReply, FastifyRequest } from 'fastify';
import { HttpError } from './errors.js';

/**
 * DNS rebinding: una página ajena que resuelva su dominio a 127.0.0.1 llega con su propio Host.
 * Solo se atienden los Host exactos de Forge (sin comodines ni subdominios).
 */
export function requireLocalHost(allowed: string[]) {
  const ok = new Set(allowed.map((h) => h.toLowerCase()));
  return async (req: FastifyRequest) => {
    if (!ok.has((req.headers.host ?? '').toLowerCase())) throw new HttpError(403, 'bad_host');
  };
}

/** CSRF: toda petición que escribe debe venir del origen de la app (Origin exacto). */
export function requireSameOrigin(appOrigin: string) {
  return async (req: FastifyRequest, _reply?: FastifyReply) => {
    if (req.method === 'GET' || req.method === 'HEAD') return;
    if (req.headers.origin !== appOrigin) throw new HttpError(403, 'bad_origin');
  };
}
