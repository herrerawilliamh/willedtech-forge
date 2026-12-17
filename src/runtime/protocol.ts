/**
 * Protocolo postMessage app ↔ runtime (iframe sandbox, origen opaco).
 * El SVG nunca sale del iframe: la vista previa se pinta dentro del runtime y
 * al padre solo llega el PNG (que el servidor revalida con S14).
 */
export type Theme = 'light' | 'dark';
export type RenderRequest = { type: 'render'; id: number; source: string; theme: Theme; png: boolean };
export type RenderResponse =
  | { type: 'rendered'; id: number; png?: ArrayBuffer }
  | { type: 'error'; id: number; message: string }
  | { type: 'ready' };

export const MAX_SOURCE = 50_000;
export const MAX_PNG_SIDE = 4096;
/** H3: el servidor acepta como máximo 16 MiB de datos de imagen (≈4.19 Mpx RGBA); margen para el redondeo. */
export const MAX_PNG_PIXELS = 4_000_000;

export function isRenderRequest(d: unknown): d is RenderRequest {
  if (typeof d !== 'object' || d === null) return false;
  const r = d as Record<string, unknown>;
  return r.type === 'render' && Number.isInteger(r.id) && typeof r.source === 'string'
    && r.source.length <= MAX_SOURCE && (r.theme === 'light' || r.theme === 'dark') && typeof r.png === 'boolean';
}

/** Escala para que el PNG no supere MAX_PNG_SIDE por lado ni MAX_PNG_PIXELS en total (S14/H3 lo rechazarían). */
export function pngScale(w: number, h: number, wanted = 2): number {
  if (!(w > 0) || !(h > 0)) return 1;
  return Math.max(0.01, Math.min(wanted, MAX_PNG_SIDE / w, MAX_PNG_SIDE / h, Math.sqrt(MAX_PNG_PIXELS / (w * h))));
}
