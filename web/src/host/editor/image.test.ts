import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compress, fit, isNameOf, measure, SMALL, TARGET } from './image.ts';

const max = { bytes: 500_000, side: 1600 };

test('the size is read from the start of the file', () => {
  const word = (n: number) => [n >> 8, n & 255];
  const long = (n: number) => [...word(n >>> 16), ...word(n & 65535)];
  const png = [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...long(13), 73, 72, 68, 82, ...long(20_000), ...long(9_000)];
  const start = [0xff, 0xd8, 0xff, 0xe1, ...word(6), 1, 2, 3, 4]; // Exif in front of the size
  const size = [0xff, 0xc2, ...word(17), 8, ...word(3000), ...word(4000), 3];
  const cases: [string, number[], ReturnType<typeof measure>][] = [
    ['PNG', png, { jpeg: false, pixels: 180_000_000 }],
    ['JPEG', [...start, ...size], { jpeg: true, pixels: 12_000_000 }],
    ['JPEG with a Huffman table and filling first', [...start, 0xff, 0xc4, ...word(3), 0, 0xff, ...size], { jpeg: true, pixels: 12_000_000 }],
    ['JPEG that ends too early', [...start, 0xff, 0xc0], { jpeg: true }],
    ['a PNG that ends too early', png.slice(0, 20), { jpeg: false }],
    ['something else', [...new TextEncoder().encode('RIFF....WEBPVP8 ............')], { jpeg: false }],
    ['nothing', [], { jpeg: false }],
  ];
  for (const [name, bytes, want] of cases) assert.deepEqual(measure(new Uint8Array(bytes)), want, name);
});

test('the name of a copied file is not text to paste', () => {
  for (const text of ['grafik.png', 'grafik', 'grafik.png\npeta.png', ' grafik.png ']) assert.ok(isNameOf(text, 'grafik.png'), text);
  assert.ok(isNameOf('cafe\u0301.png', 'caf\u00e9.png'), 'a Mac can write é as two characters');
  for (const text of ['', 'Nilai\t80', 'grafik.png menunjukkan', 'lain.png']) assert.ok(!isNameOf(text, 'grafik.png'), text);
});

test('the longest side fits, and nothing is made larger', () => {
  assert.deepEqual(fit(4000, 3000, 1600), [1600, 1200]);
  assert.deepEqual(fit(3000, 4000, 1600), [1200, 1600]);
  assert.deepEqual(fit(300, 200, 1600), [300, 200]);
  assert.deepEqual(fit(9000, 1, 1600), [1600, 1]);
});

/** png and jpeg: how many bytes at the full size and quality. */
async function made(look: { photo: boolean; clear: boolean }, png: number, jpeg: number) {
  const tried: string[] = [];
  const blob = await compress(async (type, side, quality = 1) => {
    tried.push(`${type.slice(6)} ${side} ${quality}`);
    return new Blob([new Uint8Array(Math.round((type === 'image/png' ? png : jpeg * quality) * (side / max.side) ** 2))]);
  }, look, max);
  return { size: blob.size, tried };
}

test('a photo becomes a JPEG, with less quality until it is small enough', async () => {
  const photo = { photo: true, clear: false };
  assert.deepEqual((await made(photo, 1, 200_000)).tried, ['jpeg 1600 0.85']);
  assert.equal((await made(photo, 1, 420_000)).tried.at(-1), 'jpeg 1600 0.65');
  const large = await made(photo, 1, 800_000);
  assert.equal(large.tried.at(-1), 'jpeg 1600 0.55', 'over the target, but the server takes it');
  assert.ok(large.size > TARGET && large.size <= max.bytes);
  const huge = await made(photo, 1, 4_000_000);
  assert.match(huge.tried.at(-1)!, /^jpeg 549 /);
  assert.ok(huge.size <= max.bytes);
});

test('a drawing stays a PNG when that is small, and one that is transparent as long as the server takes it', async () => {
  const drawing = { photo: false, clear: false };
  const clear = { photo: false, clear: true };
  assert.deepEqual((await made(drawing, SMALL, 90_000)).tried, ['png 1600 1']);
  assert.equal((await made(drawing, SMALL + 1, 90_000)).tried.at(-1), 'jpeg 1600 0.85');
  assert.deepEqual((await made(clear, max.bytes, 90_000)).tried, ['png 1600 1']);
  assert.equal((await made(clear, max.bytes + 1, 90_000)).tried.at(-1), 'jpeg 1600 0.85');
});
