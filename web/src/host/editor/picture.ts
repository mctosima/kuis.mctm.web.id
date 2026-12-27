// Makes any picture that the browser can draw small enough for the server. It is always drawn anew, also when it is small already, so hidden data such as the
// place where a photo was taken never leaves the device.
import type { Problem } from '../../api.ts';
import type { ImageRules } from '../../types.ts';

interface Size {
  width: number;
  height: number;
}
type Type = 'image/png' | 'image/jpeg';
type Encode = (size: Size, type: Type, quality?: number) => Promise<Blob | null>;

/** Not image/*: then an iPhone would send its own HEIC photos instead of turning them into JPEG. */
export const accepted = 'image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp';

/** With its longest side at most this long, never larger than it is. */
export function fit({ width, height }: Size, side: number): Size {
  const scale = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const QUALITIES = [0.9, 0.8, 0.7, 0.6];
const SMALLEST = 300;

/** The best version that is within the limits, or null. sharp: try PNG first, which keeps the lines and letters of a diagram or a screenshot clean. */
export async function encodeWithin(size: Size, sharp: boolean, { bytes, side }: Pick<ImageRules, 'bytes' | 'side'>, encode: Encode): Promise<Blob | null> {
  const good = (blob: Blob | null) => blob !== null && blob.size <= bytes;
  const whole = fit(size, side);
  if (sharp) {
    const png = await encode(whole, 'image/png');
    if (good(png)) return png;
  }
  for (let longest = Math.max(whole.width, whole.height); ; longest = Math.round(longest * 0.75)) {
    for (const quality of QUALITIES) {
      const jpeg = await encode(fit(size, longest), 'image/jpeg', quality);
      if (good(jpeg)) return jpeg;
    }
    if (longest <= SMALLEST) return null;
  }
}

/** Rejects with a Problem. */
export async function shrink(file: Blob, limits: Pick<ImageRules, 'bytes' | 'side'>): Promise<Blob> {
  // It turns a photo upright, as its hidden data says.
  const picture = await createImageBitmap(file).catch(() => {
    throw { kind: 'image_unreadable' } satisfies Problem;
  });
  try {
    const canvas = document.createElement('canvas');
    const encode: Encode = ({ width, height }, type, quality) => {
      Object.assign(canvas, { width, height });
      const pen = canvas.getContext('2d')!;
      // JPEG has no transparency, and black lines on a transparent ground could not be seen on a dark phone.
      pen.fillStyle = '#fff';
      pen.fillRect(0, 0, width, height);
      pen.imageSmoothingQuality = 'high';
      pen.drawImage(picture, 0, 0, width, height);
      return new Promise((done) => canvas.toBlob(done, type, quality));
    };
    const small = await encodeWithin(picture, file.type !== 'image/jpeg', limits, encode);
    if (!small) throw { kind: 'image_too_large' } satisfies Problem;
    return small;
  } finally {
    picture.close();
  }
}
