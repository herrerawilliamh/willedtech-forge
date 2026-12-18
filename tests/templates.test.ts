import { describe, expect, it } from 'vitest';
import { PACKAGE_CSP } from '../src/shared/package.js';
import { escapeHtml } from '../src/shared/templates/html.js';
import { getPlantilla, PLANTILLAS } from '../src/shared/templates/index.js';

const pendulo = PLANTILLAS.pendulo!;
const preguntas = PLANTILLAS.preguntas!;
const pregunta = (p: Record<string, unknown> = {}) => ({ enunciado: '¿2+2?', opciones: ['3', '4'], correcta: 1, retro: 'Suma.', ...p });

describe('plantillas compartidas', () => {
  it.each([['pendulo'], ['preguntas']])('%s genera un HTML autocontenido con CSP, idioma y movimiento reducido', (id) => {
    const p = getPlantilla(id)!;
    const html = p.generar(p.defecto);
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="${PACKAGE_CSP}">`);
    expect(html).toContain('prefers-reduced-motion');
    expect(html).toContain('lang="es"');
    for (const prohibido of ['localStorage', 'http://', 'https://', '//cdn']) expect(html).not.toContain(prohibido);
  });

  it('tipos y versiones', () => {
    expect(pendulo).toMatchObject({ id: 'pendulo', tipo: 'simulacion', version: 1 });
    expect(preguntas).toMatchObject({ id: 'preguntas', tipo: 'interactivo', version: 1 });
    expect(getPlantilla('nada')).toBeUndefined();
    expect(getPlantilla('toString')).toBeUndefined();
  });

  it('escapeHtml escapa los cinco caracteres especiales', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });
});

describe('péndulo', () => {
  it('el esquema rechaza valores fuera de rango y acepta los válidos', () => {
    expect(pendulo.esquema.safeParse({ titulo: 'Péndulo', largo: 0.1, gravedad: 9.8 }).success).toBe(false);
    expect(pendulo.esquema.safeParse({ titulo: 'Péndulo', largo: 1, gravedad: 100 }).success).toBe(false);
    expect(pendulo.esquema.safeParse({ titulo: '', largo: 1, gravedad: 9.8 }).success).toBe(false);
    expect(pendulo.esquema.safeParse({ titulo: 'Péndulo', largo: 1.5, gravedad: 9.8 }).success).toBe(true);
  });

  it('los deslizadores empiezan en los valores dados', () => {
    const html = pendulo.generar({ titulo: 'Péndulo <1>', largo: 1.5, gravedad: 9.8 });
    expect(html).toContain('value="1.5"');
    expect(html).toContain('value="9.8"');
    expect(html).toContain('Péndulo &lt;1&gt;');
    expect(html).not.toContain('Péndulo <1>');
  });

  it('generar con valores inválidos lanza', () => {
    expect(() => pendulo.generar({ titulo: 'x', largo: 'mucho', gravedad: 9.8 })).toThrow();
  });
});

describe('preguntas', () => {
  it('escapa enunciados, opciones y retroalimentación con caracteres especiales', () => {
    const raro = '<b>"x" & ü 😀</b>';
    const html = preguntas.generar({ titulo: raro, preguntas: [pregunta({ enunciado: raro, opciones: [raro, 'b'] })] });
    expect(html).toContain('&lt;b&gt;&quot;x&quot; &amp; ü 😀&lt;/b&gt;');
    expect(html).not.toContain('<b>"x"');
  });

  it('los textos de JS van como JSON y no pueden cerrar el <script>', () => {
    const html = preguntas.generar({ titulo: 'T', preguntas: [pregunta({ retro: '</script><script>alert(1)</script>' })] });
    const m = /<script type="application\/json" id="datos">([\s\S]*?)<\/script>/.exec(html);
    expect(m).not.toBeNull();
    expect(m![1]).toContain('\\u003c/script');
    expect(m![1]).not.toContain('<');
    expect(JSON.parse(m![1]!)).toMatchObject({ preguntas: [{ correcta: 1, retro: '</script><script>alert(1)</script>' }] });
    expect(html).not.toContain('<script>alert(1)');
  });

  it('el esquema rechaza listas y preguntas inválidas', () => {
    const ok = (preguntasValor: unknown[]) => preguntas.esquema.safeParse({ titulo: 'T', preguntas: preguntasValor }).success;
    expect(ok([pregunta()])).toBe(true);
    expect(ok([])).toBe(false);
    expect(ok([pregunta({ opciones: ['solo'] })])).toBe(false);
    expect(ok([pregunta({ correcta: 2 })])).toBe(false);
    expect(ok([pregunta({ correcta: -1 })])).toBe(false);
    expect(ok([pregunta({ enunciado: '' })])).toBe(false);
    expect(ok([pregunta({ enunciado: '   ' })])).toBe(false);
    expect(ok([pregunta({ opciones: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })])).toBe(false);
    expect(ok(Array.from({ length: 21 }, () => pregunta()))).toBe(false);
  });

  it('el defecto es válido', () => {
    expect(preguntas.esquema.safeParse(preguntas.defecto).success).toBe(true);
    expect(pendulo.esquema.safeParse(pendulo.defecto).success).toBe(true);
  });
});
