import { describe, expect, it } from 'vitest';
import { isRenderRequest, MAX_PNG_PIXELS, MAX_PNG_SIDE, pngScale } from '../src/runtime/protocol.js';

describe('protocolo runtime', () => {
  it('acepta solo solicitudes render bien formadas', () => {
    expect(isRenderRequest({ type: 'render', id: 1, source: 'graph TD', theme: 'dark', png: false })).toBe(true);
    expect(isRenderRequest({ type: 'render', id: 1.5, source: 'x', theme: 'dark', png: false })).toBe(false);
    expect(isRenderRequest({ type: 'render', id: 1, source: 'x', theme: 'neon', png: false })).toBe(false);
    expect(isRenderRequest({ type: 'render', id: 1, source: 'x'.repeat(50_001), theme: 'light', png: true })).toBe(false);
    expect(isRenderRequest(null)).toBe(false);
  });
  it('el PNG nunca supera 4096 px por lado (S14)', () => {
    expect(pngScale(800, 600)).toBe(2);
    expect(Math.round(10000 * pngScale(10000, 300))).toBeLessThanOrEqual(MAX_PNG_SIDE);
    expect(Math.round(300 * pngScale(200, 300))).toBeLessThanOrEqual(MAX_PNG_SIDE);
    expect(pngScale(0, 0)).toBe(1);
  });
  it('H3: el PNG nunca supera el presupuesto de píxeles del servidor', () => {
    for (const [w, h] of [[4000, 4000], [2000, 1500], [4096, 300], [1200, 1200]] as const) {
      const s = pngScale(w, h);
      const W = Math.max(1, Math.round(w * s)), H = Math.max(1, Math.round(h * s));
      expect(W * H).toBeLessThanOrEqual(MAX_PNG_PIXELS + W + H);
      expect(H * (1 + 4 * W)).toBeLessThanOrEqual(16 * 1024 * 1024);
    }
  });
});
