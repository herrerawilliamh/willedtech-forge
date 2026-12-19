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

const ExportarComun = {
  curso: z.string().max(1000),
  descripcion: z.string().trim().min(1).max(1000),
  version: z.number().int().min(1).optional(),
};
/** Diagrama: PNG en base64 (≤2 MB decodificado; el servidor los revalida). `version`: la que se dibujó (409 si cambió). */
export const ExportarDiagramaBody = z.object({
  ...ExportarComun,
  claro: z.string().max(2_800_000),
  oscuro: z.string().max(2_800_000),
}).strict();
/** Recurso HTML (interactivo/simulación): sin imágenes; el HTML sale de la biblioteca. */
export const ExportarHtmlBody = z.object(ExportarComun).strict();
export const ExportarBody = z.union([ExportarDiagramaBody, ExportarHtmlBody]);
export type ExportarBody = z.infer<typeof ExportarBody>;

/** Clave de API de Anthropic: solo viaja del navegador al servidor local al configurarla (nunca de vuelta). */
export const CLAVE_RE = /^sk-ant-[A-Za-z0-9_-]{20,200}$/;
export const ClaveBody = z.object({ clave: z.string().regex(CLAVE_RE) }).strict();

/** Lo que el docente pide a la IA (1 a 4000 caracteres). Solo esto, y la fuente vigente si pide cambios, sale hacia Anthropic. */
export const MAX_DESCRIPCION_IA = 4000;
const DescripcionIA = z.string().trim().min(1).max(MAX_DESCRIPCION_IA);
export const IaCrearBody = z.object({ id: Id, titulo: TituloIn, tipo: z.enum(['interactivo', 'simulacion']), descripcion: DescripcionIA }).strict();
/** `pasarACodigo`: obligatorio (true) si el proyecto es de plantilla, igual que «Pasar a código». */
export const IaCambiosBody = z.object({ descripcion: DescripcionIA, pasarACodigo: z.boolean().optional() }).strict();
export type IaEstadoDto = { configurada: boolean; modelo: string };

export type TipoDto = 'diagrama' | 'interactivo' | 'simulacion';
export type OrigenDto =
  | { forma: 'mermaid' }
  | { forma: 'plantilla'; plantilla: string; plantillaVersion: number; valores: unknown }
  | { forma: 'codigo' }
  | { forma: 'ia'; descripcion: string; modelo: string };
export type ProyectoDto = { id: string; titulo: string; tipo: TipoDto; creado: string; version: number };
export type VersionDto = { n: number; creado: string; origen: OrigenDto; fuente: string };
export type ProyectoDetalleDto = { proyecto: ProyectoDto; ultima: VersionDto };
/** Respuestas del modo IA: lo mismo que crear/guardar más las notas del modelo para el docente. */
export type IaCrearDto = ProyectoDetalleDto & { notas: string };
export type IaCambiosDto = VersionDto & { notas: string };
export type CursosDto = { recientes: string[]; encontrados: { ruta: string; nombre: string }[] };
export type ExportacionDto = { carpeta: string; respaldo?: string; version: number; linea: string };
