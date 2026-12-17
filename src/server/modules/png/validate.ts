import { promisify } from 'node:util';
import { crc32, inflate } from 'node:zlib';

const inflateAsync = promisify(inflate);

/**
 * S14 / decisión 9: validación estricta del PNG en servidor antes de publicar.
 * - firma, estructura de chunks y CRC de cada chunk;
 * - IHDR primero, dimensiones 1..4096, combinación profundidad/color válida, sin entrelazado;
 * - lista cerrada de chunks (sin texto/metadatos, sin APNG, sin chunks privados);
 * - IDAT contiguos; IEND final sin bytes sobrantes;
 * - descompresión acotada: los datos de imagen deben medir exactamente lo esperado (anti-bomba).
 * H3: presupuesto de memoria por imagen (PNG_MAX_RAW_BYTES, se comprueba ANTES de descomprimir),
 * descompresión asíncrona en el threadpool de libuv (no bloquea el event loop) y concurrencia
 * global acotada (PNG_MAX_CONCURRENCY en curso + PNG_MAX_QUEUE en espera; el resto → 503).
 */
export const PNG_MAX_BYTES = 2 * 1024 * 1024;
export const PNG_MAX_SIDE = 4096;
/** 16 MiB de datos filtrados ≈ 2048×2048 RGBA 8 bits. Peor caso de memoria: 2 × 16 MiB por publicación. */
export const PNG_MAX_RAW_BYTES = 16 * 1024 * 1024;
export const PNG_MAX_CONCURRENCY = 2;
export const PNG_MAX_QUEUE = 8;
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ALLOWED = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'sRGB', 'gAMA', 'cHRM', 'pHYs']);
// color type → profundidades válidas y canales
const COLOR: Record<number, { depths: number[]; channels: number }> = {
  0: { depths: [1, 2, 4, 8, 16], channels: 1 },
  2: { depths: [8, 16], channels: 3 },
  3: { depths: [1, 2, 4, 8], channels: 1 },
  4: { depths: [8, 16], channels: 2 },
  6: { depths: [8, 16], channels: 4 },
};

export type PngInfo = { width: number; height: number; size: number };
export class PngError extends Error {
  readonly status = 422;
  constructor(reason: string) { super(`invalid_png:${reason}`); }
}
export class PngBusyError extends Error {
  readonly status = 503;
  constructor() { super('png_validation_busy'); }
}

/** Semáforo mínimo con cola acotada; exportado para pruebas. */
export function createLimiter(max: number, maxQueue: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return {
    get active() { return active; },
    get queued() { return queue.length; },
    async run<T>(fn: () => Promise<T>): Promise<T> {
      if (active >= max) {
        if (queue.length >= maxQueue) throw new PngBusyError();
        await new Promise<void>((res) => queue.push(res));
      } else active++;
      try { return await fn(); } finally {
        const next = queue.shift();
        if (next) next(); else active--;
      }
    },
  };
}
const limiter = createLimiter(PNG_MAX_CONCURRENCY, PNG_MAX_QUEUE);

/** Validación completa (estructura + descompresión) con concurrencia global acotada. */
export async function validatePng(buf: Buffer): Promise<PngInfo> {
  // La fase estructural es O(tamaño) ≤ 2 MB y falla rápido sin ocupar cupo del limitador.
  const plan = parseStructure(buf);
  return limiter.run(() => inflateChecked(plan));
}

type Plan = { width: number; height: number; size: number; idat: Buffer[]; expected: number; stride: number };

function parseStructure(buf: Buffer): Plan {
  if (buf.length > PNG_MAX_BYTES) throw new PngError('too_large');
  if (buf.length < SIGNATURE.length + 12 || !buf.subarray(0, 8).equals(SIGNATURE)) throw new PngError('signature');
  let off = 8;
  let width = 0, height = 0, depth = 0, colorType = 0;
  let seenIdat = false, idatEnded = false, seenEnd = false, seenPlte = false;
  const idat: Buffer[] = [];
  let index = 0;
  while (off < buf.length) {
    if (seenEnd) throw new PngError('trailing_bytes');
    if (off + 12 > buf.length) throw new PngError('truncated');
    const len = buf.readUInt32BE(off);
    if (len > 0x7fffffff || off + 12 + len > buf.length) throw new PngError('truncated');
    const typeBuf = buf.subarray(off + 4, off + 8);
    const type = typeBuf.toString('latin1');
    if (!/^[A-Za-z]{4}$/.test(type)) throw new PngError('chunk_type');
    const data = buf.subarray(off + 8, off + 8 + len);
    const crc = buf.readUInt32BE(off + 8 + len);
    if (crc32(Buffer.concat([typeBuf, data])) !== crc) throw new PngError('crc');
    if (!ALLOWED.has(type)) throw new PngError(`chunk_not_allowed:${type}`);
    if (index === 0 && type !== 'IHDR') throw new PngError('ihdr_first');
    if (index > 0 && type === 'IHDR') throw new PngError('ihdr_dup');
    if (type === 'IHDR') {
      if (len !== 13) throw new PngError('ihdr_len');
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      depth = data[8]!; colorType = data[9]!;
      const [comp, filter, interlace] = [data[10], data[11], data[12]];
      if (width < 1 || height < 1 || width > PNG_MAX_SIDE || height > PNG_MAX_SIDE) throw new PngError('dimensions');
      const c = COLOR[colorType];
      if (!c || !c.depths.includes(depth)) throw new PngError('color');
      if (comp !== 0 || filter !== 0) throw new PngError('method');
      if (interlace !== 0) throw new PngError('interlace');
    } else if (type === 'PLTE') {
      if (seenIdat || seenPlte || len === 0 || len % 3 !== 0 || len > 768) throw new PngError('plte');
      seenPlte = true;
    } else if (type === 'IDAT') {
      if (idatEnded) throw new PngError('idat_not_contiguous');
      seenIdat = true; idat.push(data);
    } else if (type === 'IEND') {
      if (len !== 0) throw new PngError('iend');
      seenEnd = true;
    } else if (seenIdat) {
      idatEnded = true;
    }
    if (type !== 'IDAT' && seenIdat) idatEnded = true;
    off += 12 + len; index++;
  }
  if (!seenEnd) throw new PngError('missing_iend');
  if (!seenIdat) throw new PngError('missing_idat');
  if (colorType === 3 && !seenPlte) throw new PngError('missing_plte');
  const bpp = depth * COLOR[colorType]!.channels;
  const stride = 1 + Math.ceil((width * bpp) / 8);
  const expected = height * stride;
  if (expected > PNG_MAX_RAW_BYTES) throw new PngError('pixel_budget');
  return { width, height, size: buf.length, idat, expected, stride };
}

async function inflateChecked(p: Plan): Promise<PngInfo> {
  let raw: Buffer;
  try {
    raw = await inflateAsync(Buffer.concat(p.idat), { maxOutputLength: p.expected + 1 });
  } catch {
    throw new PngError('idat_stream');
  }
  if (raw.length !== p.expected) throw new PngError('idat_size');
  for (let y = 0; y < p.height; y++) {
    if (raw[y * p.stride]! > 4) throw new PngError('filter_type');
  }
  return { width: p.width, height: p.height, size: p.size };
}
