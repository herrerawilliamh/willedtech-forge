/**
 * Reglas del paquete Forge v1 (spec §6) que comparten la web y el servidor.
 * Viven aquí (sin dependencias de Node) para que la web no arrastre el código del servidor.
 */

/**
 * CSP de todo index.html exportado y de la vista previa (spec §6, regla 2).
 * `form-action 'none'`: Author da `allow-forms`, así que sin ella un formulario (con URL armada en JS) sale a la red.
 * La CSP no puede impedir que el código navegue su propio marco (`location = url`): eso lo frena el `frame-src`
 * de la página que lo enmarca (en la vista previa, `appCsp` solo admite el origen run) y, como aviso, `validatePackage`.
 */
export const PACKAGE_CSP =
  "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'";
/** CSPs de versiones anteriores: el código guardado con ellas se actualiza al exportar (`withPackageCsp`). */
export const LEGACY_PACKAGE_CSPS = ["default-src 'self' 'unsafe-inline' data: blob:; connect-src 'none'"] as const;
/** Mismo sandbox del iframe de Author (`template/src/plugins/web.mjs`). Nunca `allow-same-origin`. */
export const AUTHOR_SANDBOX = 'allow-scripts allow-forms';
/** Tamaño máximo del HTML de un recurso `interactivo`/`simulacion` (bytes UTF-8). */
export const MAX_HTML_BYTES = 1_000_000;
/** Lienzo de Author y zona reservada (abajo a la derecha) donde Author pone sus controles. */
export const LIENZO = { w: 1280, h: 720 } as const;
export const ZONA_RESERVADA = { w: 240, h: 64 } as const;
