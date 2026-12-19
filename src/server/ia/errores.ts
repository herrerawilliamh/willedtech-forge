import Anthropic from '@anthropic-ai/sdk';
import { CodedError } from '../courses/courses.js';

/** Códigos del modo IA. El texto para el docente lo pone la web (`describe`); aquí nunca va el mensaje del proveedor. */
export type CodigoIA =
  | 'ia_clave_invalida' | 'ia_sin_credito' | 'ia_limite' | 'ia_no_disponible' | 'ia_rechazo' | 'ia_corte' | 'ia_cancelada';

const esAbort = (e: unknown) => e instanceof Anthropic.APIUserAbortError || (e instanceof Error && e.name === 'AbortError');

/**
 * Traduce un fallo del proveedor a un código propio. Usa las clases del SDK; solo mira el texto para
 * distinguir el 400 de «credit balance». El mensaje original no se conserva (podría citar la clave).
 */
export function mapearErrorIA(e: unknown, stop?: string | null): CodedError {
  if (stop === 'refusal') return new CodedError('ia_rechazo');
  if (stop === 'max_tokens') return new CodedError('ia_corte');
  if (e instanceof CodedError) return e;
  if (esAbort(e)) return new CodedError('ia_cancelada');
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new CodedError('ia_clave_invalida');
  if (e instanceof Anthropic.PaymentRequiredError) return new CodedError('ia_sin_credito');
  if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message)) return new CodedError('ia_sin_credito');
  if (e instanceof Anthropic.RateLimitError) return new CodedError('ia_limite');
  return new CodedError('ia_no_disponible');
}
