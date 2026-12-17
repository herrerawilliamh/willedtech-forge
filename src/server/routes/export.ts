import type { FastifyInstance } from 'fastify';
import { ExportarBody } from '../../shared/api.js';
import { checkCourse, CodedError, type CourseStore, writePackage } from '../courses/courses.js';
import type { Library } from '../library/library.js';
import { PngError } from '../modules/png/validate.js';
import { buildDiagramPackage } from '../package/diagram.js';
import { authorLine } from '../package/manifest.js';

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
function decodePng(b64: string): Buffer {
  if (!BASE64.test(b64) || b64.length % 4 !== 0) throw new CodedError('png_invalido');
  return Buffer.from(b64, 'base64');
}

/** 2 PNG de ≤2 MB en base64 (≈2,8 MB cada uno) más el resto del cuerpo. */
export const EXPORT_BODY_LIMIT = 6 * 1024 * 1024;

export function exportRoutes(api: FastifyInstance, library: Library, cursos: CourseStore) {
  api.get('/api/cursos', async () => ({ recientes: await cursos.recientes(), encontrados: await cursos.buscar() }));

  api.post<{ Params: { id: string } }>('/api/proyectos/:id/exportar', { bodyLimit: EXPORT_BODY_LIMIT }, async (req) => {
    const b = ExportarBody.parse(req.body);
    // Primero el curso: si no es un curso de Author no se hace nada más.
    const curso = await checkCourse(b.curso);
    const { proyecto } = await library.get(req.params.id);
    if (b.version !== undefined && b.version !== proyecto.version) throw new CodedError('version_cambio');
    let files;
    try {
      files = await buildDiagramPackage({
        id: proyecto.id, titulo: proyecto.titulo, descripcion: b.descripcion, version: proyecto.version,
        claro: decodePng(b.claro), oscuro: decodePng(b.oscuro), exportado: new Date().toISOString(),
      });
    } catch (e) {
      if (e instanceof PngError) throw new CodedError('png_invalido');
      throw e;
    }
    const { carpeta, respaldo } = await writePackage(curso, proyecto.id, files);
    await cursos.recordar(curso);
    return { carpeta, ...(respaldo ? { respaldo } : {}), version: proyecto.version, linea: authorLine(proyecto.id) };
  });
}
