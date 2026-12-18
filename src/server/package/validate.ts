import { Manifest, PACKAGE_CSP, type PackageFiles } from './manifest.js';

export const MAX_PACKAGE_BYTES = 20 * 1024 * 1024;
const MAX_FILES = 500;

// shortcut: comprobación estática por regex; la carga de prueba en sandbox y la zona reservada llegan en el hito 2 con el código del docente
const EXTERNAL: RegExp[] = [
  // atributo cuyo valor empieza por esquema://, http:, https: o //
  /\b(?:src|href|action|formaction|poster|data|background|xlink:href)\s*=\s*["']?\s*(?:[a-z][a-z0-9+.-]*:)?\/\//i,
  /\b(?:src|href|action|formaction|poster|data)\s*=\s*["']?\s*https?:/i,
  // srcset: cualquier candidato externo (el `//` del base64 no va precedido de espacio, coma ni comilla)
  /\bsrcset\s*=\s*["']?(?:[^"']*?[\s,])?\s*(?:https?:)?\/\//i,
  /\burl\(\s*["']?\s*(?:https?:)?\/\//i,
  /@import\s+(?:url\()?\s*["']?\s*(?:https?:)?\/\//i,
  /\bimport\b[^;'"`]*["'`]\s*(?:https?:)?\/\//,
];
/** APIs que no existen o no sirven en el iframe opaco de Author (spec §2 aprendizaje 3 y §6 regla 3). */
const FORBIDDEN: [string, RegExp][] = [
  ['localStorage', /\blocalStorage\b/],
  ['sessionStorage', /\bsessionStorage\b/],
  ['indexedDB', /\bindexedDB\b/],
  ['document.cookie', /\bdocument\s*\.\s*cookie\b/],
  ['window.parent', /\bwindow\s*\.\s*parent\b/],
  ['window.top', /\bwindow\s*\.\s*top\b/],
  ['window.open', /\bwindow\s*\.\s*open\s*\(/],
  // WebRTC no pasa por connect-src: un STUN/TURN armado en JS saldría a la red.
  ['RTCPeerConnection', /\b(?:webkit)?RTCPeerConnection\b/],
];
/**
 * Navegar el propio marco (`location = url`, `location.href = url`, `location.assign/replace(url)`) llevaría datos a la red
 * con una URL armada en JS, y la CSP no lo impide. Es un aviso estático (se puede evadir): la barrera real es el
 * `frame-src` de quien enmarca. No cuenta `algo.location` de un objeto propio ni `location.hash` (no sale de la página).
 * Riesgo residual en Author y corrección propuesta: docs/adr/0003-aislamiento-de-red-del-html.md.
 */
const NAVEGA = new RegExp(
  String.raw`(?<![\w$.])(?<!(?:let|const|var)\s+)(?:(?:window|self|globalThis|document|frames)\s*\.\s*)?location\s*` +
  String.raw`(?:(?:\.\s*(?:href|protocol|host|hostname|port|pathname|search)\s*)?=(?!=)|\.\s*(?:assign|replace)\s*\()`,
);
/** Cualquier `http-equiv` en cualquier etiqueta; el valor puede ir con o sin comillas. */
const HTTP_EQUIV = /\bhttp-equiv\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;
const CSP_META = /<meta\s+http-equiv\s*=\s*["']Content-Security-Policy["']\s+content\s*=\s*"([^"]*)"\s*\/?>/i;

/** Las expresiones de EXTERNAL terminan justo en `//` o en `http(s):`: de ahí sale la URL que se nombra en el error. */
const URL_START = /(?:[a-z][a-z0-9+.-]*:)?\/\/$|https?:$/i;
const URL_REST = /^[^\s"'`()<>,]*/;
const MAX_URLS = 5;

/** URLs externas encontradas (distintas, máx. 5) para que el docente sepa qué quitar. */
function externalUrls(text: string): string[] {
  const urls = new Set<string>();
  for (const re of EXTERNAL) {
    for (const m of text.matchAll(new RegExp(re.source, `${re.flags}g`))) {
      const end = m.index + m[0].length;
      const url = `${URL_START.exec(m[0])?.[0] ?? ''}${URL_REST.exec(text.slice(end))?.[0] ?? ''}`.slice(0, 200);
      urls.add(url || m[0].slice(0, 80));
      if (urls.size >= MAX_URLS) return [...urls];
    }
  }
  return [...urls];
}

/** Ruta relativa segura: segmentos no vacíos, sin `.`/`..`, sin `\`, `:` ni caracteres de control. */
function pathProblem(p: string): string | null {
  if (!p) return 'ruta vacía';
  if (p.length > 200) return `ruta demasiado larga: ${p.slice(0, 40)}…`;
  if (p.startsWith('/')) return `ruta absoluta no permitida: ${p}`;
  // eslint-disable-next-line no-control-regex
  if (/[\\:\u0000-\u001f<>|?*"]/.test(p)) return `ruta con caracteres no permitidos: ${p}`;
  if (p.split('/').some((s) => s === '' || s === '.' || s === '..')) return `ruta insegura: ${p}`;
  return null;
}

export function validatePackage(files: PackageFiles): { ok: true; manifest: Manifest } | { ok: false; errores: string[] } {
  const errores: string[] = [];
  if (files.size > MAX_FILES) errores.push(`El paquete tiene más de ${MAX_FILES} archivos.`);
  let total = 0;
  for (const [ruta, buf] of files) {
    total += buf.length;
    const p = pathProblem(ruta);
    if (p) errores.push(p.replace(/^ruta/, 'Ruta'));
  }
  if (total > MAX_PACKAGE_BYTES) errores.push('El paquete supera 20 MB.');

  let manifest: Manifest | undefined;
  const raw = files.get('forge.json');
  if (!raw) errores.push('Falta forge.json.');
  else {
    let data: unknown;
    try { data = JSON.parse(raw.toString('utf8')); } catch { errores.push('forge.json no es JSON válido.'); }
    if (data !== undefined) {
      const r = Manifest.safeParse(data);
      if (r.success) manifest = r.data;
      else for (const i of r.error.issues) errores.push(`forge.json: ${i.path.join('.') || '(raíz)'}: ${i.message}`);
    }
  }
  if (manifest) {
    const p = pathProblem(manifest.entrada);
    if (p) errores.push(`forge.json: entrada: ${p}`);
    else if (!files.has(manifest.entrada)) errores.push(`forge.json: entrada: no existe ${manifest.entrada} en el paquete.`);
    else if (!/\.html?$/i.test(manifest.entrada)) errores.push('forge.json: entrada: debe ser un archivo .html.');
  }

  for (const [ruta, buf] of files) {
    if (!/\.(html?|js|mjs|css)$/i.test(ruta)) continue;
    const text = buf.toString('utf8');
    for (const url of externalUrls(text)) errores.push(`${ruta}: usa una URL externa: ${url} (en v1 el paquete no puede usar la red).`);
    for (const [name, re] of FORBIDDEN) {
      if (re.test(text)) errores.push(`${ruta}: usa ${name} (no está disponible en el iframe aislado de Author).`);
    }
    if (NAVEGA.test(text)) errores.push(`${ruta}: cambia location (el recurso no puede navegar fuera de su página; usa location.hash o muestra el contenido en la misma página).`);
    if (/\.html?$/i.test(ruta)) {
      if (CSP_META.exec(text)?.[1] !== PACKAGE_CSP) {
        errores.push(`${ruta}: falta la CSP del paquete en <meta http-equiv="Content-Security-Policy">.`);
      }
      // Solo se admite la CSP: `refresh` (y cualquier otro http-equiv) puede navegar el frame a la red.
      const otros = [...text.matchAll(HTTP_EQUIV)].filter((m) => !/^["']?Content-Security-Policy["']?$/i.test(m[1]!));
      if (otros.length) errores.push(`${ruta}: usa <meta http-equiv="${otros[0]![1]!.replace(/["']/g, '')}"> (solo se admite la CSP del paquete).`);
    }
  }
  return errores.length || !manifest ? { ok: false, errores } : { ok: true, manifest };
}
