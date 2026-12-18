// Iconografía de Forge copiada de willedtech-brand con brand-sync (ver brand.lock.json); no se edita a mano.
// Van en línea (no <img>) para que `currentColor` siga el tema claro/oscuro.
import logo from './brand/forge-horizontal.svg?raw';
import codigo from './brand/pictogramas/codigo.svg?raw';
import diagrama from './brand/pictogramas/diagrama.svg?raw';
import interactivo from './brand/pictogramas/interactivo.svg?raw';
import recurso from './brand/pictogramas/recurso.svg?raw';
import simulacion from './brand/pictogramas/simulacion.svg?raw';

const PICTOGRAMAS: Record<string, string> = { codigo, diagrama, interactivo, simulacion };

export function Logo() {
  return <span className="logo" dangerouslySetInnerHTML={{ __html: logo }} />;
}

/** Pictograma decorativo del tipo de recurso: el texto al lado ya dice qué es. */
export function Pictograma({ tipo }: { tipo: string }) {
  const svg = (PICTOGRAMAS[tipo] ?? recurso).replace('role="img"', 'aria-hidden="true" focusable="false"');
  return <span className="picto" dangerouslySetInnerHTML={{ __html: svg }} />;
}
