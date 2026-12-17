import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { ResourceDetailDto, ResourceDto, TenantDto } from '../shared/api';
import { api, describe, toBase64, type Me } from './api';
import { Editor } from './Editor';
import { Runtime, type RuntimeHandle } from './Runtime';
import { useTheme, type ThemePref } from './theme';

const SAMPLE = 'flowchart TD\n  A[Idea] --> B{¿Clara?}\n  B -- Sí --> C[Recurso]\n  B -- No --> A\n';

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

function Auth({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email')); const password = String(f.get('password'));
    setBusy(true); setErr(null);
    try {
      if (mode === 'up') await api.signUp(email, password, String(f.get('name') || email));
      else await api.signIn(email, password);
      onDone();
    } catch (x) { setErr(describe(x)); } finally { setBusy(false); }
  }
  return (
    <form className="card auth" onSubmit={submit}>
      <h1>{mode === 'in' ? 'Iniciar sesión' : 'Crear cuenta'}</h1>
      {mode === 'up' && <label>Nombre<input name="name" autoComplete="name" maxLength={120} /></label>}
      <label>Correo<input name="email" type="email" required autoComplete="email" /></label>
      <label>Contraseña<input name="password" type="password" required minLength={mode === 'up' ? 12 : 1} maxLength={128} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Enviando…' : mode === 'in' ? 'Entrar' : 'Crear cuenta'}</button>
      <button type="button" className="link" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
        {mode === 'in' ? '¿No tienes cuenta? Crear una' : 'Ya tengo cuenta'}
      </button>
    </form>
  );
}

function Workspace({ runOrigin, theme }: { runOrigin: string; theme: 'light' | 'dark' }) {
  const [tenants, setTenants] = useState<TenantDto[] | null>(null);
  const [tenant, setTenant] = useState<string>('');
  const [list, setList] = useState<ResourceDto[]>([]);
  const [res, setRes] = useState<ResourceDetailDto | null>(null);
  const [source, setSource] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [renderErr, setRenderErr] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rt = useRef<RuntimeHandle>(null);
  const role = tenants?.find((t) => t.id === tenant)?.role;
  const canEdit = role === 'owner' || role === 'editor';

  const run = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true); setMsg(null);
    try { await fn(); } catch (e) { setMsg(describe(e)); } finally { setBusy(false); }
  }, []);

  // Las cargas iniciales actualizan el estado solo en callbacks asíncronos (react-hooks/set-state-in-effect).
  useEffect(() => {
    let alive = true;
    api.tenants().then(({ tenants: ts }) => {
      if (!alive) return;
      setTenants(ts); if (ts[0]) setTenant(ts[0].id);
    }, (e: unknown) => { if (alive) setMsg(describe(e)); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!tenant) return;
    let alive = true;
    api.resources(tenant).then(({ resources }) => {
      if (!alive) return;
      setList(resources); setRes(null);
    }, (e: unknown) => { if (alive) setMsg(describe(e)); });
    return () => { alive = false; };
  }, [tenant]);

  const open = (id: string) => run(async () => { const d = await api.resource(tenant, id); setRes(d); setSource(d.latest.source); setShareUrl(null); });

  async function newTenant(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name'));
    await run(async () => { const t = await api.createTenant(name); setTenants((p) => [...(p ?? []), t]); setTenant(t.id); });
  }
  async function newResource(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = new FormData(e.currentTarget); const form = e.currentTarget;
    await run(async () => {
      const d = await api.createResource(tenant, String(f.get('slug')), String(f.get('title')), SAMPLE);
      setList((p) => [{ id: d.id, slug: d.slug, title: d.title, updatedAt: d.updatedAt }, ...p]);
      setRes(d); setSource(d.latest.source); setShareUrl(null); form.reset();
    });
  }
  const save = () => run(async () => { if (res) { setRes(await api.saveDraft(tenant, res.id, source)); setMsg('Borrador guardado.'); } });
  const publish = (visibility: 'public' | 'unlisted') => run(async () => {
    if (!res || !rt.current) return;
    let d = res;
    if (d.latest.source !== source || d.latest.status === 'published') d = await api.saveDraft(tenant, d.id, source);
    const [light, dark] = await Promise.all([rt.current.png(source, 'light'), rt.current.png(source, 'dark')]);
    const p = await api.publish(tenant, d.id, { version: d.latest.n, visibility, source, light: toBase64(light), dark: toBase64(dark) });
    setShareUrl(p.url); setRes(await api.resource(tenant, d.id)); setMsg('Publicado. Copia el enlace ahora: no se volverá a mostrar.');
  });
  const revoke = () => run(async () => {
    if (!res) return;
    await api.revoke(tenant, res.id); setShareUrl(null); setRes(await api.resource(tenant, res.id)); setMsg('Publicación revocada.');
  });

  if (tenants === null) return msg
    ? <p className="err" role="alert">{msg} <button className="link" onClick={() => location.reload()}>Reintentar</button></p>
    : <p className="muted">Cargando…</p>;
  if (tenants.length === 0) return (
    <form className="card" onSubmit={newTenant}>
      <h2>Crea tu primer espacio</h2>
      <label>Nombre del espacio<input name="name" required maxLength={120} /></label>
      <button className="primary" disabled={busy}>Crear espacio</button>
      {msg && <p className="err" role="alert">{msg}</p>}
    </form>
  );

  return (
    <div className="ws">
      <aside className="side">
        <label>Espacio
          <select value={tenant} onChange={(e) => setTenant(e.target.value)}>
            {tenants.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.role}</option>)}
          </select>
        </label>
        <ul className="list">
          {list.map((r) => (
            <li key={r.id}><button className={res?.id === r.id ? 'item on' : 'item'} onClick={() => void open(r.id)}>{r.title}<small>{r.slug}</small></button></li>
          ))}
          {list.length === 0 && <li className="muted">Aún no hay recursos.</li>}
        </ul>
        {canEdit && (
          <form className="mini" onSubmit={newResource}>
            <input name="title" required maxLength={160} placeholder="Título" aria-label="Título del recurso" />
            <input name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={80} placeholder="identificador-url" aria-label="Identificador" />
            <button disabled={busy}>Nuevo diagrama</button>
          </form>
        )}
      </aside>
      <section className="main">
        {msg && <p className="note" role="status">{msg}</p>}
        {!res ? <p className="muted">Elige o crea un diagrama.</p> : (
          <>
            <header className="bar">
              <h2>{res.title} <small>v{res.latest.n} · {res.latest.status === 'published' ? 'publicada' : 'borrador'}</small></h2>
              {canEdit && (
                <div className="actions">
                  <button onClick={() => void save()} disabled={busy}>Guardar</button>
                  <button className="primary" onClick={() => void publish('unlisted')} disabled={busy || !!renderErr}>Publicar (enlace)</button>
                  <button onClick={() => void publish('public')} disabled={busy || !!renderErr}>Publicar (público)</button>
                  {res.publication && <button className="danger" onClick={() => void revoke()} disabled={busy}>Revocar</button>}
                </div>
              )}
            </header>
            {shareUrl && <p className="share">Enlace: <a href={shareUrl} target="_blank" rel="noreferrer noopener">{shareUrl}</a></p>}
            {res.publication && !shareUrl && <p className="muted">Publicado ({res.publication.visibility === 'public' ? 'público' : 'con enlace'}) el {new Date(res.publication.createdAt).toLocaleString()}.</p>}
            <div className="split">
              <Editor value={source} onChange={setSource} label="Código Mermaid" />
              <div className="pv">
                <Runtime ref={rt} runOrigin={runOrigin} source={source} theme={theme} onError={setRenderErr} />
                {renderErr && <p className="err" role="alert">{renderErr}</p>}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

export function App() {
  const { pref, setPref, effective } = useTheme();
  const [me, setMe] = useState<Me | undefined>(undefined);
  const [runOrigin, setRunOrigin] = useState('');
  const refresh = useCallback(() => { api.session().then(setMe).catch(() => setMe(null)); }, []);
  useEffect(() => { refresh(); api.meta().then((m) => setRunOrigin(m.runOrigin)).catch(() => setRunOrigin('')); }, [refresh]);
  return (
    <>
      <header className="top">
        <a className="brand" href="/"><span className="mark" aria-hidden="true">F</span>Forge <small>by WillEdTech</small></a>
        <div className="tools">
          <ThemeSwitch pref={pref} setPref={setPref} />
          {me && <button className="link" onClick={() => void api.signOut().then(() => setMe(null), (e: unknown) => alert(describe(e)))}>Salir</button>}
        </div>
      </header>
      <main id="contenido">
        {me === undefined ? <p className="muted">Cargando…</p>
          : me === null ? <Auth onDone={refresh} />
          : runOrigin ? <Workspace runOrigin={runOrigin} theme={effective} /> : <p className="err">No se pudo cargar la configuración.</p>}
      </main>
    </>
  );
}
