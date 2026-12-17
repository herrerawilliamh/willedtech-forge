import { z } from 'zod';

/** Contrato compartido web ↔ servidor local (api-contract-first). */
export const Fuente = z.string().max(50_000);
export const CrearProyectoBody = z.object({ id: z.string().max(200), titulo: z.string().max(400), fuente: z.string() }).strict();
export const GuardarBody = z.object({ fuente: z.string() }).strict();

/** PNG en base64 (≤2 MB decodificado; el servidor los revalida). `version`: la que se dibujó (409 si cambió). */
export const ExportarBody = z.object({
  curso: z.string().max(1000),
  descripcion: z.string().trim().min(1).max(1000),
  claro: z.string().max(2_800_000),
  oscuro: z.string().max(2_800_000),
  version: z.number().int().min(1).optional(),
}).strict();

export type ProyectoDto = { id: string; titulo: string; tipo: 'diagrama'; creado: string; version: number };
export type VersionDto = { n: number; creado: string; origen: { forma: 'mermaid' }; fuente: string };
export type ProyectoDetalleDto = { proyecto: ProyectoDto; ultima: VersionDto };
export type CursosDto = { recientes: string[]; encontrados: { ruta: string; nombre: string }[] };
export type ExportacionDto = { carpeta: string; respaldo?: string; version: number; linea: string };

// shortcut: tipos de la interfaz L1 que la Task 5 reemplaza por el cliente local; aquí solo para que compile.
export type TenantDto = { id: string; name: string; role: 'owner' | 'editor' | 'viewer' };
export type ResourceDto = { id: string; slug: string; title: string; updatedAt: string };
export type PublicationDto = { visibility: 'public' | 'unlisted'; url: string | null; createdAt: string } | null;
export type ResourceDetailDto = ResourceDto & { latest: { n: number; status: 'draft' | 'published'; source: string }; publication: PublicationDto };
