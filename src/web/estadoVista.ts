/** Mensajes que manda la sonda de la vista previa (`src/server/vista/probe.ts`). */
export type MensajeSonda =
  | { tipo: 'error'; mensaje: string }
  | { tipo: 'csp'; bloqueado: string; directiva: string }
  | { tipo: 'listo'; zonaOcupada: string[] };

export type EstadoVista = {
  estado: 'cargando' | 'listo' | 'con_errores' | 'sin_respuesta';
  errores: string[];
  zonaOcupada: string[];
};

/** Sin informe `listo` en este tiempo, la vista se da por colgada (bucle infinito, error grave). */
export const ESPERA_SONDA_MS = 5000;

/** Valida lo que llega por postMessage: solo se aceptan las formas conocidas, con textos cortos. */
export function comoMensajeSonda(data: unknown): MensajeSonda | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (d.fuente !== 'forge-sonda') return null;
  const txt = (v: unknown) => String(v ?? '').slice(0, 300);
  if (d.tipo === 'error') return { tipo: 'error', mensaje: txt(d.mensaje) };
  if (d.tipo === 'csp') return { tipo: 'csp', bloqueado: txt(d.bloqueado), directiva: txt(d.directiva) };
  if (d.tipo === 'listo') {
    const z = Array.isArray(d.zonaOcupada) ? d.zonaOcupada.slice(0, 20).map(txt) : [];
    return { tipo: 'listo', zonaOcupada: z };
  }
  return null;
}

/** Estado de la vista previa a partir de lo que informó la sonda. «Enviar a un curso» solo se activa con `listo`. */
export function estadoVista(eventos: MensajeSonda[], msDesdeCarga: number): EstadoVista {
  const errores: string[] = [];
  let listo: Extract<MensajeSonda, { tipo: 'listo' }> | undefined;
  for (const e of eventos) {
    if (e.tipo === 'error') errores.push(e.mensaje || 'Error de JavaScript.');
    else if (e.tipo === 'csp') {
      errores.push(`Se bloqueó ${e.bloqueado || 'un recurso'} (${e.directiva}). En Author no hay red: el recurso debe ir dentro del HTML.`);
    } else listo ??= e;
  }
  const zonaOcupada = listo?.zonaOcupada ?? [];
  if (errores.length || zonaOcupada.length) return { estado: 'con_errores', errores, zonaOcupada };
  if (listo) return { estado: 'listo', errores, zonaOcupada };
  if (msDesdeCarga > ESPERA_SONDA_MS) return { estado: 'sin_respuesta', errores: ['La vista previa no respondió.'], zonaOcupada };
  return { estado: 'cargando', errores, zonaOcupada };
}
