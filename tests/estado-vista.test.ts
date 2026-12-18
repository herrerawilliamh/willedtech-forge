import { describe, expect, it } from 'vitest';
import { comoMensajeSonda, estadoVista } from '../src/web/estadoVista.js';

describe('estadoVista', () => {
  it('cargando, sin respuesta y listo', () => {
    expect(estadoVista([], 1000).estado).toBe('cargando');
    const s = estadoVista([], 5001);
    expect(s.estado).toBe('sin_respuesta');
    expect(s.errores).toEqual(['La vista previa no respondió.']);
    expect(estadoVista([{ tipo: 'listo', zonaOcupada: [] }], 2500)).toEqual({ estado: 'listo', errores: [], zonaOcupada: [] });
  });

  it('una violación de CSP deja la vista con errores y nombra la URL', () => {
    const s = estadoVista([{ tipo: 'csp', bloqueado: 'https://x', directiva: 'connect-src' }, { tipo: 'listo', zonaOcupada: [] }], 2500);
    expect(s.estado).toBe('con_errores');
    expect(s.errores.join()).toContain('https://x');
  });

  it('un error de JS deja la vista con errores aunque no llegue listo', () => {
    expect(estadoVista([{ tipo: 'error', mensaje: 'x is not defined' }], 6000)).toMatchObject({ estado: 'con_errores', errores: ['x is not defined'] });
  });

  it('un control en la zona reservada → con_errores', () => {
    expect(estadoVista([{ tipo: 'listo', zonaOcupada: ['Siguiente'] }], 2500)).toEqual({ estado: 'con_errores', errores: [], zonaOcupada: ['Siguiente'] });
  });
});

describe('comoMensajeSonda', () => {
  it('acepta solo mensajes de la sonda con formas conocidas', () => {
    expect(comoMensajeSonda({ fuente: 'forge-sonda', tipo: 'listo', zonaOcupada: ['a', 3] })).toEqual({ tipo: 'listo', zonaOcupada: ['a', '3'] });
    expect(comoMensajeSonda({ fuente: 'otra', tipo: 'listo' })).toBeNull();
    expect(comoMensajeSonda({ fuente: 'forge-sonda', tipo: 'raro' })).toBeNull();
    expect(comoMensajeSonda('forge-sonda')).toBeNull();
    expect(comoMensajeSonda({ fuente: 'forge-sonda', tipo: 'error', mensaje: 'x'.repeat(1000) })).toEqual({ tipo: 'error', mensaje: 'x'.repeat(300) });
  });
});
