import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { CodedError } from '../src/server/courses/courses.js';
import { mapearErrorIA } from '../src/server/ia/errores.js';
import { generadorClaude, type PedidoIA } from '../src/server/ia/generador.js';
import { INSTRUCCIONES } from '../src/server/ia/instrucciones.js';

// Clave de mentira: ninguna prueba llama a la API real (todo pasa por un fetch falso).
const CLAVE = 'sk-ant-api03-PRUEBA_falsa-0123456789abcdefXYZ';
const PEDIDO: PedidoIA = { descripcion: 'Un juego de arrastrar conceptos al ciclo del agua', tipo: 'interactivo' };
const RESULTADO = { titulo: 'Ciclo del agua', html: '<!doctype html><html lang="es"><head></head><body>Hola</body></html>', notas: 'Arrastra.' };

type Llamada = { url: string; headers: Headers; body: Record<string, unknown> };

const sse = (eventos: object[]) => eventos.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join('');

function streamTexto(texto: string, stop = 'end_turn', model = 'claude-opus-5-5') {
  return sse([
    { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, stop_details: null, usage: { input_tokens: 10, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: texto } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } },
    { type: 'message_stop' },
  ]);
}

/** fetch falso inyectado en el SDK: guarda cada petición y responde lo que diga `responder`. */
function fetchFalso(responder: (init: RequestInit) => Response | Promise<Response>) {
  const llamadas: Llamada[] = [];
  const fetch = async (url: string | URL | Request, init: RequestInit = {}) => {
    llamadas.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
    return responder(init);
  };
  return { fetch: fetch as unknown as typeof globalThis.fetch, llamadas };
}

const okStream = (texto = JSON.stringify(RESULTADO), stop?: string) => () =>
  new Response(streamTexto(texto, stop), { status: 200, headers: { 'content-type': 'text/event-stream' } });
const errorApi = (status: number, message: string, type = 'error') => () =>
  new Response(JSON.stringify({ type: 'error', error: { type, message } }), { status, headers: { 'content-type': 'application/json' } });

const generar = (f: ReturnType<typeof fetchFalso>, p: PedidoIA = PEDIDO, signal = new AbortController().signal) =>
  generadorClaude('claude-opus-5-5', { fetch: f.fetch, maxRetries: 0 })(p, CLAVE, signal);

async function codigoDe(p: Promise<unknown>) {
  try { await p; } catch (e) { expect(e).toBeInstanceOf(CodedError); return (e as CodedError).code; }
  throw new Error('no falló');
}

describe('generadorClaude', () => {
  it('devuelve el ResultadoIA y envía modelo, esfuerzo, fallbacks, cabecera beta e INSTRUCCIONES', async () => {
    const f = fetchFalso(okStream());
    const r = await generar(f);
    expect(r).toEqual({ ...RESULTADO, modelo: 'claude-opus-5-5' });
    expect(f.llamadas).toHaveLength(1);
    const { body, headers } = f.llamadas[0]!;
    expect(body).toMatchObject({
      model: 'claude-opus-5-5', max_tokens: 64000, stream: true, thinking: { type: 'adaptive' },
      output_config: { effort: 'high', format: { type: 'json_schema' } }, fallbacks: 'default', system: INSTRUCCIONES,
    });
    expect(headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    expect(headers.get('authorization')).toBe(`Bearer ${CLAVE}`);
    expect(body).not.toHaveProperty('tool_choice');
    const msgs = body.messages as { role: string }[];
    expect(msgs.at(-1)!.role).toBe('user');
  });

  it('el mensaje incluye la fuente actual y los errores previos solo si vienen', async () => {
    const f = fetchFalso(okStream());
    await generar(f);
    await generar(f, { ...PEDIDO, actual: '<p>ACTUAL-123</p>', erroresPrevios: ['index.html: usa localStorage'] });
    const texto = (i: number) => JSON.stringify(f.llamadas[i]!.body.messages);
    expect(texto(0)).toContain('ciclo del agua');
    expect(texto(0)).not.toContain('ACTUAL-123');
    expect(texto(0)).not.toContain('localStorage');
    expect(texto(1)).toContain('ACTUAL-123');
    expect(texto(1)).toContain('index.html: usa localStorage');
  });

  it('respuesta sin el formato esperado → ia_invalido', async () => {
    expect(await codigoDe(generar(fetchFalso(okStream('{"titulo":1}'))))).toBe('ia_invalido');
  });

  it('modelo servido por un fallback: el resultado dice cuál', async () => {
    const f = fetchFalso(() => new Response(streamTexto(JSON.stringify(RESULTADO), 'end_turn', 'claude-opus-5'), { status: 200, headers: { 'content-type': 'text/event-stream' } }));
    expect((await generar(f)).modelo).toBe('claude-opus-5');
  });

  it.each([
    ['401 clave inválida', errorApi(401, 'invalid x-api-key', 'authentication_error'), 'ia_clave_invalida'],
    ['400 sin crédito', errorApi(400, 'Your credit balance is too low to access the Anthropic API.', 'invalid_request_error'), 'ia_sin_credito'],
    ['429 límite', errorApi(429, 'rate limited', 'rate_limit_error'), 'ia_limite'],
    ['500 caída', errorApi(500, 'boom', 'api_error'), 'ia_no_disponible'],
    ['529 saturado', errorApi(529, 'overloaded', 'overloaded_error'), 'ia_no_disponible'],
    ['refusal', okStream('', 'refusal'), 'ia_rechazo'],
    ['max_tokens', okStream('{"titulo":"a","ht', 'max_tokens'), 'ia_corte'],
  ])('%s → %s', async (_n, responder, codigo) => {
    expect(await codigoDe(generar(fetchFalso(responder)))).toBe(codigo);
  });

  it('sin red → ia_no_disponible', async () => {
    expect(await codigoDe(generar(fetchFalso(() => { throw new TypeError('fetch failed'); })))).toBe('ia_no_disponible');
  });

  it('abort durante la llamada → ia_cancelada', async () => {
    const ctl = new AbortController();
    const f = fetchFalso((init) => new Promise<Response>((_ok, ko) => {
      init.signal!.addEventListener('abort', () => ko(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      setTimeout(() => ctl.abort(), 5);
    }));
    expect(await codigoDe(generar(f, PEDIDO, ctl.signal))).toBe('ia_cancelada');
  });
});

describe('mapearErrorIA', () => {
  const h = new Headers();
  it.each([
    [new Anthropic.AuthenticationError(401, { type: 'error', error: { type: 'authentication_error', message: 'x' } }, 'x', h), 'ia_clave_invalida'],
    [new Anthropic.BadRequestError(400, undefined, 'Your credit balance is too low', h), 'ia_sin_credito'],
    [new Anthropic.BadRequestError(400, undefined, 'otra cosa', h), 'ia_no_disponible'],
    [new Anthropic.RateLimitError(429, undefined, 'x', h), 'ia_limite'],
    [new Anthropic.InternalServerError(503, undefined, 'x', h), 'ia_no_disponible'],
    [new Anthropic.APIConnectionError({ message: 'sin red' }), 'ia_no_disponible'],
    [new Anthropic.APIUserAbortError(), 'ia_cancelada'],
    [new Error('raro'), 'ia_no_disponible'],
  ])('%s → %s', (e, codigo) => { expect(mapearErrorIA(e).code).toBe(codigo); });

  it('stop_reason manda sobre el error', () => {
    expect(mapearErrorIA(null, 'refusal').code).toBe('ia_rechazo');
    expect(mapearErrorIA(null, 'max_tokens').code).toBe('ia_corte');
  });

  it('el mensaje nunca repite la clave', () => {
    const e = new Anthropic.AuthenticationError(401, undefined, `bad key ${CLAVE}`, h);
    expect(JSON.stringify(mapearErrorIA(e))).not.toContain(CLAVE);
    expect(mapearErrorIA(e).message).not.toContain(CLAVE);
  });
});
