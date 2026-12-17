import type { PublicationDto, ResourceDetailDto, ResourceDto, TenantDto } from '../shared/api';

export class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method, credentials: 'same-origin',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string; code?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? data.code ?? data.message ?? `http_${res.status}`);
  return data as T;
}

export type Me = { user: { id: string; email: string; name: string } } | null;

export const api = {
  meta: () => call<{ runOrigin: string }>('GET', '/api/meta'),
  session: () => call<Me>('GET', '/api/auth/get-session'),
  signUp: (email: string, password: string, name: string) => call('POST', '/api/auth/sign-up/email', { email, password, name }),
  signIn: (email: string, password: string) => call('POST', '/api/auth/sign-in/email', { email, password }),
  signOut: () => call('POST', '/api/auth/sign-out', {}),
  tenants: () => call<{ tenants: TenantDto[] }>('GET', '/api/tenants'),
  createTenant: (name: string) => call<TenantDto>('POST', '/api/tenants', { name }),
  resources: (t: string) => call<{ resources: ResourceDto[] }>('GET', `/api/tenants/${t}/resources`),
  createResource: (t: string, slug: string, title: string, source: string) =>
    call<ResourceDetailDto>('POST', `/api/tenants/${t}/resources`, { slug, title, source }),
  resource: (t: string, r: string) => call<ResourceDetailDto>('GET', `/api/tenants/${t}/resources/${r}`),
  saveDraft: (t: string, r: string, source: string) => call<ResourceDetailDto>('PUT', `/api/tenants/${t}/resources/${r}/draft`, { source }),
  publish: (t: string, r: string, body: { version: number; visibility: 'public' | 'unlisted'; source?: string; light?: string; dark?: string }) =>
    call<NonNullable<PublicationDto>>('POST', `/api/tenants/${t}/resources/${r}/publish`, body),
  revoke: (t: string, r: string) => call<void>('POST', `/api/tenants/${t}/resources/${r}/revoke`, {}),
};

export function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const MESSAGES: Record<string, string> = {
  unauthenticated: 'Tu sesión terminó. Inicia sesión de nuevo.',
  bad_origin: 'Abre Forge desde su dirección oficial e inténtalo de nuevo.',
  INVALID_ORIGIN: 'Abre Forge desde su dirección oficial e inténtalo de nuevo.',
  INVALID_EMAIL_OR_PASSWORD: 'Correo o contraseña incorrectos.',
  PASSWORD_TOO_SHORT: 'La contraseña debe tener al menos 12 caracteres.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'Ya existe una cuenta con ese correo.',
  source_changed: 'El diagrama cambió mientras se publicaba. Revisa la vista previa y publica de nuevo.',
  bad_request: 'Revisa los datos e inténtalo de nuevo.',
  internal: 'Error del servidor. Inténtalo de nuevo en un momento.',
  forbidden: 'No tienes permiso para esta acción.',
  not_found: 'No se encontró el recurso.',
  quota_exceeded: 'Este espacio alcanzó el límite de recursos.',
  version_immutable: 'Esa versión ya está publicada y no se puede cambiar.',
  light_png_required: 'Falta la imagen clara para publicar.',
  conflict: 'Ya existe un recurso con ese identificador.',
};
export function describe(e: unknown): string {
  if (e instanceof ApiError) return MESSAGES[e.code] ?? `No se pudo completar (${e.code}).`;
  return e instanceof Error ? e.message : 'Error inesperado.';
}
