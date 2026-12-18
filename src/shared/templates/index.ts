import { pendulo } from './pendulo.js';
import { preguntas } from './preguntas.js';
import type { Plantilla } from './types.js';

export type { Campo, Plantilla, PlantillaId, Pregunta } from './types.js';

export const PLANTILLAS: Record<string, Plantilla> = { pendulo, preguntas };

export function getPlantilla(id: string): Plantilla | undefined {
  return Object.hasOwn(PLANTILLAS, id) ? PLANTILLAS[id] : undefined;
}
