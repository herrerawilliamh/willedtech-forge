import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const LIBRARY_DIR_NAME = 'WillEdTech Forge';

/** Documentos real del usuario: en Windows OneDrive puede redirigirla, por eso se pregunta al sistema. */
function documentsDir(): string {
  if (process.platform === 'win32') {
    try {
      const out = execFileSync('powershell', ['-NoProfile', '-Command', "[Environment]::GetFolderPath('MyDocuments')"],
        { encoding: 'utf8', timeout: 15_000, windowsHide: true }).trim();
      if (out) return out;
    } catch { /* sin PowerShell: se usa la carpeta por defecto */ }
  }
  return join(homedir(), 'Documents');
}

/**
 * Raíz de la biblioteca. `FORGE_BIBLIOTECA` es la ruta completa (se usa tal cual);
 * sin ella: `<Documentos>/WillEdTech Forge`.
 */
export function resolveLibraryRoot(env: NodeJS.ProcessEnv): string {
  const forced = env.FORGE_BIBLIOTECA?.trim();
  if (forced) return forced;
  return join(documentsDir(), LIBRARY_DIR_NAME);
}
