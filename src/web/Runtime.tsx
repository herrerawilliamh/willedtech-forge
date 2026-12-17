import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { RenderResponse, Theme } from '../runtime/protocol';

export type RuntimeHandle = { png: (source: string, theme: Theme) => Promise<ArrayBuffer> };
type Props = { runOrigin: string; source: string; theme: Theme; onError: (msg: string | null) => void };

/**
 * Vista previa aislada: iframe del origen RUN con sandbox="allow-scripts" (sin allow-same-origin).
 * Solo se aceptan mensajes cuyo source es este iframe y cuyo origin es 'null' (opaco).
 */
export const Runtime = forwardRef<RuntimeHandle, Props>(function Runtime({ runOrigin, source, theme, onError }, ref) {
  const frame = useRef<HTMLIFrameElement>(null);
  const pending = useRef(new Map<number, (r: RenderResponse) => void>());
  const nextId = useRef(1);
  const [ready, setReady] = useState(false);
  const src = `${runOrigin}/runtime/?parent=${encodeURIComponent(location.origin)}`;

  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (ev.source !== frame.current?.contentWindow || ev.origin !== 'null') return;
      const d = ev.data as RenderResponse;
      if (d?.type === 'ready') { setReady(true); return; }
      if (d?.type !== 'rendered' && d?.type !== 'error') return;
      const cb = pending.current.get(d.id);
      if (cb) { pending.current.delete(d.id); cb(d); }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  // Si el motor no avisa 'ready' (origen RUN caído o bloqueado), se informa y se bloquea Publicar.
  useEffect(() => {
    if (ready) return;
    const h = setTimeout(() => onError('No se pudo cargar el motor de dibujo. Recarga la página o revisa que el origen de ejecución esté disponible.'), 10000);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const request = (src0: string, th: Theme, png: boolean) => new Promise<RenderResponse>((resolve, reject) => {
    const win = frame.current?.contentWindow;
    if (!win) return reject(new Error('El motor de dibujo no está listo.'));
    const id = nextId.current++;
    const timer = setTimeout(() => { pending.current.delete(id); reject(new Error('El dibujo tardó demasiado.')); }, 15000);
    pending.current.set(id, (r) => { clearTimeout(timer); resolve(r); });
    // El iframe tiene origen opaco: '*' es el único targetOrigin posible; el destino es fijo (contentWindow).
    win.postMessage({ type: 'render', id, source: src0, theme: th, png }, '*');
  });

  useEffect(() => {
    if (!ready) return;
    const h = setTimeout(() => {
      request(source, theme, false)
        .then((r) => onError(r.type === 'error' ? r.message : null))
        .catch((e: unknown) => onError(e instanceof Error ? e.message : 'error'));
    }, 300);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, source, theme]);

  useImperativeHandle(ref, () => ({
    async png(s, th) {
      const r = await request(s, th, true);
      if (r.type === 'error') throw new Error(r.message);
      if (r.type !== 'rendered' || !r.png) throw new Error('No se generó la imagen.');
      return r.png;
    },
  }));

  return <iframe ref={frame} className="preview" title="Vista previa del diagrama" src={src} sandbox="allow-scripts" referrerPolicy="no-referrer" />;
});
