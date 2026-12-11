import { MAX_PHOTO_EDGE, VIDEO } from '../config';

export interface PreparedPhoto {
  /** Verkleinertes, korrekt gedrehtes Foto. */
  image: ImageBitmap;
  /** Vorgerechneter, unscharfer Hintergrund in 1/4-Auflösung (nur bei breiten Fotos). */
  blurredBg: HTMLCanvasElement | null;
  /** true: Foto füllt das Hochformat (wird beschnitten). false: Foto mittig, unscharfer Hintergrund. */
  fillsFrame: boolean;
}

/**
 * Ab diesem Seitenverhältnis (Breite/Höhe) wird ein Foto nicht mehr auf 9:16 beschnitten,
 * sondern vollständig auf unscharfem Hintergrund gezeigt. 9:16 = 0,5625, 3:4 = 0,75.
 * Annahme: Hochkant-Fotos (3:4) werden beschnitten, quadratische und breite Fotos nicht.
 */
const FILL_MAX_ASPECT = 0.8;

export async function preparePhoto(file: Blob): Promise<PreparedPhoto> {
  // createImageBitmap berücksichtigt die EXIF-Drehung (Standard 'from-image').
  let image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const longEdge = Math.max(image.width, image.height);
  if (longEdge > MAX_PHOTO_EDGE) {
    const s = MAX_PHOTO_EDGE / longEdge;
    const resized = await createImageBitmap(image, {
      resizeWidth: Math.round(image.width * s),
      resizeHeight: Math.round(image.height * s),
      resizeQuality: 'high',
    });
    image.close();
    image = resized;
  }

  const aspect = image.width / image.height;
  const fillsFrame = aspect <= FILL_MAX_ASPECT;
  return { image, fillsFrame, blurredBg: fillsFrame ? null : makeBlurredBackground(image) };
}

function makeBlurredBackground(image: ImageBitmap): HTMLCanvasElement {
  const w = VIDEO.width / 4;
  const h = VIDEO.height / 4;

  // Erst klein und "cover" zeichnen, dann mit Filter weichzeichnen.
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const sctx = small.getContext('2d')!;
  const r = coverRect(image.width, image.height, w, h, 1.15);
  sctx.drawImage(image, r.x, r.y, r.w, r.h);

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d')!;
  octx.filter = 'blur(10px) saturate(1.1)';
  // Etwas größer zeichnen, damit die Ränder nach dem Weichzeichnen nicht transparent auslaufen.
  octx.drawImage(small, -20, -20, w + 40, h + 40);
  octx.filter = 'none';
  octx.fillStyle = 'rgba(0, 0, 0, 0.25)';
  octx.fillRect(0, 0, w, h);
  return out;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Rechteck, das (sw x sh) so skaliert, dass es (dw x dh) ganz bedeckt, mittig. */
export function coverRect(sw: number, sh: number, dw: number, dh: number, extra = 1): Rect {
  const s = Math.max(dw / sw, dh / sh) * extra;
  const w = sw * s;
  const h = sh * s;
  return { x: (dw - w) / 2, y: (dh - h) / 2, w, h };
}

/** Rechteck, das (sw x sh) vollständig in (dw x dh) einpasst, mittig. */
export function containRect(sw: number, sh: number, dw: number, dh: number, extra = 1): Rect {
  const s = Math.min(dw / sw, dh / sh) * extra;
  const w = sw * s;
  const h = sh * s;
  return { x: (dw - w) / 2, y: (dh - h) / 2, w, h };
}
