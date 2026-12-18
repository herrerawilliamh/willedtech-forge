import { PACKAGE_CSP } from '../package.js';

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/**
 * JSON seguro dentro de `<script type="application/json">`: sin `<`, `>`, `&` ni separadores de línea
 * literales, así ningún texto del docente puede cerrar el script ni abrir un comentario HTML.
 */
export const jsonParaScript = (data: unknown) =>
  JSON.stringify(data)
    .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const CSS_BASE = `
*, *::before, *::after { box-sizing: border-box; }
:root {
  color-scheme: light dark;
  --fondo: #ffffff; --texto: #1d2129; --suave: #5b6270; --borde: #c9ced8; --panel: #f3f5f8;
  --acento: #0b5cad; --acento-texto: #ffffff; --bien: #17733a; --mal: #b3261e; --foco: #f0a400;
}
@media (prefers-color-scheme: dark) {
  :root {
    --fondo: #14161a; --texto: #eef0f4; --suave: #aab1be; --borde: #3a404c; --panel: #1f232a;
    --acento: #6fb1ff; --acento-texto: #0b1220; --bien: #6fd08f; --mal: #ff8a80; --foco: #ffd166;
  }
}
html, body { margin: 0; height: 100%; }
body {
  /* padding-bottom: 80px deja libre la zona reservada de Author (240×64 abajo a la derecha). */
  padding: 24px 32px 80px; background: var(--fondo); color: var(--texto);
  font: 18px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  display: flex; flex-direction: column; gap: 16px; overflow: hidden;
}
h1 { margin: 0; font-size: 28px; line-height: 1.2; }
button, input, select, textarea { font: inherit; color: inherit; }
button {
  min-height: 44px; min-width: 44px; padding: 8px 18px; border-radius: 10px; cursor: pointer;
  border: 2px solid var(--borde); background: var(--panel);
}
button.principal { background: var(--acento); border-color: var(--acento); color: var(--acento-texto); font-weight: 600; }
button:disabled { opacity: .55; cursor: default; }
input[type="range"] { min-height: 44px; width: 100%; accent-color: var(--acento); }
:focus-visible { outline: 3px solid var(--foco); outline-offset: 3px; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
}
`;

/** Esqueleto común de las plantillas: CSP del paquete, idioma, tema claro/oscuro, foco visible y zona reservada libre. */
export function paginaBase(p: { titulo: string; css: string; cuerpo: string; js: string }): string {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${PACKAGE_CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(p.titulo)}</title>
<style>${CSS_BASE}${p.css}</style>
</head>
<body>
${p.cuerpo}
<script>
"use strict";
${p.js}
</script>
</body>
</html>
`;
}
