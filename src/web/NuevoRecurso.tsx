import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MAX_DESCRIPCION_IA, type ProyectoDto } from '../shared/api';
import { PACKAGE_CSP } from '../shared/package';
import { PLANTILLAS } from '../shared/templates';
import { api, describe, type TipoHtml } from './api';
import { AVISO_IA } from './ConfigurarIA';
import { GENERANDO } from './PedirIA';

const SAMPLE = 'flowchart TD\n  A[Idea] --> B{¿Clara?}\n  B -- Sí --> C[Recurso]\n  B -- No --> A\n';
const CODIGO_BASE = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${PACKAGE_CSP}">
<title>Mi recurso</title>
<style>
body { margin: 0; padding: 24px 32px 80px; font: 18px/1.45 system-ui, sans-serif; }
button { min-height: 44px; min-width: 44px; }
</style>
</head>
<body>
<h1>Mi recurso</h1>
</body>
</html>
`;

type Forma = 'diagrama' | 'pendulo' | 'preguntas' | 'codigo' | 'ia';
const FORMAS: { id: Forma; nombre: string; detalle: string }[] = [
  { id: 'diagrama', nombre: 'Diagrama', detalle: 'Mermaid: flujos, procesos y relaciones.' },
  { id: 'pendulo', nombre: PLANTILLAS.pendulo!.nombre, detalle: 'Simulación con largo y gravedad ajustables.' },
  { id: 'preguntas', nombre: PLANTILLAS.preguntas!.nombre, detalle: 'Una pregunta a la vez, con puntaje al final.' },
  { id: 'codigo', nombre: 'Código HTML', detalle: 'En blanco o pegando tu propio HTML.' },
  { id: 'ia', nombre: 'Pedírselo a la IA', detalle: 'Describe el recurso y Claude escribe el HTML.' },
];

/** «Péndulo simple» → «pendulo-simple» (sugerencia; el docente puede cambiarlo). */
export const slugify = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');

type Props = { onCreado: (p: ProyectoDto) => void; onClose: () => void; iaConfigurada: boolean; onConfigurarIA: () => void };

/** «Nuevo recurso»: elegir cómo crear (diagrama, plantilla o código), con título e identificador. */
export function NuevoRecurso({ onCreado, onClose, iaConfigurada, onConfigurarIA }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [forma, setForma] = useState<Forma>('diagrama');
  const [titulo, setTitulo] = useState('');
  const [ident, setIdent] = useState('');
  const [identTocado, setIdentTocado] = useState(false);
  const [tipo, setTipo] = useState<TipoHtml>('interactivo');
  const [codigo, setCodigo] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [descripcion, setDescripcion] = useState('');
  const ctl = useRef<AbortController | null>(null);

  useEffect(() => { ref.current?.showModal(); }, []);
  // Cerrar el diálogo a mitad de una generación la cancela (el servidor aborta la llamada y no guarda nada).
  useEffect(() => () => ctl.current?.abort(), []);

  async function crear(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      let p: ProyectoDto;
      if (forma === 'diagrama') p = await api.crear(ident, titulo, SAMPLE);
      else if (forma === 'codigo') p = await api.crearCodigo(ident, titulo, tipo, codigo.trim() ? codigo : CODIGO_BASE);
      else if (forma === 'ia') {
        ctl.current = new AbortController();
        p = (await api.iaCrear(ident, titulo, tipo, descripcion.trim(), ctl.current.signal)).proyecto;
      }
      else p = await api.crearDesdePlantilla(ident, titulo, forma, { ...PLANTILLAS[forma]!.defecto, titulo });
      onCreado(p);
      ref.current?.close();
    } catch (x) { setErr(describe(x)); } finally { ctl.current = null; setBusy(false); }
  }

  return (
    <dialog ref={ref} className="dlg" aria-labelledby="nuevo-titulo" onClose={onClose}>
      <h2 id="nuevo-titulo">Nuevo recurso</h2>
      <form className="grid" onSubmit={(e) => void crear(e)}>
        <fieldset className="tarjetas">
          <legend>¿Cómo quieres crearlo?</legend>
          {FORMAS.map((f) => (
            <label key={f.id} className={`tarjeta${forma === f.id ? ' on' : ''}${f.id === 'ia' && !iaConfigurada ? ' off' : ''}`}>
              <input type="radio" name="forma" value={f.id} checked={forma === f.id} onChange={() => setForma(f.id)}
                disabled={busy || (f.id === 'ia' && !iaConfigurada)} />
              <strong>{f.nombre}</strong><span className="muted">{f.detalle}</span>
            </label>
          ))}
        </fieldset>
        {!iaConfigurada && (
          <p className="muted">Para pedírselo a la IA, configura tu clave de Anthropic. <button type="button" className="link" onClick={onConfigurarIA} disabled={busy}>Configurar IA</button></p>
        )}
        <label>Título
          <input value={titulo} required disabled={busy} maxLength={forma === 'pendulo' || forma === 'preguntas' ? 80 : 160}
            onChange={(e) => { setTitulo(e.target.value); if (!identTocado) setIdent(slugify(e.target.value)); }} />
        </label>
        <label>Identificador
          <input value={ident} required disabled={busy} pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={60} spellCheck={false}
            title="Solo minúsculas, números y guiones." onChange={(e) => { setIdent(e.target.value); setIdentTocado(true); }} />
        </label>
        {(forma === 'codigo' || forma === 'ia') && (
          <label>Tipo
            <select value={tipo} disabled={busy} onChange={(e) => setTipo(e.target.value as TipoHtml)}>
              <option value="interactivo">Interactivo</option>
              <option value="simulacion">Simulación</option>
            </select>
          </label>
        )}
        {forma === 'codigo' && (
          <label>HTML (opcional; si lo dejas vacío empiezas con una página en blanco)
            <textarea value={codigo} onChange={(e) => setCodigo(e.target.value)} rows={6} spellCheck={false} className="mono" />
          </label>
        )}
        {forma === 'ia' && (
          <>
            <label>¿Qué recurso quieres?
              <textarea value={descripcion} required maxLength={MAX_DESCRIPCION_IA} rows={5} disabled={busy}
                placeholder="Ejemplo: un juego de arrastrar conceptos al ciclo del agua." onChange={(e) => setDescripcion(e.target.value)} />
            </label>
            <p className="aviso">{AVISO_IA}</p>
          </>
        )}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="actions">
          <button className="primary" disabled={busy || (forma === 'ia' && !iaConfigurada)}>
            {busy ? (forma === 'ia' ? GENERANDO : 'Creando…') : forma === 'ia' ? 'Generar' : 'Crear'}
          </button>
          {busy && forma === 'ia'
            ? <button type="button" onClick={() => ctl.current?.abort()}>Cancelar</button>
            : <button type="button" onClick={() => ref.current?.close()} disabled={busy}>Cancelar</button>}
        </div>
      </form>
    </dialog>
  );
}
