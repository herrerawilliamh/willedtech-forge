import { LEGACY_PACKAGE_CSPS } from '../../shared/package.js';
import { AUTHOR_SANDBOX, CONTRATO, Manifest, PACKAGE_CSP, type PackageFiles } from './manifest.js';

export type HtmlInput = {
  id: string; titulo: string; descripcion: string; version: number; tipo: 'interactivo' | 'simulacion'; html: string; exportado: string;
};

const CSP_TAG = `<meta http-equiv="Content-Security-Policy" content="${PACKAGE_CSP}">`;
/** Cualquier mención de una CSP en `<meta>`: si existe no se toca, y si no es la del paquete la rechaza el validador. */
const HAS_CSP = /http-equiv\s*=\s*["']?\s*Content-Security-Policy/i;
const HEAD = /<head(?:\s[^>]*)?>/i;
const DOCTYPE = /^\s*<!doctype[^>]*>/i;

/** Inserta la CSP del paquete justo después de `<head>`; sin `<head>`, al inicio (después del doctype, si lo hay). */
export function withPackageCsp(html: string): string {
  // El código creado con una CSP anterior del paquete (exacta) se pasa a la actual; cualquier otra la rechaza el validador.
  for (const old of LEGACY_PACKAGE_CSPS) html = html.split(`content="${old}"`).join(`content="${PACKAGE_CSP}"`);
  if (HAS_CSP.test(html)) return html;
  const head = HEAD.exec(html);
  if (head) {
    const at = head.index + head[0].length;
    return `${html.slice(0, at)}\n${CSP_TAG}${html.slice(at)}`;
  }
  const doctype = DOCTYPE.exec(html);
  const at = doctype ? doctype[0].length : 0;
  return `${html.slice(0, at)}${at ? '\n' : ''}${CSP_TAG}\n${html.slice(at)}`;
}

/**
 * Paquete de un recurso HTML (plantilla o código): un solo index.html autocontenido.
 * No agrega nada más (en particular, nunca la sonda de la vista previa). `validatePackage` decide si sale.
 */
export function buildHtmlPackage(p: HtmlInput): PackageFiles {
  const manifest = Manifest.parse({
    contrato: CONTRATO, id: p.id, titulo: p.titulo, tipo: p.tipo, version: p.version, entrada: 'index.html',
    descripcion: p.descripcion,
    requisitos: { red: false, almacenamiento: false, sandbox: AUTHOR_SANDBOX },
    origen: { aplicacion: 'WillEdTech Forge', proyecto: p.id, exportado: p.exportado },
  });
  return new Map([
    ['forge.json', Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)],
    ['index.html', Buffer.from(withPackageCsp(p.html), 'utf8')],
  ]);
}
