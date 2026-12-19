import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { CodedError } from '../courses/courses.js';
import { mapearErrorIA } from './errores.js';
import { INSTRUCCIONES } from './instrucciones.js';
import { modeloIA } from './modelo.js';

export type PedidoIA = { descripcion: string; tipo: 'interactivo' | 'simulacion'; actual?: string; erroresPrevios?: string[] };
export type ResultadoIA = { titulo: string; html: string; notas: string; modelo: string };
/** Proveedor de IA intercambiable. Lanza `CodedError` con un código `ia_*` si algo falla. */
export type GeneradorIA = (p: PedidoIA, clave: string, signal: AbortSignal) => Promise<ResultadoIA>;

export const MAX_DESCRIPCION = 4000;
const BETA_FALLBACK = 'server-side-fallback-2026-07-01';

const Salida = z.object({ titulo: z.string().max(500), html: z.string().min(1), notas: z.string().max(4000) });
const ESQUEMA = {
  type: 'object',
  properties: { titulo: { type: 'string' }, html: { type: 'string' }, notas: { type: 'string' } },
  required: ['titulo', 'html', 'notas'],
  additionalProperties: false,
};

/** Mensaje del docente: solo su descripción, el HTML vigente (si pide cambios) y los errores del intento anterior. */
export function mensajeUsuario(p: PedidoIA): string {
  const partes = [`Tipo de recurso: ${p.tipo === 'simulacion' ? 'simulación' : 'interactivo'}.`, `Descripción del docente:\n<descripcion>\n${p.descripcion}\n</descripcion>`];
  if (p.actual) partes.push(`HTML vigente del recurso (modifícalo según la descripción):\n<html_actual>\n${p.actual}\n</html_actual>`);
  if (p.erroresPrevios?.length) {
    partes.push(`Tu respuesta anterior no pasó la validación del paquete. Corrige estos errores:\n${p.erroresPrevios.map((e) => `- ${e}`).join('\n')}`);
  }
  return partes.join('\n\n');
}

type Opciones = Pick<NonNullable<ConstructorParameters<typeof Anthropic>[0]>, 'fetch' | 'maxRetries' | 'baseURL'>;

/** Generador con Claude: streaming, pensamiento adaptativo, esfuerzo alto y salida JSON con esquema. */
export function generadorClaude(modelo = modeloIA(), opts: Opciones = {}): GeneradorIA {
  return async (p, clave, signal) => {
    // Un cliente por llamada: la clave del docente nunca queda guardada en el módulo.
    const client = new Anthropic({ ...opts, apiKey: clave });
    let msg: Anthropic.Beta.BetaMessage;
    try {
      msg = await client.beta.messages.stream({
        model: modelo,
        max_tokens: 64000,
        thinking: { type: 'adaptive' },
        output_config: { effort: 'high', format: { type: 'json_schema', schema: ESQUEMA } },
        betas: [BETA_FALLBACK],
        fallbacks: 'default',
        system: INSTRUCCIONES,
        messages: [{ role: 'user', content: mensajeUsuario(p) }],
      }, { signal }).finalMessage();
    } catch (e) {
      throw mapearErrorIA(signal.aborted ? new Anthropic.APIUserAbortError() : e);
    }
    if (msg.stop_reason === 'refusal' || msg.stop_reason === 'max_tokens') throw mapearErrorIA(null, msg.stop_reason);
    const texto = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    let datos: unknown;
    try { datos = JSON.parse(texto); } catch { datos = undefined; }
    const r = Salida.safeParse(datos);
    if (!r.success) throw new CodedError('ia_invalido', ['La respuesta de la IA no tiene el formato esperado.']);
    return { ...r.data, modelo: msg.model };
  };
}
