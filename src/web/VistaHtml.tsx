import { useEffect, useMemo, useRef, useState } from 'react';
import { AUTHOR_SANDBOX, LIENZO, ZONA_RESERVADA } from '../shared/package';
import { api, describe } from './api';
import { comoMensajeSonda, ESPERA_SONDA_MS, estadoVista, type EstadoVista, type MensajeSonda } from './estadoVista';

type Props = { html: string; onEstado: (e: EstadoVista) => void };

/**
 * Vista previa igual a Author: iframe del origen run con `sandbox="allow-scripts allow-forms"` (nunca allow-same-origin),
 * a 1280×720 escalado al ancho disponible. Solo escucha mensajes de su propio iframe (origen opaco `null`) y de la sonda.
 */
export function VistaHtml({ html, onEstado }: Props) {
  const marco = useRef<HTMLIFrameElement>(null);
  const caja = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [eventos, setEventos] = useState<MensajeSonda[]>([]);
  const [inicio, setInicio] = useState(0);
  const [ahora, setAhora] = useState(0);
  const [escala, setEscala] = useState(0.5);
  const [verZona, setVerZona] = useState(true);

  // Cada versión guardada se sube como vista nueva (token nuevo): la anterior deja de recibir atención.
  useEffect(() => {
    let vivo = true;
    api.vista(html).then(({ url: u }) => {
      if (!vivo) return;
      setEventos([]); setFallo(null); setInicio(Date.now()); setAhora(0); setUrl(u);
    }, (e: unknown) => { if (vivo) { setUrl(null); setFallo(describe(e)); } });
    return () => { vivo = false; };
  }, [html]);

  useEffect(() => {
    const oir = (ev: MessageEvent) => {
      if (!marco.current || ev.source !== marco.current.contentWindow || ev.origin !== 'null') return;
      const m = comoMensajeSonda(ev.data);
      if (m) setEventos((prev) => (prev.length >= 50 ? prev : [...prev, m]));
    };
    window.addEventListener('message', oir);
    return () => window.removeEventListener('message', oir);
  }, []);

  // Pasado el plazo sin `listo`, se vuelve a calcular el estado (sin_respuesta).
  useEffect(() => {
    if (!inicio) return;
    const t = setTimeout(() => setAhora(Date.now()), ESPERA_SONDA_MS + 100);
    return () => clearTimeout(t);
  }, [inicio]);

  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => { if (e) setEscala(Math.min(1, e.contentRect.width / LIENZO.w)); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const estado = useMemo<EstadoVista>(() => {
    if (fallo) return { estado: 'con_errores', errores: [fallo], zonaOcupada: [] };
    return estadoVista(eventos, ahora > inicio ? ahora - inicio : 0);
  }, [eventos, ahora, inicio, fallo]);
  useEffect(() => { onEstado(estado); }, [estado, onEstado]);

  return (
    <div className="vista">
      <div className="vista-barra">
        <label className="check"><input type="checkbox" checked={verZona} onChange={(e) => setVerZona(e.target.checked)} />Mostrar zona de Author</label>
        <span className={`estado ${estado.estado}`} role="status">
          {estado.estado === 'cargando' ? 'Probando la vista…' : estado.estado === 'listo' ? 'Lista para Author'
            : estado.estado === 'sin_respuesta' ? 'La vista previa no respondió' : 'Hay que corregir el recurso'}
        </span>
      </div>
      <div ref={caja} className="vista-caja" style={{ height: LIENZO.h * escala }}>
        <div className="vista-lienzo" style={{ width: LIENZO.w, height: LIENZO.h, transform: `scale(${escala})` }}>
          {url && (
            <iframe ref={marco} key={url} src={url} title="Vista previa del recurso" sandbox={AUTHOR_SANDBOX}
              referrerPolicy="no-referrer" width={LIENZO.w} height={LIENZO.h} />
          )}
          {verZona && <div className="zona" style={{ width: ZONA_RESERVADA.w, height: ZONA_RESERVADA.h }} aria-hidden="true">Zona de Author</div>}
        </div>
      </div>
      {(estado.errores.length > 0 || estado.zonaOcupada.length > 0) && (
        <ul className="err lista-err" role="alert">
          {estado.errores.map((e, i) => <li key={`e${i}`}>{e}</li>)}
          {estado.zonaOcupada.map((z, i) => (
            <li key={`z${i}`}>«{z}» está en la zona reservada de Author (abajo a la derecha). Muévelo para poder enviar.</li>
          ))}
        </ul>
      )}
    </div>
  );
}
