import { randomBytes } from 'node:crypto';

export type VistaStore = { put(html: string): string; get(token: string): string | undefined };

const TOKEN_RE = /^[0-9a-f]{32}$/;

/**
 * Vistas previas en memoria: token aleatorio (128 bits) → HTML. Caducan a los `ttlMs` y
 * como mucho hay `max` (se descarta la más vieja). Nada se escribe en disco.
 */
export function createVistaStore(opts: { ttlMs?: number; max?: number } = {}): VistaStore {
  const ttlMs = opts.ttlMs ?? 10 * 60 * 1000;
  const max = Math.max(1, opts.max ?? 50);
  const vistas = new Map<string, { html: string; expira: number }>();

  const purgar = (ahora: number) => {
    for (const [t, v] of vistas) if (v.expira <= ahora) vistas.delete(t);
  };

  return {
    put(html) {
      const ahora = Date.now();
      purgar(ahora);
      // Map conserva el orden de inserción: la primera clave es la más vieja.
      while (vistas.size >= max) vistas.delete(vistas.keys().next().value!);
      const token = randomBytes(16).toString('hex');
      vistas.set(token, { html, expira: ahora + ttlMs });
      return token;
    },
    get(token) {
      if (!TOKEN_RE.test(token)) return undefined;
      const v = vistas.get(token);
      if (!v) return undefined;
      if (v.expira <= Date.now()) { vistas.delete(token); return undefined; }
      return v.html;
    },
  };
}
