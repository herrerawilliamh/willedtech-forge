import type { Campo, Plantilla, Pregunta } from '../shared/templates';

type Valores = Record<string, unknown>;
type Props = { plantilla: Plantilla; valores: Valores; onChange: (v: Valores) => void; disabled?: boolean };

const preguntaVacia = (): Pregunta => ({ enunciado: '', opciones: ['', ''], correcta: 0, retro: '' });

function ListaPreguntas({ campo, lista, set, disabled }: { campo: Extract<Campo, { tipo: 'preguntas' }>; lista: Pregunta[]; set: (l: Pregunta[]) => void; disabled?: boolean }) {
  const cambiar = (i: number, p: Partial<Pregunta>) => set(lista.map((q, j) => (j === i ? { ...q, ...p } : q)));
  const mover = (i: number, d: -1 | 1) => {
    const l = [...lista];
    [l[i], l[i + d]] = [l[i + d]!, l[i]!];
    set(l);
  };
  return (
    <fieldset className="preguntas" disabled={disabled}>
      <legend>{campo.etiqueta} ({lista.length} de {campo.maxPreguntas})</legend>
      {lista.map((q, i) => (
        <div className="pregunta" key={i}>
          <label>Pregunta {i + 1}
            <textarea value={q.enunciado} maxLength={500} rows={2} required onChange={(e) => cambiar(i, { enunciado: e.target.value })} />
          </label>
          <div className="opciones" role="group" aria-label={`Opciones de la pregunta ${i + 1}`}>
            {q.opciones.map((o, k) => (
              <div className="opcion" key={k}>
                <input type="radio" name={`correcta-${i}`} checked={q.correcta === k} aria-label={`La opción ${k + 1} es la correcta`}
                  onChange={() => cambiar(i, { correcta: k })} />
                <input value={o} maxLength={200} required aria-label={`Opción ${k + 1}`}
                  onChange={(e) => cambiar(i, { opciones: q.opciones.map((x, m) => (m === k ? e.target.value : x)) })} />
                <button type="button" className="link" disabled={q.opciones.length <= 2} aria-label={`Quitar la opción ${k + 1}`}
                  onClick={() => cambiar(i, { opciones: q.opciones.filter((_, m) => m !== k), correcta: q.correcta > k ? q.correcta - 1 : q.correcta === k ? 0 : q.correcta })}>Quitar</button>
              </div>
            ))}
            <button type="button" className="link" disabled={q.opciones.length >= 6} onClick={() => cambiar(i, { opciones: [...q.opciones, ''] })}>Agregar opción</button>
          </div>
          <label>Retroalimentación
            <textarea value={q.retro} maxLength={500} rows={2} onChange={(e) => cambiar(i, { retro: e.target.value })} />
          </label>
          <div className="actions">
            <button type="button" disabled={i === 0} onClick={() => mover(i, -1)}>Subir</button>
            <button type="button" disabled={i === lista.length - 1} onClick={() => mover(i, 1)}>Bajar</button>
            <button type="button" className="danger" disabled={lista.length <= 1} onClick={() => set(lista.filter((_, j) => j !== i))}>Quitar pregunta</button>
          </div>
        </div>
      ))}
      <button type="button" disabled={lista.length >= campo.maxPreguntas} onClick={() => set([...lista, preguntaVacia()])}>Agregar pregunta</button>
    </fieldset>
  );
}

/** Formulario de una plantilla, pintado desde `campos`. El servidor valida y genera el HTML al guardar. */
export function FormularioPlantilla({ plantilla, valores, onChange, disabled }: Props) {
  const set = (nombre: string, v: unknown) => onChange({ ...valores, [nombre]: v });
  return (
    <div className="formulario">
      {plantilla.campos.map((c) => {
        if (c.tipo === 'texto') {
          return (
            <label key={c.nombre}>{c.etiqueta}
              <input value={String(valores[c.nombre] ?? '')} maxLength={c.max} required={c.obligatorio} disabled={disabled}
                onChange={(e) => set(c.nombre, e.target.value)} />
            </label>
          );
        }
        if (c.tipo === 'numero') {
          const v = Number(valores[c.nombre] ?? c.min);
          return (
            <label key={c.nombre}>{c.etiqueta}: {v}
              <input type="range" min={c.min} max={c.max} step={c.paso} value={v} disabled={disabled}
                onChange={(e) => set(c.nombre, Number(e.target.value))} />
            </label>
          );
        }
        const lista = Array.isArray(valores[c.nombre]) ? (valores[c.nombre] as Pregunta[]) : [];
        return <ListaPreguntas key={c.nombre} campo={c} lista={lista} set={(l) => set(c.nombre, l)} disabled={disabled} />;
      })}
    </div>
  );
}
