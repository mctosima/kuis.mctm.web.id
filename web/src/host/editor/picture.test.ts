import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeWithin, fit } from './picture.ts';

const limits = { bytes: 500_000, side: 1600 };
/** A picture that takes this many bytes for each pixel, and what was tried. */
function encoder(png: number, jpeg: number) {
  const tried: string[] = [];
  const encode = async ({ width, height }: { width: number; height: number }, type: string, quality = 1) => {
    tried.push(`${type.slice(6)} ${width}x${height} ${quality}`);
    return new Blob([new Uint8Array(Math.ceil(width * height * (type === 'image/png' ? png : jpeg * quality)))], { type });
  };
  return { encode, tried };
}

test('fit keeps the shape, and never makes a picture larger', () => {
  assert.deepEqual(fit({ width: 4000, height: 3000 }, 1600), { width: 1600, height: 1200 });
  assert.deepEqual(fit({ width: 3000, height: 4000 }, 1600), { width: 1200, height: 1600 });
  assert.deepEqual(fit({ width: 1600, height: 1 }, 1600), { width: 1600, height: 1 });
  assert.deepEqual(fit({ width: 40, height: 30 }, 1600), { width: 40, height: 30 });
  assert.deepEqual(fit({ width: 9000, height: 2 }, 1600), { width: 1600, height: 1 }, 'a line stays at least one pixel');
});
test('a diagram stays a PNG when it fits', async () => {
  const { encode, tried } = encoder(0.1, 0.5);
  assert.equal((await encodeWithin({ width: 2000, height: 1000 }, true, limits, encode))?.type, 'image/png');
  assert.deepEqual(tried, ['png 1600x800 1']);
});
test('a photo is never tried as PNG', async () => {
  const { encode, tried } = encoder(0.1, 0.2);
  assert.equal((await encodeWithin({ width: 4000, height: 3000 }, false, limits, encode))?.type, 'image/jpeg');
  assert.deepEqual(tried, ['jpeg 1600x1200 0.9']);
});
test('what is too large loses quality first, and then size', async () => {
  const { encode, tried } = encoder(9, 0.7);
  const blob = await encodeWithin({ width: 4000, height: 3000 }, true, limits, encode);
  assert.ok(blob && blob.size <= limits.bytes);
  assert.deepEqual(tried, ['png 1600x1200 1', ...[0.9, 0.8, 0.7, 0.6].map((q) => `jpeg 1600x1200 ${q}`), ...[0.9, 0.8, 0.7, 0.6].map((q) => `jpeg 1200x900 ${q}`)]);
});
test('it ends, also when nothing fits or nothing can be made', async () => {
  assert.equal(await encodeWithin({ width: 4000, height: 3000 }, true, { bytes: 10, side: 1600 }, encoder(9, 9).encode), null);
  assert.equal(await encodeWithin({ width: 4000, height: 3000 }, true, limits, async () => null), null);
  assert.equal(await encodeWithin({ width: 1, height: 1 }, true, { bytes: 0, side: 1600 }, encoder(9, 9).encode), null);
});
