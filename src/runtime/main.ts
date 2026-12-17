import mermaid from 'mermaid';
import { isRenderRequest, pngScale, type RenderResponse, type Theme } from './protocol';

// El padre es el origen APP; se fija por query (?parent=) y se valida en cada mensaje.
const parentOrigin = new URLSearchParams(location.search).get('parent') ?? '';
let seq = 0;

function post(msg: RenderResponse, transfer: Transferable[] = []) {
  if (parentOrigin) window.parent.postMessage(msg, parentOrigin, transfer);
}

async function toPng(svg: string): Promise<ArrayBuffer> {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const el = doc.documentElement;
  const vb = el.getAttribute('viewBox')?.split(/[\s,]+/).map(Number) ?? [];
  const w = vb[2] ?? Number.parseFloat(el.getAttribute('width') ?? '800');
  const h = vb[3] ?? Number.parseFloat(el.getAttribute('height') ?? '600');
  el.setAttribute('width', String(w));
  el.setAttribute('height', String(h));
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(el))}`;
  const img = new Image();
  img.decoding = 'sync';
  await new Promise<void>((ok, ko) => { img.onload = () => ok(); img.onerror = () => ko(new Error('svg_load')); img.src = url; });
  const s = pngScale(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * s));
  canvas.height = Math.max(1, Math.round(h * s));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no_canvas');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'));
  if (!blob) throw new Error('png_encode');
  return blob.arrayBuffer();
}

async function render(id: number, source: string, theme: Theme, png: boolean) {
  mermaid.initialize({
    startOnLoad: false, securityLevel: 'strict', htmlLabels: false,
    theme: theme === 'dark' ? 'dark' : 'default',
    flowchart: { htmlLabels: false }, maxTextSize: 50_000,
  });
  try {
    const { svg } = await mermaid.render(`m${++seq}`, source);
    if (!png) {
      document.body.dataset.theme = theme;
      document.body.innerHTML = svg; // SVG ya saneado por Mermaid (strict); vive en el origen opaco.
      return post({ type: 'rendered', id });
    }
    const buf = await toPng(svg);
    post({ type: 'rendered', id, png: buf }, [buf]);
  } catch (e) {
    post({ type: 'error', id, message: e instanceof Error ? e.message.slice(0, 500) : 'render_error' });
  }
}

window.addEventListener('message', (ev) => {
  if (ev.origin !== parentOrigin || ev.source !== window.parent) return;
  if (!isRenderRequest(ev.data)) return;
  void render(ev.data.id, ev.data.source, ev.data.theme, ev.data.png);
});
post({ type: 'ready' });
