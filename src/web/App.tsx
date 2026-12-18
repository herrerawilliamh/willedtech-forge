import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { ProyectoDetalleDto, ProyectoDto } from '../shared/api';
import { api, describe, toBase64 } from './api';
import { Editor } from './Editor';
import { Logo, Pictograma } from './marca';
import { EnviarACurso, type Preparado } from './EnviarACurso';
import { Runtime, type RuntimeHandle } from './Runtime';
import { useTheme, type ThemePref } from './theme';

const SAMPLE = 'flowchart TD\n  A[Idea] --> B{¿Clara?}\n  B -- Sí --> C[Recurso]\n  B -- No --> A\n';

/** «Péndulo simple» → «pendulo-simple» (sugerencia; el docente puede cambiarlo). */
const slugify = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');

function ThemeSwitch({ pref, setPref }: { pref: ThemePref; setPref: (p: ThemePref) => void }) {
  const opts: [ThemePref, string][] = [['light', 'Claro'], ['dark', 'Oscuro'], ['system', 'Automático']];
  return (
    <fieldset className="seg" aria-label="Tema">
      {opts.map(([v, l]) => (
        <label key={v} className={pref === v ? 'on' : ''}>
          <input type="radio" name="theme" value={v} checked={pref === v} onChange={() => setPref(v)} />{l}
        </label>
      ))}
    </fieldset>
  );
}

function Workspace({ runOrigin, theme }: { runOrigin: string; theme: 'light' | 'dark' }) {
  const [list, setList] = useState<ProyectoDto[] | null>(null);
  const [actual, setActual] = useState<ProyectoDetalleDto | null>(null);
  const [source, setSource] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [renderErr, setRenderErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [titulo, setTitulo] = useState('');
  const [ident, setIdent] = useState('');
  const [identTocado, setIdentTocado] = useState(false);
  const rt = useRef<RuntimeHandle>(null);
  const dirty = !!actual && source !== actual.ultima.fuente;

  const run = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true); setMsg(null);
    try { await fn(); } catch (e) { setMsg(describe(e)); } finally { setBusy(false); }
  }, []);

  const open = useCallback((id: string) => run(async () => {
    const d = await api.proyecto(id);
    setActual(d); setSource(d.ultima.fuente);
    history.replaceState(null, '', `/proyecto/${encodeURIComponent(id)}`);
  }), [run]);

  // Las cargas iniciales actualizan el estado solo en callbacks asíncronos (react-hooks/set-state-in-effect).
  useEffect(() => {
    let alive = true;
    api.proyectos().then(({ proyectos }) => {
      if (!alive) return;
      setList(proyectos);
      const m = /^\/proyecto\/([a-z0-9-]+)$/.exec(location.pathname);
      if (m && proyectos.some((p) => p.id === m[1])) void open(m[1]!);
    }, (e: unknown) => { if (alive) setMsg(describe(e)); });
    return () => { alive = false; };
  }, [open]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function nuevo(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await run(async () => {
      const p = await api.crear(ident, titulo, SAMPLE);
      setList((l) => [...(l ?? []), p].sort((a, b) => a.id.localeCompare(b.id)));
      setTitulo(''); setIdent(''); setIdentTocado(false);
      const d = await api.proyecto(p.id);
      setActual(d); setSource(d.ultima.fuente);
      history.replaceState(null, '', `/proyecto/${encodeURIComponent(p.id)}`);
    });
  }

  /** Guarda si hay cambios y devuelve el detalle vigente. */
  async function guardarSiHaceFalta(): Promise<ProyectoDetalleDto> {
    if (!actual) throw new Error('Elige un diagrama.');
    if (source === actual.ultima.fuente) return actual;
    const v = await api.guardar(actual.proyecto.id, source);
    const d = { proyecto: { ...actual.proyecto, version: Math.max(actual.proyecto.version, v.n) }, ultima: v };
    setActual(d);
    setList((l) => l?.map((p) => (p.id === d.proyecto.id ? d.proyecto : p)) ?? l);
    return d;
  }
  const guardar = () => run(async () => {
    const antes = actual?.ultima.n;
    const d = await guardarSiHaceFalta();
    setMsg(d.ultima.n === antes ? 'Sin cambios que guardar.' : `Guardado como versión ${d.ultima.n}.`);
  });

  const borrar = () => run(async () => {
    if (!actual) return;
    const { id, titulo: t } = actual.proyecto;
    if (!confirm(`¿Borrar «${t}» de la biblioteca?\n\nQueda en la carpeta .papelera de la biblioteca por si lo necesitas. Las copias ya enviadas a cursos no se tocan.`)) return;
    await api.borrar(id);
    setActual(null); setSource('');
    setList((l) => l?.filter((p) => p.id !== id) ?? l);
    history.replaceState(null, '', '/');
    setMsg(`«${t}» se movió a la papelera.`);
  });

  /** Para enviar: se guarda primero y se dibujan las dos imágenes de esa misma fuente. */
  async function prepare(): Promise<Preparado> {
    if (!rt.current) throw new Error('El motor de dibujo no está listo.');
    const d = await guardarSiHaceFalta();
    const [claro, oscuro] = await Promise.all([rt.current.png(d.ultima.fuente, 'light'), rt.current.png(d.ultima.fuente, 'dark')]);
    return { version: d.ultima.n, claro: toBase64(claro), oscuro: toBase64(oscuro) };
  }

  return (
    <div className="ws">
      <aside className="side">
        <h2>Biblioteca</h2>
        <ul className="list">
          {list?.map((p) => (
            <li key={p.id}>
              <button className={actual?.proyecto.id === p.id ? 'item on' : 'item'} aria-current={actual?.proyecto.id === p.id ? 'true' : undefined}
                onClick={() => void open(p.id)} disabled={busy}><Pictograma tipo={p.tipo} /><span>{p.titulo}<small>{p.id} · v{p.version}</small></span></button>
            </li>
          ))}
          {list === null && !msg && <li className="muted">Cargando…</li>}
          {list?.length === 0 && <li className="muted">Aún no hay diagramas.</li>}
        </ul>
        <form className="mini" onSubmit={(e) => void nuevo(e)}>
          <h3>Nuevo diagrama</h3>
          <label>Título
            <input value={titulo} required maxLength={160}
              onChange={(e) => { setTitulo(e.target.value); if (!identTocado) setIdent(slugify(e.target.value)); }} />
          </label>
          <label>Identificador
            <input value={ident} required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={60} spellCheck={false}
              title="Solo minúsculas, números y guiones." onChange={(e) => { setIdent(e.target.value); setIdentTocado(true); }} />
          </label>
          <button disabled={busy}>Crear diagrama</button>
        </form>
      </aside>
      <section className="main">
        {msg && <p className="note" role="status">{msg}</p>}
        {!actual ? <p className="muted">Elige o crea un diagrama.</p> : (
          <>
            <header className="bar">
              <h2>{actual.proyecto.titulo} <small>v{actual.ultima.n}{dirty ? ' · cambios sin guardar' : ''}</small></h2>
              <div className="actions">
                <button onClick={() => void guardar()} disabled={busy}>Guardar</button>
                <button className="primary" onClick={() => setEnviando(true)} disabled={busy || !!renderErr}>Enviar a un curso</button>
                <button className="danger" onClick={() => void borrar()} disabled={busy}>Borrar</button>
              </div>
            </header>
            <div className="split">
              <Editor value={source} onChange={setSource} label="Código Mermaid" />
              <div className="pv">
                <Runtime ref={rt} runOrigin={runOrigin} source={source} theme={theme} onError={setRenderErr} />
                {renderErr && <p className="err" role="alert">{renderErr}</p>}
              </div>
            </div>
            {enviando && (
              <EnviarACurso id={actual.proyecto.id} titulo={actual.proyecto.titulo} prepare={prepare} onClose={() => setEnviando(false)} />
            )}
          </>
        )}
      </section>
    </div>
  );
}

export function App() {
  const { pref, setPref, effective } = useTheme();
  const [runOrigin, setRunOrigin] = useState<string | null | undefined>(undefined);
  useEffect(() => { api.meta().then((m) => setRunOrigin(m.runOrigin), () => setRunOrigin(null)); }, []);
  return (
    <>
      <header className="top">
        <a className="brand" href="/" aria-label="WillEdTech Forge, inicio"><Logo /></a>
        <div className="tools"><ThemeSwitch pref={pref} setPref={setPref} /></div>
      </header>
      <main id="contenido">
        {runOrigin === undefined ? <p className="muted">Cargando…</p>
          : runOrigin ? <Workspace runOrigin={runOrigin} theme={effective} />
          : <p className="err" role="alert">Forge no responde. Revisa que su icono siga en la bandeja o vuelve a abrir «Iniciar Forge».</p>}
      </main>
    </>
  );
}
