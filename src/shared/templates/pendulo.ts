import { z } from 'zod';
import { escapeHtml, paginaBase } from './html.js';
import type { Plantilla } from './types.js';

const esquema = z.object({
  titulo: z.string().trim().min(1).max(80),
  largo: z.number().min(0.5).max(3),
  gravedad: z.number().min(1).max(25),
}).strict();

const CSS = `
main { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 360px; gap: 24px; }
.lienzo { position: relative; min-height: 0; border: 2px solid var(--borde); border-radius: 14px; background: var(--panel); }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.panel { display: flex; flex-direction: column; gap: 14px; }
label { display: flex; justify-content: space-between; font-weight: 600; }
output { font-variant-numeric: tabular-nums; color: var(--suave); font-weight: 400; }
.botones { display: flex; gap: 12px; flex-wrap: wrap; }
.dato { margin: 0; padding: 12px 14px; border-radius: 10px; background: var(--panel); font-variant-numeric: tabular-nums; }
.nota { margin: 0; color: var(--suave); font-size: 15px; }
`;

const JS = `
const $ = (id) => document.getElementById(id);
const lienzo = $('lienzo'), ctx = lienzo.getContext('2d');
const largo = $('largo'), gravedad = $('gravedad'), btn = $('mover'), reiniciar = $('reiniciar');
const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ANG0 = 20 * Math.PI / 180;
let ang = ANG0, vel = 0, corriendo = false, ultimo = 0;

function dimensionar() {
  const r = lienzo.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  lienzo.width = Math.max(1, Math.round(r.width * dpr));
  lienzo.height = Math.max(1, Math.round(r.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  dibujar();
}
function color(nombre) { return getComputedStyle(document.documentElement).getPropertyValue(nombre).trim(); }
function dibujar() {
  const w = lienzo.clientWidth, h = lienzo.clientHeight;
  ctx.clearRect(0, 0, w, h);
  const L = Number(largo.value), escala = (h - 70) / 3.1;
  const ox = w / 2, oy = 24, x = ox + Math.sin(ang) * L * escala, y = oy + Math.cos(ang) * L * escala;
  ctx.strokeStyle = color('--borde'); ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(ox - 60, oy); ctx.lineTo(ox + 60, oy); ctx.stroke();
  ctx.strokeStyle = color('--texto'); ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(x, y); ctx.stroke();
  ctx.fillStyle = color('--acento');
  ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.fill();
}
function actualizarDatos() {
  const L = Number(largo.value), g = Number(gravedad.value);
  $('largo-v').textContent = L.toFixed(1) + ' m';
  $('gravedad-v').textContent = g.toFixed(1) + ' m/s²';
  $('periodo').textContent = (2 * Math.PI * Math.sqrt(L / g)).toFixed(2) + ' s';
}
function paso(t) {
  if (!corriendo) return;
  let dt = Math.min(0.05, (t - (ultimo || t)) / 1000);
  ultimo = t;
  const k = Number(gravedad.value) / Number(largo.value);
  // Euler semiimplícito en subpasos: estable y conserva bien la energía.
  for (let i = 0; i < 10; i++) { vel -= k * Math.sin(ang) * (dt / 10); ang += vel * (dt / 10); }
  dibujar();
  requestAnimationFrame(paso);
}
function poner(activo) {
  corriendo = activo; ultimo = 0;
  btn.textContent = activo ? 'Pausar' : 'Iniciar';
  btn.setAttribute('aria-pressed', String(activo));
  if (activo) requestAnimationFrame(paso);
}
btn.addEventListener('click', () => poner(!corriendo));
reiniciar.addEventListener('click', () => { ang = ANG0; vel = 0; dibujar(); });
for (const el of [largo, gravedad]) el.addEventListener('input', () => { actualizarDatos(); dibujar(); });
addEventListener('resize', dimensionar);
actualizarDatos();
dimensionar();
// Con movimiento reducido no arranca solo: el docente o el estudiante pulsa «Iniciar».
if (!quieto) poner(true);
else $('aviso').hidden = false;
`;

export const pendulo: Plantilla = {
  id: 'pendulo',
  nombre: 'Péndulo',
  tipo: 'simulacion',
  version: 1,
  campos: [
    { nombre: 'titulo', etiqueta: 'Título', tipo: 'texto', max: 80, obligatorio: true },
    { nombre: 'largo', etiqueta: 'Largo inicial (m)', tipo: 'numero', min: 0.5, max: 3, paso: 0.1 },
    { nombre: 'gravedad', etiqueta: 'Gravedad inicial (m/s²)', tipo: 'numero', min: 1, max: 25, paso: 0.1 },
  ],
  defecto: { titulo: 'Péndulo simple', largo: 1.5, gravedad: 9.8 },
  esquema,
  generar(valores) {
    const v = esquema.parse(valores);
    const cuerpo = `<h1>${escapeHtml(v.titulo)}</h1>
<main>
<div class="lienzo"><canvas id="lienzo" role="img" aria-label="Péndulo que oscila"></canvas></div>
<div class="panel">
<label for="largo">Largo <output id="largo-v"></output></label>
<input id="largo" type="range" min="0.5" max="3" step="0.1" value="${v.largo}">
<label for="gravedad">Gravedad <output id="gravedad-v"></output></label>
<input id="gravedad" type="range" min="1" max="25" step="0.1" value="${v.gravedad}">
<p class="dato">Periodo (ángulo pequeño): <strong id="periodo"></strong></p>
<div class="botones">
<button id="mover" class="principal" type="button" aria-pressed="false">Iniciar</button>
<button id="reiniciar" type="button">Soltar de nuevo</button>
</div>
<p class="nota" id="aviso" hidden>El movimiento está detenido porque tu equipo pide reducir animaciones. Pulsa «Iniciar».</p>
</div>
</main>`;
    return paginaBase({ titulo: v.titulo, css: CSS, cuerpo, js: JS });
  },
};
