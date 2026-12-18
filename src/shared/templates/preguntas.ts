import { z } from 'zod';
import { escapeHtml, jsonParaScript, paginaBase } from './html.js';
import type { Plantilla, Pregunta } from './types.js';

const texto = (max: number) => z.string().trim().min(1).max(max);

const PreguntaSchema = z.object({
  enunciado: texto(500),
  opciones: z.array(texto(200)).min(2).max(6),
  correcta: z.number().int().min(0),
  retro: z.string().trim().max(500),
}).strict().refine((p) => p.correcta < p.opciones.length, { path: ['correcta'], message: 'La opción correcta no existe.' });

const esquema = z.object({
  titulo: texto(80),
  preguntas: z.array(PreguntaSchema).min(1).max(20),
}).strict();

const CSS = `
main { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 14px; max-width: 900px; }
.progreso { margin: 0; color: var(--suave); }
section { display: flex; flex-direction: column; gap: 12px; }
.enunciado { margin: 0; font-size: 22px; font-weight: 600; }
.opciones { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.opciones button { text-align: left; }
.opciones button[aria-pressed="true"].bien { border-color: var(--bien); }
.opciones button[aria-pressed="true"].mal { border-color: var(--mal); }
.retro { margin: 0; padding: 12px 14px; border-radius: 10px; background: var(--panel); }
.retro strong.bien { color: var(--bien); }
.retro strong.mal { color: var(--mal); }
.acciones { display: flex; gap: 12px; }
.final { font-size: 24px; font-weight: 600; margin: 0; }
`;

const JS = `
const datos = JSON.parse(document.getElementById('datos').textContent);
const secciones = Array.from(document.querySelectorAll('section[data-q]'));
const progreso = document.getElementById('progreso');
const siguiente = document.getElementById('siguiente');
const otraVez = document.getElementById('otra-vez');
const final = document.getElementById('final');
let actual = 0, aciertos = 0, respondida = false;

function mostrar(i) {
  secciones.forEach((s, j) => { s.hidden = j !== i; });
  respondida = false;
  siguiente.disabled = true;
  siguiente.hidden = false;
  final.hidden = true;
  otraVez.hidden = true;
  progreso.textContent = 'Pregunta ' + (i + 1) + ' de ' + datos.preguntas.length;
  const s = secciones[i];
  s.querySelectorAll('.opciones button').forEach((b) => { b.disabled = false; b.className = ''; b.setAttribute('aria-pressed', 'false'); });
  const r = s.querySelector('.retro');
  r.hidden = true; r.textContent = '';
  const primero = s.querySelector('.opciones button');
  if (primero) primero.focus();
}

secciones.forEach((s, i) => {
  s.querySelectorAll('.opciones button').forEach((b) => b.addEventListener('click', () => {
    if (respondida) return;
    respondida = true;
    const p = datos.preguntas[i], ok = Number(b.dataset.o) === p.correcta;
    if (ok) aciertos++;
    s.querySelectorAll('.opciones button').forEach((x) => { x.disabled = true; });
    b.setAttribute('aria-pressed', 'true');
    b.className = ok ? 'bien' : 'mal';
    const r = s.querySelector('.retro');
    const etiqueta = document.createElement('strong');
    etiqueta.className = ok ? 'bien' : 'mal';
    etiqueta.textContent = ok ? 'Correcto. ' : 'Incorrecto. ';
    r.append(etiqueta, document.createTextNode(p.retro));
    r.hidden = false;
    siguiente.disabled = false;
    siguiente.textContent = i + 1 < datos.preguntas.length ? 'Siguiente' : 'Ver resultado';
    siguiente.focus();
  }));
});

siguiente.addEventListener('click', () => {
  if (actual + 1 < datos.preguntas.length) { actual++; mostrar(actual); return; }
  secciones.forEach((s) => { s.hidden = true; });
  siguiente.hidden = true;
  progreso.textContent = '';
  final.textContent = 'Acertaste ' + aciertos + ' de ' + datos.preguntas.length + '.';
  final.hidden = false;
  otraVez.hidden = false;
  otraVez.focus();
});
otraVez.addEventListener('click', () => { actual = 0; aciertos = 0; mostrar(0); });
mostrar(0);
`;

function seccion(p: Pregunta, i: number) {
  const opciones = p.opciones.map((o, j) => `<button type="button" data-o="${j}" aria-pressed="false">${escapeHtml(o)}</button>`).join('\n');
  return `<section data-q="${i}"${i ? ' hidden' : ''} aria-labelledby="q${i}">
<p class="enunciado" id="q${i}">${escapeHtml(p.enunciado)}</p>
<div class="opciones">
${opciones}
</div>
<p class="retro" role="status" hidden></p>
</section>`;
}

export const preguntas: Plantilla = {
  id: 'preguntas',
  nombre: 'Preguntas con retroalimentación',
  tipo: 'interactivo',
  version: 1,
  campos: [
    { nombre: 'titulo', etiqueta: 'Título', tipo: 'texto', max: 80, obligatorio: true },
    { nombre: 'preguntas', etiqueta: 'Preguntas', tipo: 'preguntas', maxPreguntas: 20 },
  ],
  defecto: {
    titulo: 'Repaso rápido',
    preguntas: [
      { enunciado: '¿Qué fuerza hace oscilar a un péndulo?', opciones: ['La gravedad', 'El magnetismo', 'La fricción'], correcta: 0, retro: 'La gravedad tira de la masa hacia la posición de equilibrio.' },
      { enunciado: 'Si el péndulo es más largo, su periodo…', opciones: ['aumenta', 'disminuye', 'no cambia'], correcta: 0, retro: 'El periodo crece con la raíz cuadrada del largo.' },
    ],
  },
  esquema,
  generar(valores) {
    const v = esquema.parse(valores);
    const datos = { preguntas: v.preguntas.map((p) => ({ correcta: p.correcta, retro: p.retro })) };
    const cuerpo = `<h1>${escapeHtml(v.titulo)}</h1>
<main>
<p class="progreso" id="progreso" aria-live="polite"></p>
${v.preguntas.map(seccion).join('\n')}
<p class="final" id="final" role="status" hidden></p>
<div class="acciones">
<button id="siguiente" class="principal" type="button" disabled>Siguiente</button>
<button id="otra-vez" type="button" hidden>Volver a empezar</button>
</div>
</main>
<script type="application/json" id="datos">${jsonParaScript(datos)}</script>`;
    return paginaBase({ titulo: v.titulo, css: CSS, cuerpo, js: JS });
  },
};
