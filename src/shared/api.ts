import { z } from 'zod';

/** Contrato compartido web ↔ servidor local (api-contract-first). */
export const Fuente = z.string().max(50_000);
export const CrearProyectoBody = z.object({ id: z.string().max(200), titulo: z.string().max(400), fuente: z.string() }).strict();
export const GuardarBody = z.object({ fuente: z.string() }).strict();

export type ProyectoDto = { id: string; titulo: string; tipo: 'diagrama'; creado: string; version: number };
export type VersionDto = { n: number; creado: string; origen: { forma: 'mermaid' }; fuente: string };
export type ProyectoDetalleDto = { proyecto: ProyectoDto; ultima: VersionDto };

// shortcut: tipos de la interfaz L1 que la Task 5 reemplaza por el cliente local; aquí solo para que compile.
export type TenantDto = { id: string; name: string; role: 'owner' | 'editor' | 'viewer' };
export type ResourceDto = { id: string; slug: string; title: string; updatedAt: string };
export type PublicationDto = { visibility: 'public' | 'unlisted'; url: string | null; createdAt: string } | null;
export type ResourceDetailDto = ResourceDto & { latest: { n: number; status: 'draft' | 'published'; source: string }; publication: PublicationDto };
