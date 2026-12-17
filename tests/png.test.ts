import { describe, expect, it } from 'vitest';
import { MAX_PNG_PIXELS } from '../src/runtime/protocol.js';
import { createLimiter, PNG_MAX_RAW_BYTES, PngBusyError, validatePng } from '../src/server/modules/png/validate.js';
import { chunk, makePng } from './helpers/png.js';

const reason = async (b: Buffer) => { try { await validatePng(b); return 'ok'; } catch (e) { return (e as Error).message; } };

describe('S14 validador PNG', () => {
  it('acepta un PNG mínimo válido', () => expect(validatePng(makePng(3, 2))).resolves.toEqual({ width: 3, height: 2, size: expect.any(Number) }));
  it('rechaza firma incorrecta', async () => expect(await reason(Buffer.from('<svg/>'.padEnd(40)))).toBe('invalid_png:signature'));
  it('rechaza CRC alterado', async () => { const b = makePng(); b[b.length - 20]! ^= 0xff; expect(await reason(b)).toMatch(/crc|idat/); });
  it('rechaza chunks de texto/metadatos', async () => expect(await reason(makePng(2, 2, [chunk('tEXt', Buffer.from('k\0<script>'))]))).toBe('invalid_png:chunk_not_allowed:tEXt'));
  it('rechaza APNG (acTL)', async () => expect(await reason(makePng(2, 2, [chunk('acTL', Buffer.alloc(8))]))).toBe('invalid_png:chunk_not_allowed:acTL'));
  it('rechaza dimensiones > 4096', async () => expect(await reason(makePng(4097, 1))).toBe('invalid_png:dimensions'));
  it('rechaza entrelazado', async () => expect(await reason(makePng(2, 2, [], { interlace: 1 }))).toBe('invalid_png:interlace'));
  it('rechaza bytes tras IEND', async () => expect(await reason(Buffer.concat([makePng(), Buffer.from('<html>')]))).toBe('invalid_png:trailing_bytes'));
  it('rechaza IDAT con tamaño inconsistente (bomba)', async () => expect(await reason(makePng(2, 2, [], { rawOverride: Buffer.alloc(1_000_000) }))).toBe('invalid_png:idat_stream'));
  it('rechaza > 2 MB', async () => expect(await reason(Buffer.alloc(2 * 1024 * 1024 + 1))).toBe('invalid_png:too_large'));
});

describe('H3 presupuesto de recursos del validador PNG', () => {
  it('rechaza por presupuesto de píxeles ANTES de descomprimir (4096×4096 RGBA ≈ 67 MB)', async () => {
    // IDAT diminuto: si se intentara descomprimir fallaría con idat_stream, no con pixel_budget.
    expect(await reason(makePng(4096, 4096, [], { rawOverride: Buffer.alloc(10) }))).toBe('invalid_png:pixel_budget');
    expect(PNG_MAX_RAW_BYTES).toBeLessThanOrEqual(16 * 1024 * 1024);
  });
  it('acepta el mayor PNG que el runtime puede producir (MAX_PNG_PIXELS)', async () => {
    const side = Math.floor(Math.sqrt(MAX_PNG_PIXELS));
    expect(await reason(makePng(side, side))).toBe('ok');
  });
  it('rechaza bomba de descompresión que excede lo esperado', async () => {
    expect(await reason(makePng(1000, 1000, [], { rawOverride: Buffer.alloc(16 * 1024 * 1024) }))).toBe('invalid_png:idat_stream');
  });
  it('no bloquea el event loop: un temporizador corre mientras se valida', async () => {
    const big = makePng(2000, 2000);
    let ticks = 0;
    const iv = setInterval(() => { ticks++; }, 0);
    await Promise.all([validatePng(big), validatePng(big)]);
    clearInterval(iv);
    expect(ticks).toBeGreaterThan(0);
  });
  it('limitador: máximo N en curso, cola acotada, exceso → 503', async () => {
    const l = createLimiter(2, 1);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let peak = 0;
    const job = () => l.run(async () => { peak = Math.max(peak, l.active); await gate; return 1; });
    const p = [job(), job(), job()];
    await Promise.resolve();
    expect(l.active).toBe(2);
    expect(l.queued).toBe(1);
    await expect(job()).rejects.toBeInstanceOf(PngBusyError);
    release();
    expect(await Promise.all(p)).toEqual([1, 1, 1]);
    expect(peak).toBe(2);
    expect(l.active).toBe(0);
  });
  it('limitador libera el cupo aunque la tarea falle', async () => {
    const l = createLimiter(1, 0);
    await expect(l.run(async () => { throw new Error('x'); })).rejects.toThrow('x');
    expect(await l.run(async () => 2)).toBe(2);
  });
});
