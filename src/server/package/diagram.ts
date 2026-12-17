import { validatePng } from '../modules/png/validate.js';
import { AUTHOR_SANDBOX, CONTRATO, Manifest, PACKAGE_CSP, type PackageFiles } from './manifest.js';

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export type DiagramInput = {
  id: string; titulo: string; descripcion: string; version: number; claro: Buffer; oscuro: Buffer; exportado: string;
};

/**
 * Paquete de un diagrama: index.html estático (sin scripts) con las imágenes clara y oscura incrustadas.
 * Se ajusta a 1280×720 con object-fit y deja libre la franja inferior donde Author pone sus controles.
 */
export async function buildDiagramPackage(p: DiagramInput): Promise<PackageFiles> {
  const manifest = Manifest.parse({
    contrato: CONTRATO, id: p.id, titulo: p.titulo, tipo: 'diagrama', version: p.version, entrada: 'index.html',
    descripcion: p.descripcion,
    requisitos: { red: false, almacenamiento: false, sandbox: AUTHOR_SANDBOX },
    origen: { aplicacion: 'WillEdTech Forge', proyecto: p.id, exportado: p.exportado },
  });
  await validatePng(p.claro);
  await validatePng(p.oscuro);
  const claro = `data:image/png;base64,${p.claro.toString('base64')}`;
  const oscuro = `data:image/png;base64,${p.oscuro.toString('base64')}`;
  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${PACKAGE_CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(manifest.titulo)}</title>
<style>
html, body { margin: 0; height: 100%; background: #ffffff; }
body { box-sizing: border-box; padding: 16px 16px 72px; display: flex; align-items: center; justify-content: center; }
picture { display: contents; }
img { display: block; width: 100%; height: 100%; object-fit: contain; }
@media (prefers-color-scheme: dark) { html, body { background: #14161a; } }
</style>
</head>
<body>
<picture>
<source media="(prefers-color-scheme: dark)" srcset="${oscuro}">
<img src="${claro}" alt="${escapeHtml(manifest.descripcion)}">
</picture>
</body>
</html>
`;
  return new Map([
    ['forge.json', Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)],
    ['index.html', Buffer.from(html)],
  ]);
}
