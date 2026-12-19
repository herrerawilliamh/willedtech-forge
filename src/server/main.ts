import { resolve } from 'node:path';
import { buildApp, buildRunApp } from './app.js';
import { loadLocalConfig } from './config.js';
import { almacenMemoria, almacenWindows } from './ia/clave.js';
import { createLibrary } from './library/library.js';
import { createVistaStore } from './vista/store.js';

const config = { ...loadLocalConfig(), webDir: resolve(import.meta.dirname, '../../web'), runtimeDir: resolve(import.meta.dirname, '../../runtime') };
const library = createLibrary(config.libraryRoot);
const vistas = createVistaStore();
// La clave del docente vive en el almacén de credenciales de Windows; fuera de Windows (desarrollo), solo en memoria.
// FORGE_IA_ALMACEN=memoria: la aceptación prueba «sin clave» sin leer ni tocar la clave real del docente.
const soloMemoria = process.platform !== 'win32' || process.env.FORGE_IA_ALMACEN === 'memoria';
const clave = soloMemoria ? almacenMemoria() : almacenWindows();
const app = await buildApp({ library, config, vistas, clave, logger: true });
if (soloMemoria) app.log.warn('Clave de IA solo en memoria (no es Windows o FORGE_IA_ALMACEN=memoria)');
const run = await buildRunApp({ config, vistas, logger: true });

try {
  // Solo loopback: Forge es para el docente en su propio PC.
  // 'localhost' = ::1 y 127.0.0.1: en Windows localhost resuelve primero a ::1 y, sin escucha ahí, la conexión se cuelga.
  await app.listen({ host: 'localhost', port: config.appPort });
  await run.listen({ host: '127.0.0.1', port: config.runPort });
} catch (e) {
  await Promise.allSettled([app.close(), run.close()]);
  if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE') {
    console.log(`Forge ya está abierto en ${config.appOrigin}`);
    process.exit(0);
  }
  throw e;
}
console.log(`Forge está abierto en ${config.appOrigin} (biblioteca: ${config.libraryRoot})`);

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, async () => {
    await Promise.allSettled([app.close(), run.close()]);
    process.exit(0);
  });
}
