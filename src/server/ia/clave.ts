import { spawn } from 'node:child_process';
import { CLAVE_RE } from '../../shared/api.js';

/** Dónde vive la clave de Anthropic del docente. Nunca se devuelve por la API ni se escribe en la biblioteca. */
export type AlmacenClave = { leer(): Promise<string | null>; guardar(clave: string): Promise<void>; borrar(): Promise<void> };

/** Pruebas y sistemas que no son Windows: la clave vive solo mientras corre el proceso. */
export function almacenMemoria(inicial?: string): AlmacenClave {
  let actual: string | null = inicial ?? null;
  return {
    async leer() { return actual; },
    async guardar(clave) { actual = clave; },
    async borrar() { actual = null; },
  };
}

/** El script entra por stdin (`-Command -`): la clave nunca aparece en la línea de comandos del proceso. */
export const PS_ARGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'] as const;
const RECURSO = 'WillEdTech Forge';
const USUARIO = 'anthropic';
const VAULT = "[void][Windows.Security.Credentials.PasswordVault,Windows.Security.Credentials,ContentType=WindowsRuntime];"
  + '$v = New-Object Windows.Security.Credentials.PasswordVault;';
const RETRIEVE = `$c = $v.Retrieve('${RECURSO}', '${USUARIO}');`;

export type EjecutarPowerShell = (script: string) => Promise<string>;

/** Ejecuta `script` (una sola línea) en PowerShell 5.1. Solo devuelve stdout; stderr nunca sale de aquí. */
export const ejecutarPowerShell: EjecutarPowerShell = (script) => new Promise((resolve, reject) => {
  const ps = spawn('powershell.exe', PS_ARGS, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  let out = '';
  const timer = setTimeout(() => ps.kill(), 20_000);
  ps.stdout.setEncoding('utf8');
  ps.stdout.on('data', (d: string) => { out += d; });
  ps.on('error', () => { clearTimeout(timer); reject(new Error('powershell_no_disponible')); });
  ps.on('close', (code) => { clearTimeout(timer); if (code === 0) resolve(out); else reject(new Error('powershell_fallo')); });
  ps.stdin.end(`${script}\r\nexit 0\r\n`);
});

/**
 * Almacén de credenciales de Windows (`PasswordVault`, recurso «WillEdTech Forge», usuario «anthropic»).
 * Los errores son genéricos: la salida de PowerShell podría repetir el script, y el script lleva la clave.
 */
export function almacenWindows(ejecutar: EjecutarPowerShell = ejecutarPowerShell): AlmacenClave {
  const correr = async (script: string) => {
    try { return await ejecutar(script); } catch { throw new Error('almacen_clave_fallo'); }
  };
  return {
    async leer() {
      const out = await correr(`${VAULT} try { ${RETRIEVE} $c.RetrievePassword(); [Console]::Out.Write($c.Password) } catch { }`);
      const clave = out.trim();
      return CLAVE_RE.test(clave) ? clave : null;
    },
    async guardar(clave) {
      // La regex impide comillas o `;`: el literal entre comillas simples no puede romper el script.
      if (!CLAVE_RE.test(clave)) throw new Error('clave_invalida');
      await correr(`${VAULT} try { $v.Remove((${RETRIEVE.slice(5, -1)})) } catch { }; `
        + `$v.Add((New-Object Windows.Security.Credentials.PasswordCredential('${RECURSO}', '${USUARIO}', '${clave}')))`);
    },
    async borrar() {
      await correr(`${VAULT} try { ${RETRIEVE} $v.Remove($c) } catch { }`);
    },
  };
}
