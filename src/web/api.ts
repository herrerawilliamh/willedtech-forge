import type { CursosDto, ExportacionDto, IaCambiosDto, IaCrearDto, IaEstadoDto, ProyectoDetalleDto, ProyectoDto, VersionDto } from '../shared/api';

export type TipoHtml = 'interactivo' | 'simulacion';

export class ApiError extends Error {
  constructor(public status: number, public code: string, public detalles?: string[], public campo?: string) { super(code); }
}

async function call<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    method, credentials: 'same-origin', signal,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; detalles?: string[]; errores?: string[]; campo?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? `http_${res.status}`, data.errores ?? data.detalles, data.campo);
  return data as T;
}

const p = (id: string) => `/api/proyectos/${encodeURIComponent(id)}`;
/** Diagrama: con `claro`/`oscuro`. Recurso HTML: sin imágenes. */
export type ExportarBody = { curso: string; descripcion: string; claro?: string; oscuro?: string; version?: number };

export const api = {
  meta: () => call<{ runOrigin: string }>('GET', '/api/meta'),
  proyectos: () => call<{ proyectos: ProyectoDto[] }>('GET', '/api/proyectos'),
  crear: (id: string, titulo: string, fuente: string) => call<ProyectoDto>('POST', '/api/proyectos', { id, titulo, fuente }),
  proyecto: (id: string) => call<ProyectoDetalleDto>('GET', p(id)),
  guardar: (id: string, fuente: string) => call<VersionDto>('PUT', p(id), { fuente }),
  crearDesdePlantilla: (id: string, titulo: string, plantilla: string, valores: unknown) =>
    call<ProyectoDto>('POST', '/api/proyectos', { id, titulo, plantilla, valores }),
  crearCodigo: (id: string, titulo: string, tipo: TipoHtml, codigo: string) =>
    call<ProyectoDto>('POST', '/api/proyectos', { id, titulo, tipo, codigo }),
  guardarPlantilla: (id: string, plantilla: string, valores: unknown) => call<VersionDto>('PUT', p(id), { plantilla, valores }),
  guardarCodigo: (id: string, codigo: string, pasarACodigo?: boolean) =>
    call<VersionDto>('PUT', p(id), pasarACodigo ? { codigo, pasarACodigo: true } : { codigo }),
  vista: (html: string) => call<{ url: string }>('PUT', '/api/vista', { html }),
  borrar: (id: string) => call<void>('DELETE', p(id)),
  cursos: () => call<CursosDto>('GET', '/api/cursos'),
  exportar: (id: string, body: ExportarBody) => call<ExportacionDto>('POST', `${p(id)}/exportar`, body),
  // Modo IA: la clave solo viaja hacia el servidor local; ninguna respuesta la devuelve.
  iaEstado: () => call<IaEstadoDto>('GET', '/api/ia/estado'),
  iaGuardarClave: (clave: string) => call<void>('PUT', '/api/ia/clave', { clave }),
  iaBorrarClave: () => call<void>('DELETE', '/api/ia/clave'),
  iaCrear: (id: string, titulo: string, tipo: TipoHtml, descripcion: string, signal: AbortSignal) =>
    call<IaCrearDto>('POST', '/api/ia/crear', { id, titulo, tipo, descripcion }, signal),
  iaCambios: (id: string, descripcion: string, signal: AbortSignal, pasarACodigo?: boolean) =>
    call<IaCambiosDto>('POST', `${p(id)}/ia`, pasarACodigo ? { descripcion, pasarACodigo: true } : { descripcion }, signal),
};

export function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const MESSAGES: Record<string, string> = {
  curso_invalido: 'Esa carpeta no es un curso de Author (falta openclass.config.json).',
  id_invalido: 'Usa solo minúsculas, números y guiones.',
  ya_existe: 'Ya hay un recurso con ese identificador.',
  titulo_invalido: 'Escribe un título (máximo 160 caracteres).',
  no_existe: 'No se encontró el recurso.',
  fuente_grande: 'El recurso es demasiado grande (diagrama: 50 000 caracteres; HTML: 1 MB).',
  png_invalido: 'No se pudo generar la imagen del diagrama. Revisa la vista previa e inténtalo de nuevo.',
  paquete_invalido: 'El recurso no cumple las reglas de Author:',
  ya_es_codigo: 'Este recurso ya está en código; edítalo en el editor.',
  forma_invalida: 'Ese cambio no corresponde a este recurso. Recarga e inténtalo de nuevo.',
  cuerpo_invalido: 'Petición inválida.',
  restauracion_fallida: 'No se pudo enviar y la versión anterior no volvió a su sitio.',
  version_cambio: 'El recurso cambió mientras se procesaba. Recarga e inténtalo de nuevo.',
  bad_host: 'Abre Forge desde http://localhost:8620 e inténtalo de nuevo.',
  bad_origin: 'Abre Forge desde http://localhost:8620 e inténtalo de nuevo.',
  bad_request: 'Revisa los datos e inténtalo de nuevo.',
  internal: 'Error de Forge. Inténtalo de nuevo en un momento.',
  ia_sin_clave: 'Configura tu clave de Anthropic para usar la IA.',
  ia_clave_invalida: 'La clave no es válida. Revísala en Configurar IA.',
  ia_sin_credito: 'Tu cuenta de Anthropic no tiene crédito disponible.',
  ia_limite: 'Demasiadas peticiones seguidas. Espera un minuto.',
  ia_no_disponible: 'El servicio de IA no responde. Inténtalo más tarde.',
  ia_rechazo: 'La IA no quiso generar esto. Reformula la descripción.',
  ia_corte: 'El recurso salió demasiado largo. Pide algo más sencillo.',
  ia_invalido: 'La IA generó código que no cumple las reglas de Author:',
  ia_cancelada: 'Generación cancelada.',
  ia_ocupada: 'La IA ya está trabajando en este recurso. Espera a que termine.',
  not_found: 'No se encontró el recurso.',
};
export function describe(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'valores_invalidos') return `Revisa el campo «${e.campo ?? 'valores'}».`;
    const base = MESSAGES[e.code] ?? `No se pudo completar (${e.code}).`;
    return e.detalles?.length ? `${base} ${e.detalles.join(' ')}` : base;
  }
  // fetch abortado por «Cancelar» (o al cerrar el panel): no es un fallo de Forge.
  if (e instanceof Error && e.name === 'AbortError') return MESSAGES.ia_cancelada!;
  if (e instanceof TypeError) return 'Forge no responde. Revisa que su icono siga en la bandeja o vuelve a abrir «Iniciar Forge».';
  return e instanceof Error ? e.message : 'Error inesperado.';
}
