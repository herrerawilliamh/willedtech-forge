import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProyectoDetalleDto, ProyectoDto, TipoDto, VersionDto } from '../shared/api';
import { getPlantilla } from '../shared/templates';
import { api, describe, toBase64 } from './api';
import { ConfigurarIA } from './ConfigurarIA';
import { Editor } from './Editor';
import { Logo, Pictograma } from './marca';
import { EnviarACurso, type Preparado } from './EnviarACurso';
import type { EstadoVista } from './estadoVista';
import { FormularioPlantilla } from './FormularioPlantilla';
import { NuevoRecurso } from './NuevoRecurso';
import { PedirIA } from './PedirIA';
import { Runtime, type RuntimeHandle } from './Runtime';
import { useTheme, type ThemePref } from './theme';
import { VistaHtml } from './VistaHtml';

const TIPO_NOMBRE: Record<TipoDto, string> = { diagrama: 'Diagrama', interactivo: 'Interactivo', simulacion: 'Simulación' };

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

type IaProps = { iaConfigurada: boolean; onConfigurarIA: () => void };
const CONFIRMAR_CODIGO = 'Vas a editar este recurso como código HTML. Después no podrás volver al formulario.';

function Workspace({ runOrigin, theme, iaConfigurada, onConfigurarIA }: { runOrigin: string; theme: 'light' | 'dark' } & IaProps) {
  const [list, setList] = useState<ProyectoDto[] | null>(null);
  const [actual, setActual] = useState<ProyectoDetalleDto | null>(null);
  const [source, setSource] = useState('');
  const [valores, setValores] = useState<Record<string, unknown>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [renderErr, setRenderErr] = useState<string | null>(null);
  const [vista, setVista] = useState<EstadoVista | null>(null);
  const [busy, setBusy] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [creando, setCreando] = useState(false);
  const rt = useRef<RuntimeHandle>(null);

  const origen = actual?.ultima.origen;
  const plantilla = origen?.forma === 'plantilla' ? getPlantilla(origen.plantilla) : undefined;
  const esHtml = !!actual && actual.proyecto.tipo !== 'diagrama';
  const dirty = !!actual && (origen?.forma === 'plantilla'
    ? JSON.stringify(valores) !== JSON.stringify(origen.valores)
    : source !== actual.ultima.fuente);

  const run = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true); setMsg(null);
    try { await fn(); } catch (e) { setMsg(describe(e)); } finally { setBusy(false); }
  }, []);

  const mostrar = useCallback((d: ProyectoDetalleDto) => {
    setActual(d); setSource(d.ultima.fuente); setVista(null); setRenderErr(null);
    setValores(d.ultima.origen.forma === 'plantilla' ? (d.ultima.origen.valores as Record<string, unknown>) : {});
  }, []);

  const open = useCallback((id: string) => run(async () => {
    mostrar(await api.proyecto(id));
    history.replaceState(null, '', `/proyecto/${encodeURIComponent(id)}`);
  }), [run, mostrar]);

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

  const creado = (p: ProyectoDto) => {
    setList((l) => [...(l ?? []), p].sort((a, b) => a.id.localeCompare(b.id)));
    void open(p.id);
  };

  function aplicar(v: VersionDto): ProyectoDetalleDto {
    if (!actual) throw new Error('Elige un recurso.');
    const d = { proyecto: { ...actual.proyecto, version: Math.max(actual.proyecto.version, v.n) }, ultima: v };
    mostrar(d);
    setList((l) => l?.map((p) => (p.id === d.proyecto.id ? d.proyecto : p)) ?? l);
    return d;
  }

  /** Guarda si hay cambios (según la forma del recurso) y devuelve el detalle vigente. */
  async function guardarSiHaceFalta(): Promise<ProyectoDetalleDto> {
    if (!actual || !origen) throw new Error('Elige un recurso.');
    if (!dirty) return actual;
    const id = actual.proyecto.id;
    if (origen.forma === 'plantilla') return aplicar(await api.guardarPlantilla(id, origen.plantilla, valores));
    if (origen.forma === 'codigo') return aplicar(await api.guardarCodigo(id, source));
    return aplicar(await api.guardar(id, source));
  }
  const guardar = () => run(async () => {
    const antes = actual?.ultima.n;
    const d = await guardarSiHaceFalta();
    setMsg(d.ultima.n === antes ? 'Sin cambios que guardar.' : `Guardado como versión ${d.ultima.n}.`);
  });

  const pasarACodigo = () => {
    if (!actual || !window.confirm(CONFIRMAR_CODIGO)) return;
    void run(async () => {
      const d = await guardarSiHaceFalta();
      const v = aplicar(await api.guardarCodigo(d.proyecto.id, d.ultima.fuente, true));
      setMsg(`Ahora es código (versión ${v.ultima.n}).`);
    });
  };

  /** Pide cambios a la IA sobre la versión guardada; en una plantilla, con la misma confirmación que «Pasar a código». */
  async function pedirCambios(descripcion: string, signal: AbortSignal): Promise<boolean> {
    if (!actual) return false;
    const deCodigo = origen?.forma === 'plantilla';
    if (deCodigo && !window.confirm(`${CONFIRMAR_CODIGO}\n\nLa IA guardará el resultado como una versión nueva.`)) return false;
    let ok = false;
    await run(async () => {
      const { notas, ...v } = await api.iaCambios(actual.proyecto.id, descripcion, signal, deCodigo);
      const d = aplicar(v);
      setMsg(`La IA guardó la versión ${d.ultima.n}. Revísala en la vista previa.${notas ? ` ${notas}` : ''}`);
      ok = true;
    });
    return ok;
  }

  const borrar = () => run(async () => {
    if (!actual) return;
    const { id, titulo: t } = actual.proyecto;
    if (!confirm(`¿Borrar «${t}» de la biblioteca?\n\nQueda en la carpeta .papelera de la biblioteca por si lo necesitas. Las copias ya enviadas a cursos no se tocan.`)) return;
    await api.borrar(id);
    setActual(null); setSource(''); setVista(null);
    setList((l) => l?.filter((p) => p.id !== id) ?? l);
    history.replaceState(null, '', '/');
    setMsg(`«${t}» se movió a la papelera.`);
  });


  /** Para enviar: diagrama → se guarda y se dibujan las dos imágenes; HTML → la versión guardada que pasó la vista. */
  async function prepare(): Promise<Preparado> {
    if (esHtml) {
      if (!actual) throw new Error('Elige un recurso.');
      return { version: actual.ultima.n };
    }
    if (!rt.current) throw new Error('El motor de dibujo no está listo.');
    const d = await guardarSiHaceFalta();
    const [claro, oscuro] = await Promise.all([rt.current.png(d.ultima.fuente, 'light'), rt.current.png(d.ultima.fuente, 'dark')]);
    return { version: d.ultima.n, claro: toBase64(claro), oscuro: toBase64(oscuro) };
  }

  // HTML: solo se envía lo guardado y con la vista en `listo` (sin errores, sin controles en la zona de Author).
  const puedeEnviar = esHtml ? !dirty && vista?.estado === 'listo' : !renderErr;
  const motivo = !esHtml || puedeEnviar ? null
    : dirty ? 'Guarda los cambios para probarlos en la vista antes de enviar.'
    : vista?.estado === 'cargando' || !vista ? 'Esperando la vista previa…'
    : 'Corrige lo que señala la vista previa para poder enviar.';

  return (
    <div className="ws">
      <aside className="side">
        <h2>Biblioteca</h2>
        <button className="primary" onClick={() => setCreando(true)} disabled={busy}>Nuevo recurso</button>
        <ul className="list">
          {list?.map((p) => (
            <li key={p.id}>
              <button className={actual?.proyecto.id === p.id ? 'item on' : 'item'} aria-current={actual?.proyecto.id === p.id ? 'true' : undefined}
                onClick={() => void open(p.id)} disabled={busy}><Pictograma tipo={p.tipo} /><span>{p.titulo}<small>{p.id} · {TIPO_NOMBRE[p.tipo]} · v{p.version}</small></span></button>
            </li>
          ))}
          {list === null && !msg && <li className="muted">Cargando…</li>}
          {list?.length === 0 && <li className="muted">Aún no hay recursos.</li>}
        </ul>
      </aside>
      <section className="main">
        {msg && <p className="note" role="status">{msg}</p>}
        {!actual ? <p className="muted">Elige o crea un recurso.</p> : (
          <>
            <header className="bar">
              <h2>{actual.proyecto.titulo} <small>{TIPO_NOMBRE[actual.proyecto.tipo]} · v{actual.ultima.n}{dirty ? ' · cambios sin guardar' : ''}</small></h2>
              <div className="actions">
                <button onClick={() => void guardar()} disabled={busy}>Guardar</button>
                {origen?.forma === 'plantilla' && <button onClick={pasarACodigo} disabled={busy}>Pasar a código</button>}
                <button className="primary" onClick={() => setEnviando(true)} disabled={busy || !puedeEnviar}>Enviar a un curso</button>
                <button className="danger" onClick={() => void borrar()} disabled={busy}>Borrar</button>
              </div>
            </header>
            {motivo && <p className="muted">{motivo}</p>}
            {esHtml && (
              <PedirIA titulo="Pedir cambios a la IA" configurada={iaConfigurada} onConfigurar={onConfigurarIA}
                disabled={busy || dirty} motivo={dirty ? 'Guarda los cambios antes de pedir cambios a la IA.' : null}
                onGenerar={pedirCambios} key={actual.proyecto.id} />
            )}
            <div className="split">
              {origen?.forma === 'plantilla' ? (
                plantilla ? <FormularioPlantilla plantilla={plantilla} valores={valores} onChange={setValores} disabled={busy} />
                  : <p className="err">Esta versión de Forge no conoce la plantilla «{origen.plantilla}».</p>
              ) : (
                <Editor key={actual.proyecto.id} value={source} onChange={setSource} label={esHtml ? 'Código HTML' : 'Código Mermaid'} />
              )}
              <div className="pv">
                {esHtml ? <VistaHtml html={actual.ultima.fuente} onEstado={setVista} /> : (
                  <>
                    <Runtime ref={rt} runOrigin={runOrigin} source={source} theme={theme} onError={setRenderErr} />
                    {renderErr && <p className="err" role="alert">{renderErr}</p>}
                  </>
                )}
              </div>
            </div>
            {enviando && (
              <EnviarACurso id={actual.proyecto.id} titulo={actual.proyecto.titulo} prepare={prepare} onClose={() => setEnviando(false)} />
            )}
          </>
        )}
        {creando && <NuevoRecurso onCreado={creado} onClose={() => setCreando(false)} iaConfigurada={iaConfigurada} onConfigurarIA={onConfigurarIA} />}
      </section>
    </div>
  );
}

export function App() {
  const { pref, setPref, effective } = useTheme();
  const [runOrigin, setRunOrigin] = useState<string | null | undefined>(undefined);
  const [ia, setIa] = useState(false);
  const [configIA, setConfigIA] = useState(false);
  useEffect(() => { api.meta().then((m) => setRunOrigin(m.runOrigin), () => setRunOrigin(null)); }, []);
  useEffect(() => { api.iaEstado().then((e) => setIa(e.configurada), () => setIa(false)); }, []);
  return (
    <>
      <header className="top">
        <a className="brand" href="/" aria-label="WillEdTech Forge, inicio"><Logo /></a>
        <div className="tools">
          <button type="button" className={ia ? 'ia on' : 'ia'} onClick={() => setConfigIA(true)} aria-label={ia ? 'IA configurada' : 'Configurar IA'}>IA</button>
          <ThemeSwitch pref={pref} setPref={setPref} />
        </div>
      </header>
      <main id="contenido">
        {runOrigin === undefined ? <p className="muted">Cargando…</p>
          : runOrigin ? <Workspace runOrigin={runOrigin} theme={effective} iaConfigurada={ia} onConfigurarIA={() => setConfigIA(true)} />
          : <p className="err" role="alert">Forge no responde. Revisa que su icono siga en la bandeja o vuelve a abrir «Iniciar Forge».</p>}
      </main>
      {configIA && <ConfigurarIA configurada={ia} onCambio={setIa} onClose={() => setConfigIA(false)} />}
    </>
  );
}
