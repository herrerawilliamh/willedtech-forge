import { isIP } from 'node:net';
import { z } from 'zod';

/**
 * H2: lista cerrada de proxies de confianza (IP o CIDR separados por coma).
 * Vacío = no se confía en ningún proxy (X-Forwarded-* se ignora). Se rechazan
 * `true`, `*`, números de saltos y redes "todo internet" (0.0.0.0/0, ::/0).
 */
export function parseTrustProxy(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  return raw.split(',').map((s) => s.trim()).filter(Boolean).map((entry) => {
    const [addr, bits, ...rest] = entry.split('/');
    const family = isIP(addr ?? '');
    if (rest.length || !family) throw new Error(`TRUST_PROXY: invalid entry "${entry}"`);
    if (bits !== undefined) {
      const n = Number(bits);
      const max = family === 4 ? 32 : 128;
      if (!/^\d+$/.test(bits) || n > max) throw new Error(`TRUST_PROXY: invalid prefix "${entry}"`);
      if (n === 0) throw new Error(`TRUST_PROXY: refusing to trust every address ("${entry}")`);
    }
    return entry;
  });
}

/** Valores de ejemplo que nunca deben llegar a sandbox/producción (H1). */
const PLACEHOLDERS = ['cambia-esto', 'changeme', 'change-me', 'password', 'postgres', 'secret', 'example'];
const weak = (s: string) => s.length < 16 || PLACEHOLDERS.some((p) => s.toLowerCase().includes(p));

function dbPasswordOf(url: string): string {
  try { return decodeURIComponent(new URL(url).password); } catch { throw new Error('DATABASE_URL is not a valid URL'); }
}

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** local | sandbox | production. sandbox y production exigen NODE_ENV=production y secretos fuertes. */
  FORGE_DEPLOY_ENV: z.enum(['local', 'sandbox', 'production']).default('local'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().default(8080),
  RUN_PORT: z.coerce.number().int().default(8081),
  APP_ORIGIN: z.url(),
  RUN_ORIGIN: z.url(),
  DATABASE_URL: z.string().min(1),
  BETTER_AUTH_SECRET: z.string().min(32),
  BLOB_DIR: z.string().default('./data/blobs'),
  MAX_RESOURCES_PER_TENANT: z.coerce.number().int().positive().default(200),
  TRUST_PROXY: z.string().optional(),
});
export type Config = {
  appOrigin: string; runOrigin: string; maxResourcesPerTenant: number;
  webDir?: string; runtimeDir?: string; secureCookies: boolean;
  /** Proxies de confianza (IP/CIDR). Vacío o ausente: no se confía en X-Forwarded-*. */
  trustProxy?: string[];
};

/** Falla de forma segura: nunca incluye el valor del secreto en el mensaje. */
export function loadEnv(env: NodeJS.ProcessEnv = process.env) {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    const keys = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))];
    throw new Error(`invalid configuration: ${keys.join(', ')}`);
  }
  const e = parsed.data;
  if (new URL(e.APP_ORIGIN).origin === new URL(e.RUN_ORIGIN).origin) throw new Error('RUN_ORIGIN must differ from APP_ORIGIN');
  const trustProxy = parseTrustProxy(e.TRUST_PROXY);
  if (e.FORGE_DEPLOY_ENV !== 'local') {
    if (e.NODE_ENV !== 'production') throw new Error(`${e.FORGE_DEPLOY_ENV} requires NODE_ENV=production`);
    for (const k of ['APP_ORIGIN', 'RUN_ORIGIN'] as const) {
      if (new URL(e[k]).protocol !== 'https:') throw new Error(`${k} must use https in ${e.FORGE_DEPLOY_ENV}`);
    }
    if (weak(e.BETTER_AUTH_SECRET)) throw new Error('BETTER_AUTH_SECRET looks like a placeholder');
    if (weak(dbPasswordOf(e.DATABASE_URL))) throw new Error('DATABASE_URL password is missing, short or a placeholder');
  }
  return { ...e, trustProxyList: trustProxy };
}
