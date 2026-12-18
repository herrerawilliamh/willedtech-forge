import type { FastifyInstance } from 'fastify';
import { CrearProyectoBody, GuardarBody } from '../../shared/api.js';
import type { Library } from '../library/library.js';

export function libraryRoutes(api: FastifyInstance, library: Library) {
  api.get('/api/proyectos', async () => ({ proyectos: await library.list() }));

  api.post('/api/proyectos', async (req, reply) => {
    const b = CrearProyectoBody.parse(req.body);
    return reply.code(201).send(await library.create(b.id, b.titulo, b.fuente));
  });

  api.get<{ Params: { id: string } }>('/api/proyectos/:id', async (req) => library.get(req.params.id));

  api.put<{ Params: { id: string } }>('/api/proyectos/:id', async (req) => {
    const b = GuardarBody.parse(req.body);
    return library.save(req.params.id, b.fuente);
  });

  api.delete<{ Params: { id: string } }>('/api/proyectos/:id', async (req, reply) => {
    await library.remove(req.params.id);
    return reply.code(204).send();
  });
}
