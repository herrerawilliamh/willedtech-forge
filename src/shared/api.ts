import { z } from 'zod';

/** Contrato compartido web ↔ servidor (api-contract-first). */
export const Slug = z.string().min(1).max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
export const Source = z.string().max(50000);
export const Visibility = z.enum(['public', 'unlisted']);

export const CreateTenantBody = z.object({ name: z.string().trim().min(1).max(120) }).strict();
export const CreateResourceBody = z.object({ slug: Slug, title: z.string().trim().min(1).max(160), source: Source }).strict();
export const SaveDraftBody = z.object({ source: Source }).strict();
export const PublishBody = z.object({
  version: z.number().int().min(1),
  visibility: Visibility,
  // Fuente que se dibujó en los PNG: si el borrador cambió entretanto, el servidor responde 409.
  source: Source.optional(),
  // PNG en base64 (≤2 MB decodificado; el validador decide). dark es opcional.
  light: z.string().max(2_800_000).optional(),
  dark: z.string().max(2_800_000).optional(),
}).strict();

export type TenantDto = { id: string; name: string; role: 'owner' | 'editor' | 'viewer' };
export type ResourceDto = { id: string; slug: string; title: string; updatedAt: string };
export type VersionDto = { n: number; status: 'draft' | 'published'; source: string };
export type PublicationDto = { visibility: 'public' | 'unlisted'; url: string | null; createdAt: string } | null;
export type ResourceDetailDto = ResourceDto & { latest: VersionDto; publication: PublicationDto };
