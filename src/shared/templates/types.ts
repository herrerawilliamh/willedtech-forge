import type { z } from 'zod';

/** Campo del formulario de una plantilla (la web lo pinta; el servidor valida con `esquema`). */
export type Campo = { nombre: string; etiqueta: string } & (
  | { tipo: 'texto'; max: number; obligatorio: boolean }
  | { tipo: 'numero'; min: number; max: number; paso: number }
  | { tipo: 'preguntas'; maxPreguntas: number }
);

/** Pregunta con retroalimentación: 2 a 6 opciones; `correcta` es el índice de la opción correcta. */
export type Pregunta = { enunciado: string; opciones: string[]; correcta: number; retro: string };

export type PlantillaId = 'pendulo' | 'preguntas';

export type Plantilla = {
  id: PlantillaId;
  nombre: string;
  tipo: 'simulacion' | 'interactivo';
  version: number;
  campos: Campo[];
  defecto: Record<string, unknown>;
  esquema: z.ZodType;
  /** Valida `valores` con `esquema` (lanza si no cumplen) y devuelve el index.html autocontenido. */
  generar(valores: unknown): string;
};
