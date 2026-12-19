import { access } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { ClaveBody, IaCambiosBody, IaCrearBody } from '../../shared/api.js';
import { MAX_HTML_BYTES } from '../../shared/package.js';
import { CodedError } from '../courses/courses.js';
import type { AlmacenClave } from '../ia/clave.js';
import type { GeneradorIA, PedidoIA, ResultadoIA } from '../ia/generador.js';
import { modeloIA } from '../ia/modelo.js';
import { ProjectId, Titulo, type Library, type Tipo } from '../library/library.js';
import { buildHtmlPackage } from '../package/html.js';
import { validatePackage } from '../package/validate.js';

/** Una generación tarda de 1 a 3 min; a los 5 se corta y se responde `ia_no_disponible`. */
export const IA_TIMEOUT_MS = 5 * 60_000;

export type IaDeps = { clave: AlmacenClave; generador: GeneradorIA; library: Library; timeoutMs?: number };
type TipoHtml = Exclude<Tipo, 'diagrama'>;

/** Errores estáticos del HTML generado, con las mismas reglas que la exportación (CSP del paquete incluida). */
function erroresDe(r: ResultadoIA, id: string, titulo: string, tipo: TipoHtml): string[] {
  if (Buffer.byteLength(r.html, 'utf8') > MAX_HTML_BYTES) return ['index.html: el HTML supera 1 MB; hazlo más sencillo.'];
  const v = validatePackage(buildHtmlPackage({
    id, titulo, descripcion: titulo, version: 1, tipo, html: r.html, exportado: new Date().toISOString(),
  }));
  return v.ok ? [] : v.errores;
}

/**
 * Señal que se aborta si el docente cierra la conexión antes de la respuesta, o al pasar el tiempo límite.
 * Se escucha la respuesta (no la petición): en Node, `close` de la petición también salta al terminar de leer el cuerpo.
 */
function señalDe(reply: FastifyReply, ms: number) {
  const ctl = new AbortController();
  let vencio = false;
  const t = setTimeout(() => { vencio = true; ctl.abort(); }, ms);
  const cerrar = () => { if (!reply.raw.writableFinished) ctl.abort(); };
  reply.raw.on('close', cerrar);
  return {
    signal: ctl.signal,
    vencio: () => vencio,
    fin: () => { clearTimeout(t); reply.raw.off('close', cerrar); },
  };
}

/** Rutas del modo IA. Ninguna respuesta ni registro lleva la clave: solo si está configurada. */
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

  /**
   * Flujo común: clave → generar → validar → (un reintento con los errores) → resultado válido.
   * No guarda nada: quien llama guarda solo si esto vuelve sin error.
   */
  async function generarValido(reply: FastifyReply, pedido: PedidoIA, id: string, titulo: string): Promise<ResultadoIA> {
    const clave = await d.clave.leer();
    if (!clave) throw new CodedError('ia_sin_clave');
    const s = señalDe(reply, d.timeoutMs ?? IA_TIMEOUT_MS);
    try {
      let p = pedido;
      for (let intento = 1; ; intento++) {
        const r = await d.generador(p, clave, s.signal);
        if (s.signal.aborted) throw new CodedError('ia_cancelada');
        const errores = erroresDe(r, id, titulo, pedido.tipo);
        if (!errores.length) return r;
        if (intento === 2) throw new CodedError('ia_invalido', errores);
        p = { ...pedido, actual: r.html, erroresPrevios: errores };
      }
    } catch (e) {
      if (s.vencio()) throw new CodedError('ia_no_disponible');
      throw e;
    } finally {
      s.fin();
    }
  }

  /**
   * Una generación activa por id en este proceso: un doble envío no gasta otra llamada ni
   * deja versiones en orden de llegada. El segundo recibe `ia_ocupada` (no se encola).
   */
  const activas = new Set<string>();
  async function enExclusiva<T>(id: string, fn: () => Promise<T>): Promise<T> {
    if (activas.has(id)) throw new CodedError('ia_ocupada');
    activas.add(id);
    try { return await fn(); } finally { activas.delete(id); }
  }

  api.post('/api/ia/crear', async (req, reply) => {
    const b = IaCrearBody.parse(req.body);
    // Lo que se puede comprobar antes de gastar una llamada al modelo.
    if (!ProjectId.safeParse(b.id).success) throw new CodedError('id_invalido');
    const titulo = Titulo.safeParse(b.titulo);
    if (!titulo.success) throw new CodedError('titulo_invalido');
    return enExclusiva(b.id, async () => {
      if (await access(join(d.library.root, b.id)).then(() => true, () => false)) throw new CodedError('ya_existe');
      const r = await generarValido(reply, { descripcion: b.descripcion, tipo: b.tipo }, b.id, titulo.data);
      await d.library.create(b.id, titulo.data, r.html, { tipo: b.tipo, origen: { forma: 'ia', descripcion: b.descripcion, modelo: r.modelo } });
      return reply.code(201).send({ ...(await d.library.get(b.id)), notas: r.notas });
    });
  });

  api.post<{ Params: { id: string } }>('/api/proyectos/:id/ia', async (req, reply) => {
    const b = IaCambiosBody.parse(req.body);
    const { proyecto, ultima } = await d.library.get(req.params.id);
    const tipo = proyecto.tipo;
    if (tipo === 'diagrama') throw new CodedError('forma_invalida');
    // Igual que «Pasar a código»: la plantilla deja de regenerarse desde el formulario, y el docente lo confirma.
    if (ultima.origen.forma === 'plantilla' && b.pasarACodigo !== true) throw new CodedError('forma_invalida');

    return enExclusiva(proyecto.id, async () => {
      const r = await generarValido(reply, { descripcion: b.descripcion, tipo, actual: ultima.fuente }, proyecto.id, proyecto.titulo);
      // La IA trabajó sobre `ultima`: si el docente guardó otra versión mientras tanto, no se pisa su cambio.
      const v = await d.library.save(proyecto.id, r.html, { forma: 'ia', descripcion: b.descripcion, modelo: r.modelo }, { esperada: ultima.n });
      return { ...v, notas: r.notas };
    });
  });
}
