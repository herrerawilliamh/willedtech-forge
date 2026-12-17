import { z } from 'zod';
import { ProjectId } from '../library/library.js';

/** Contrato del paquete que Author inserta con `oc-l-web` (spec §6). */
export const CONTRATO = 'forge-paquete-v1';
/** CSP de todo index.html exportado (spec §6, regla 2). */
export const PACKAGE_CSP = "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'none'";
/** Mismo sandbox del iframe de Author (`template/src/plugins/web.mjs`). */
export const AUTHOR_SANDBOX = 'allow-scripts allow-forms';

/** Taxonomía de `products/forge/miniaturas/miniaturas.json`; en v1 se exportan diagrama, interactivo y simulacion. */
export const TIPOS = ['recurso', 'diagrama', 'arquitectura', 'simulacion', 'interactivo', 'animacion', 'video', 'imagen', 'codigo', 'paquete'] as const;

export const Manifest = z.object({
  contrato: z.literal(CONTRATO),
  id: ProjectId,
  titulo: z.string().trim().min(1).max(160),
  tipo: z.enum(TIPOS),
  version: z.number().int().min(1),
  entrada: z.string().min(1).max(200),
  descripcion: z.string().trim().min(1).max(1000),
  requisitos: z.object({ red: z.literal(false), almacenamiento: z.literal(false), sandbox: z.literal(AUTHOR_SANDBOX) }).strict(),
  origen: z.object({ aplicacion: z.literal('WillEdTech Forge'), proyecto: ProjectId, exportado: z.iso.datetime() }).strict(),
}).strict();
export type Manifest = z.infer<typeof Manifest>;

/** Ruta relativa con `/` → contenido. */
export type PackageFiles = Map<string, Buffer>;

/** Línea que se pega en la semana de Author (spec §2), con la ruta del paquete en el curso. */
export const authorLine = (id: string) =>
  `<!-- .slide: class="oc-demo oc-l-web" data-background-iframe="{{BASE_URL}}actividades/forge-${id}/index.html" data-background-interactive -->`;
