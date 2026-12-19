import { useEffect, useRef, useState } from 'react';
import { MAX_DESCRIPCION_IA } from '../shared/api';
import { AVISO_IA } from './ConfigurarIA';

export const GENERANDO = 'Generando… puede tardar 1 a 3 minutos.';

type Props = {
  titulo: string;
  /** Sin clave: el panel se ve desactivado con un enlace a Configurar IA. */
  configurada: boolean;
  onConfigurar: () => void;
  /** Otro trabajo en curso: no se puede generar (sí cancelar lo propio). */
  disabled?: boolean;
  motivo?: string | null;
  /** Resuelve al terminar (bien o mal); el aviso de error lo muestra quien llama. */
  onGenerar: (descripcion: string, signal: AbortSignal) => Promise<boolean>;
};

/** Panel «Pedir cambios a la IA»: descripción, «Generar» y, mientras genera, «Cancelar». */
export function PedirIA({ titulo, configurada, onConfigurar, disabled, motivo, onGenerar }: Props) {
  const [descripcion, setDescripcion] = useState('');
  const [ctl, setCtl] = useState<AbortController | null>(null);
  const vivo = useRef(true);
  const enCurso = useRef<AbortController | null>(null);
  // Al desmontar (cambiar de recurso) se cancela lo que esté en curso.
  useEffect(() => {
    vivo.current = true;
    return () => { vivo.current = false; enCurso.current?.abort(); };
  }, []);

  async function generar() {
    const c = new AbortController();
    enCurso.current = c;
    setCtl(c);
    const ok = await onGenerar(descripcion.trim(), c.signal);
    enCurso.current = null;
    if (!vivo.current) return;
    setCtl(null);
    if (ok) setDescripcion('');
  }

  const generando = ctl !== null;
  const apagado = !configurada || (disabled && !generando);
  return (
    <section className="pedir-ia" aria-labelledby="pedir-ia-t">
      <h3 id="pedir-ia-t">{titulo}</h3>
      {!configurada && (
        <p className="muted">Configura tu clave de Anthropic para usar la IA. <button type="button" className="link" onClick={onConfigurar}>Configurar IA</button></p>
      )}
      <textarea aria-labelledby="pedir-ia-t" rows={3} maxLength={MAX_DESCRIPCION_IA} value={descripcion} disabled={apagado || generando}
        placeholder="Ejemplo: agrega un botón para reiniciar y usa letra más grande." onChange={(e) => setDescripcion(e.target.value)} />
      <div className="actions">
        {generando ? (
          <>
            <span className="muted" role="status">{GENERANDO}</span>
            <button type="button" onClick={() => ctl.abort()}>Cancelar</button>
          </>
        ) : (
          <button type="button" className="primary" disabled={apagado || !descripcion.trim()} onClick={() => void generar()}>Generar</button>
        )}
        <small className="muted">{descripcion.length}/{MAX_DESCRIPCION_IA}</small>
      </div>
      {motivo && !generando && <p className="muted">{motivo}</p>}
      <p className="aviso">{AVISO_IA}</p>
    </section>
  );
}
