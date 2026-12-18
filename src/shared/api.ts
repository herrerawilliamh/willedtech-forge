import { z } from 'zod';

/** Contrato compartido web ↔ servidor local (api-contract-first). */
export const Fuente = z.string().max(50_000);
const Id = z.string().max(200);
const TituloIn = z.string().max(400);
const PlantillaIn = z.string().max(60);
/** Diagrama `{fuente}`, plantilla `{plantilla, valores}` o código `{tipo, codigo}` (el servidor genera y valida). */
export const CrearProyectoBody = z.union([
  z.object({ id: Id, titulo: TituloIn, fuente: z.string() }).strict(),
  z.object({ id: Id, titulo: TituloIn, plantilla: PlantillaIn, valores: z.unknown() }).strict(),
  z.object({ id: Id, titulo: TituloIn, tipo: z.enum(['interactivo', 'simulacion']), codigo: z.string() }).strict(),
]);
/** `{fuente}` (diagrama o código), `{plantilla, valores}` o `{codigo, pasarACodigo}` (plantilla → código, sin vuelta). */
export const GuardarBody = z.union([
  z.object({ fuente: z.string() }).strict(),
  z.object({ plantilla: PlantillaIn, valores: z.unknown() }).strict(),
  z.object({ codigo: z.string(), pasarACodigo: z.boolean().optional() }).strict(),
]);

/** PNG en base64 (≤2 MB decodificado; el servidor los revalida). `version`: la que se dibujó (409 si cambió). */
export const ExportarBody = z.object({
  curso: z.string().max(1000),
  descripcion: z.string().trim().min(1).max(1000),
  claro: z.string().max(2_800_000),
  oscuro: z.string().max(2_800_000),
  version: z.number().int().min(1).optional(),
}).strict();

export type TipoDto = 'diagrama' | 'interactivo' | 'simulacion';
export type OrigenDto =
  | { forma: 'mermaid' }
  | { forma: 'plantilla'; plantilla: string; plantillaVersion: number; valores: unknown }
  | { forma: 'codigo' };
export type ProyectoDto = { id: string; titulo: string; tipo: TipoDto; creado: string; version: number };
export type VersionDto = { n: number; creado: string; origen: OrigenDto; fuente: string };
export type ProyectoDetalleDto = { proyecto: ProyectoDto; ultima: VersionDto };
export type CursosDto = { recientes: string[]; encontrados: { ruta: string; nombre: string }[] };
export type ExportacionDto = { carpeta: string; respaldo?: string; version: number; linea: string };
