import type { FastifyInstance } from 'fastify';
import { ClaveBody } from '../../shared/api.js';
import { CodedError } from '../courses/courses.js';
import type { AlmacenClave } from '../ia/clave.js';
import { modeloIA } from '../ia/modelo.js';

export type IaDeps = { clave: AlmacenClave };

/** Rutas del modo IA. Ninguna respuesta lleva la clave: solo si está configurada. */
export function iaRoutes(api: FastifyInstance, d: IaDeps) {
  api.get('/api/ia/estado', async () => ({ configurada: (await d.clave.leer()) !== null, modelo: modeloIA() }));

  api.put('/api/ia/clave', { bodyLimit: 4096 }, async (req, reply) => {
    // safeParse: el error de zod no debe repetir el valor recibido.
    const b = ClaveBody.safeParse(req.body);
    if (!b.success) throw new CodedError('cuerpo_invalido');
    await d.clave.guardar(b.data.clave);
    return reply.code(204).send();
  });

  api.delete('/api/ia/clave', async (_req, reply) => {
    await d.clave.borrar();
    return reply.code(204).send();
  });
}
