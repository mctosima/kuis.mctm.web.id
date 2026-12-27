// Makes a picture small enough for the phones of a class. It is always drawn anew, so nothing hidden in the file, such as the place where a photo was taken, is sent.

/** What the server accepts. */
export interface Limits {
  bytes: number;
  /** The longest side, in pixels. */
  side: number;
}

/** Larger ones could take all the memory of a phone. A photo of 64 megapixels still fits. */
const HUGE = { bytes: 40_000_000, pixels: 70_000_000 };
/** What a photo should be, so that a whole class loads it quickly. */
export const TARGET = 300_000;
/** Below this, a drawing or screenshot is worth its sharp lines. */
export const SMALL = 150_000;

type Kind = 'image_unreadable' | 'image_huge';
const refuse = (kind: Kind) => ({ kind });

/** What the start of a file says about the picture, before it takes any memory. No size: the browser has to find out. */
export function measure(head: Uint8Array): { jpeg: boolean; pixels?: number } {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const has = (at: number, bytes: number) => at + bytes <= head.length;
  if (has(0, 24) && view.getUint32(0) === 0x89504e47) return { jpeg: false, pixels: view.getUint32(16) * view.getUint32(20) };
  if (!has(0, 2) || view.getUint16(0) !== 0xffd8) return { jpeg: false };
  for (let at = 2; has(at, 9) && head[at] === 0xff; ) {
    const mark = head[at + 1];
    if (mark === 0xff) at++; // filling
    // C0 to CF hold the size, except for three that are something else.
    else if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return { jpeg: true, pixels: view.getUint16(at + 5) * view.getUint16(at + 7) };
    else at += 2 + view.getUint16(at + 2);
  }
  return { jpeg: true };
}

/** Whether pasted text is only the name of the pasted file, as when a file is copied in the Finder of a Mac. The Finder can leave out the ending. */
export function isNameOf(text: string, file: string): boolean {
  const first = text.split(/[\r\n]/, 1)[0].trim().normalize(); // several files: one name on each line
  const name = file.normalize();
  return first !== '' && (first === name || first === name.replace(/\.[^.]+$/, ''));
}

/** The size with this longest side at most. Nothing is made larger. */
export function fit(width: number, height: number, side: number): [number, number] {
  const scale = Math.min(1, side / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

type Encode = (type: 'image/png' | 'image/jpeg', side: number, quality?: number) => Promise<Blob>;

/** Tries until it is small enough. photo: it was a JPEG. clear: parts of it are transparent, which a JPEG cannot be. */
export async function compress(encode: Encode, { photo, clear }: { photo: boolean; clear: boolean }, max: Limits): Promise<Blob> {
  if (!photo) {
    const png = await encode('image/png', max.side);
    if (png.size <= (clear ? max.bytes : Math.min(SMALL, max.bytes))) return png;
  }
  for (let side = max.side; ; side = Math.round(side * 0.7)) {
    let jpeg: Blob;
    for (const quality of [0.85, 0.75, 0.65, 0.55]) {
      jpeg = await encode('image/jpeg', side, quality);
      if (jpeg.size <= Math.min(TARGET, max.bytes)) return jpeg;
    }
    if (jpeg!.size <= max.bytes) return jpeg!;
    if (side < 100) throw refuse('image_unreadable'); // cannot happen with a real picture
  }
}

/** Rejects with a kind of id.editor.image.problems. */
export async function prepare(file: Blob, max: Limits): Promise<Blob> {
  if (file.size > HUGE.bytes) throw refuse('image_huge');
  let picture: ImageBitmap;
  let photo: boolean;
  try {
    const { jpeg, pixels = 0 } = measure(new Uint8Array(await file.slice(0, 1_000_000).arrayBuffer()));
    if (pixels > HUGE.pixels) throw refuse('image_huge');
    photo = jpeg;
    picture = await createImageBitmap(file); // upright, whatever way the phone was held
  } catch (e) {
    throw (e as { kind?: Kind }).kind ? e : refuse('image_unreadable');
  }
  try {
    if (picture.width * picture.height > HUGE.pixels) throw refuse('image_huge');
    const canvas = document.createElement('canvas');
    const pen = canvas.getContext('2d');
    if (!pen) throw refuse('image_unreadable');
    const draw = (side: number, white: boolean) => {
      [canvas.width, canvas.height] = fit(picture.width, picture.height, side); // this also empties it
      if (white) {
        pen.fillStyle = '#fff';
        pen.fillRect(0, 0, canvas.width, canvas.height);
      }
      pen.imageSmoothingQuality = 'high';
      pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    };
    let clear = false;
    if (!photo) {
      draw(max.side, false);
      const { data } = pen.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 3; i < data.length && !clear; i += 4) clear = data[i] < 255;
    }
    const encode: Encode = (type, side, quality) => {
      draw(side, type === 'image/jpeg');
      return new Promise((done, fail) => canvas.toBlob((blob) => (blob?.type === type ? done(blob) : fail(refuse('image_unreadable'))), type, quality));
    };
    return await compress(encode, { photo, clear }, max);
  } finally {
    picture.close();
  }
}
