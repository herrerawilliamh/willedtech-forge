import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { CursosDto, ExportacionDto } from '../shared/api';
import { api, describe } from './api';

/** Lo que hay que mandar además del curso: la versión guardada y, si es un diagrama, sus dos imágenes. Un recurso HTML no lleva PNG. */
export type Preparado = { version: number; claro?: string; oscuro?: string };
type Props = { id: string; titulo: string; prepare: () => Promise<Preparado>; onClose: () => void };

export function EnviarACurso({ id, titulo, prepare, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [cursos, setCursos] = useState<CursosDto | null>(null);
  const [curso, setCurso] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hecho, setHecho] = useState<ExportacionDto | null>(null);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
    let alive = true;
    api.cursos().then((c) => {
      if (!alive) return;
      setCursos(c);
      const primero = c.recientes[0] ?? c.encontrados[0]?.ruta;
      if (primero) setCurso((v) => v || primero);
    }, (e: unknown) => { if (alive) setErr(describe(e)); });
    return () => { alive = false; };
  }, []);

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const p = await prepare();
      setHecho(await api.exportar(id, { curso: curso.trim(), descripcion, ...p }));
    } catch (x) { setErr(describe(x)); } finally { setBusy(false); }
  }
  async function copiar() {
    if (!hecho) return;
    try { await navigator.clipboard.writeText(hecho.linea); setCopiado(true); } catch { setErr('No se pudo copiar. Selecciona la línea y cópiala a mano.'); }
  }

  const opciones = cursos ? [
    ...cursos.recientes.map((r) => ({ ruta: r, etiqueta: `${r} (reciente)` })),
    ...cursos.encontrados.filter((c) => !cursos.recientes.includes(c.ruta)).map((c) => ({ ruta: c.ruta, etiqueta: `${c.nombre} — ${c.ruta}` })),
  ] : [];

  return (
    <dialog ref={ref} className="dlg" aria-labelledby="enviar-titulo" onClose={onClose}>
      <h2 id="enviar-titulo">Enviar «{titulo}» a un curso</h2>
      {hecho ? (
        <div className="grid">
          <p className="note" role="status">Listo: versión {hecho.version} en <code>{hecho.carpeta}</code>.</p>
          {hecho.respaldo && <p className="muted">La versión anterior quedó en <code>{hecho.respaldo}</code>.</p>}
          <p>Pégala en la semana de Author donde quieras la diapositiva.</p>
          <code className="linea">{hecho.linea}</code>
          {err && <p className="err" role="alert">{err}</p>}
          <div className="actions">
            <button type="button" className="primary" onClick={() => void copiar()}>{copiado ? 'Copiada' : 'Copiar'}</button>
            <button type="button" onClick={() => ref.current?.close()}>Cerrar</button>
          </div>
        </div>
      ) : (
        <form className="grid" onSubmit={(e) => void enviar(e)}>
          {opciones.length > 0 && (
            <label>Curso
              <select value={opciones.some((o) => o.ruta === curso) ? curso : ''} onChange={(e) => setCurso(e.target.value)}>
                <option value="">Otra carpeta (pégala abajo)</option>
                {opciones.map((o) => <option key={o.ruta} value={o.ruta}>{o.etiqueta}</option>)}
              </select>
            </label>
          )}
          <label>Carpeta del curso de Author
            <input value={curso} onChange={(e) => setCurso(e.target.value)} required maxLength={1000}
              placeholder="D:\OpenClass\Cursos\mi-curso" spellCheck={false} />
          </label>
          <label>Descripción para lectores de pantalla
            <textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} required maxLength={1000} rows={3} />
          </label>
          {err && <p className="err" role="alert">{err}</p>}
          <div className="actions">
            <button className="primary" disabled={busy || !curso.trim() || !descripcion.trim()}>{busy ? 'Enviando…' : 'Enviar'}</button>
            <button type="button" onClick={() => ref.current?.close()} disabled={busy}>Cancelar</button>
          </div>
        </form>
      )}
    </dialog>
  );
}
