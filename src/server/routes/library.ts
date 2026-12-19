import type { FastifyInstance } from 'fastify';
import { CrearProyectoBody, GuardarBody } from '../../shared/api.js';
import { MAX_HTML_BYTES } from '../../shared/package.js';
import { getPlantilla, PLANTILLAS } from '../../shared/templates/index.js';
import { CodedError } from '../courses/courses.js';
import type { Library, Origen } from '../library/library.js';

/** El HTML de un recurso (≤1 MB) más el resto del JSON. */
export const HTML_BODY_LIMIT = MAX_HTML_BYTES + 64 * 1024;

class ValoresInvalidos extends CodedError {
  constructor(readonly campo: string) { super('valores_invalidos'); }
}

/** Valida `valores` con la plantilla y genera su HTML en el servidor (el cliente nunca manda el HTML de una plantilla). */
function desdePlantilla(id: string, valores: unknown) {
  const p = getPlantilla(id);
  if (!p) throw new ValoresInvalidos('plantilla');
  const r = p.esquema.safeParse(valores);
  if (!r.success) throw new ValoresInvalidos(String(r.error.issues[0]?.path[0] ?? 'valores'));
  const origen: Origen = { forma: 'plantilla', plantilla: p.id, plantillaVersion: p.version, valores: r.data };
  return { tipo: p.tipo, fuente: p.generar(r.data), origen };
}

export function libraryRoutes(api: FastifyInstance, library: Library) {
  api.get('/api/proyectos', async () => ({ proyectos: await library.list() }));

  /** Plantillas disponibles con su formulario y valores por defecto (sin el generador). */
  api.get('/api/plantillas', async () => ({
    plantillas: Object.values(PLANTILLAS).map(({ id, nombre, tipo, version, campos, defecto }) => ({ id, nombre, tipo, version, campos, defecto })),
  }));

  api.post('/api/proyectos', { bodyLimit: HTML_BODY_LIMIT }, async (req, reply) => {
    const b = CrearProyectoBody.parse(req.body);
    let creado;
    if ('fuente' in b) creado = await library.create(b.id, b.titulo, b.fuente);
    else if ('plantilla' in b) {
      const g = desdePlantilla(b.plantilla, b.valores);
      creado = await library.create(b.id, b.titulo, g.fuente, { tipo: g.tipo, origen: g.origen });
    } else creado = await library.create(b.id, b.titulo, b.codigo, { tipo: b.tipo, origen: { forma: 'codigo' } });
    return reply.code(201).send(creado);
  });

  api.get<{ Params: { id: string } }>('/api/proyectos/:id', async (req) => library.get(req.params.id));

  api.put<{ Params: { id: string } }>('/api/proyectos/:id', { bodyLimit: HTML_BODY_LIMIT }, async (req) => {
    const b = GuardarBody.parse(req.body);
    if ('fuente' in b) return library.save(req.params.id, b.fuente);
    if ('plantilla' in b) {
      // Primero la forma: si ya es código, 409 aunque los valores también estén mal.
      const { ultima } = await library.get(req.params.id);
      if (ultima.origen.forma === 'codigo' || ultima.origen.forma === 'ia') throw new CodedError('ya_es_codigo');
      const g = desdePlantilla(b.plantilla, b.valores);
      return library.save(req.params.id, g.fuente, g.origen);
    }
    const { ultima } = await library.get(req.params.id);
    if (ultima.origen.forma === 'plantilla' && b.pasarACodigo !== true) throw new CodedError('forma_invalida');
    return library.save(req.params.id, b.codigo, { forma: 'codigo' });
  });

  api.delete<{ Params: { id: string } }>('/api/proyectos/:id', async (req, reply) => {
    await library.remove(req.params.id);
    return reply.code(204).send();
  });
}
