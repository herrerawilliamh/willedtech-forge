import { resolveLibraryRoot } from './library/paths.js';

/** Puertos de Author: 8600 (curso; Interact solo autoriza ese origen) y 8610 (editor). Forge nunca los usa. */
const AUTHOR_PORTS = new Set([8600, 8610]);

export type LocalConfig = {
  appOrigin: string; runOrigin: string; appPort: number; runPort: number; libraryRoot: string;
  webDir?: string; runtimeDir?: string;
};

function port(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  if (!/^\d+$/.test(raw.trim())) throw new Error(`${name}: puerto inválido`);
  const n = Number(raw);
  if (n < 1024 || n > 65535) throw new Error(`${name}: el puerto debe estar entre 1024 y 65535`);
  if (AUTHOR_PORTS.has(n)) throw new Error(`${name}: ${n} es un puerto de Author`);
  return n;
}

/**
 * Forge local: la app en http://localhost:<app> y el motor aislado en http://127.0.0.1:<run>.
 * Son orígenes distintos (host distinto), así el código del motor nunca comparte origen con la app.
 */
export function loadLocalConfig(env: NodeJS.ProcessEnv = process.env): LocalConfig {
  const appPort = port(env.FORGE_APP_PORT, 8620, 'FORGE_APP_PORT');
  const runPort = port(env.FORGE_RUN_PORT, 8621, 'FORGE_RUN_PORT');
  if (appPort === runPort) throw new Error('FORGE_APP_PORT y FORGE_RUN_PORT deben ser distintos');
  return {
    appPort, runPort,
    appOrigin: `http://localhost:${appPort}`,
    runOrigin: `http://127.0.0.1:${runPort}`,
    libraryRoot: resolveLibraryRoot(env),
  };
}
