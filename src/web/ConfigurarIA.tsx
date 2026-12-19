import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, describe } from './api';

type Props = { configurada: boolean; onCambio: (configurada: boolean) => void; onClose: () => void };

export const AVISO_IA = 'Tu descripción y el código del recurso se envían a Anthropic para generar el resultado. No escribas datos de estudiantes.';

/**
 * «Configurar IA»: guarda o quita la clave de Anthropic del docente. La clave va al servidor local, que la guarda
 * en el almacén de credenciales de Windows; la interfaz nunca la vuelve a ver (el campo se vacía al guardar).
 */
export function ConfigurarIA({ configurada, onCambio, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [clave, setClave] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { ref.current?.showModal(); }, []);

  async function hacer(fn: () => Promise<void>) {
    setBusy(true); setErr(null); setMsg(null);
    try { await fn(); } catch (e) { setErr(describe(e)); } finally { setBusy(false); }
  }
  const guardar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void hacer(async () => {
      await api.iaGuardarClave(clave.trim());
      setClave('');
      onCambio(true);
      setMsg('Clave guardada en el almacén de credenciales de Windows.');
    });
  };
  const quitar = () => void hacer(async () => {
    await api.iaBorrarClave();
    onCambio(false);
    setMsg('Clave quitada. El modo IA queda desactivado.');
  });

  return (
    <dialog ref={ref} className="dlg" aria-labelledby="ia-titulo" onClose={onClose}>
      <h2 id="ia-titulo">Configurar IA</h2>
      <p className={configurada ? 'ok' : 'muted'} role="status">
        {configurada ? 'La IA está configurada con tu clave de Anthropic.' : 'La IA no está configurada.'}
      </p>
      <form className="grid" onSubmit={guardar}>
        <label>{configurada ? 'Reemplazar la clave de Anthropic' : 'Clave de Anthropic'}
          <input type="password" autoComplete="off" spellCheck={false} value={clave} required
            pattern="sk-ant-[A-Za-z0-9_\-]{20,200}" title="Empieza por sk-ant-" placeholder="sk-ant-…"
            onChange={(e) => setClave(e.target.value)} />
        </label>
        <p className="muted">
          ¿No tienes una? Créala en <a href="https://platform.claude.com/" target="_blank" rel="noopener noreferrer">platform.claude.com</a>.
          El uso se cobra a tu cuenta de Anthropic.
        </p>
        <p className="aviso">{AVISO_IA}</p>
        {msg && <p className="note" role="status">{msg}</p>}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="actions">
          <button className="primary" disabled={busy || !clave.trim()}>Guardar</button>
          {configurada && <button type="button" className="danger" onClick={quitar} disabled={busy}>Quitar clave</button>}
          <button type="button" onClick={() => ref.current?.close()} disabled={busy}>Cerrar</button>
        </div>
      </form>
    </dialog>
  );
}
