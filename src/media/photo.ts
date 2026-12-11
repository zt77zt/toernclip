import { FILL_MAX_ASPECT, MAX_PHOTO_EDGE, VIDEO } from '../config';

export interface PreparedPhoto {
  /** Verkleinertes, korrekt gedrehtes Foto. */
  image: ImageBitmap;
  /** Vorgerechneter, unscharfer Hintergrund in 1/4-Auflösung (nur bei breiten Fotos). */
  blurredBg: HTMLCanvasElement | null;
  /** true: Foto füllt das Hochformat (wird beschnitten). false: Foto mittig, unscharfer Hintergrund. */
  fillsFrame: boolean;
}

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
  const bg = new BlurredBackground();
  bg.update(image.width, image.height, (ctx, r) => ctx.drawImage(image, r.x, r.y, r.w, r.h));
  return bg.canvas;
}

/**
 * Unscharfer Hintergrund in 1/4-Auflösung. Bei Fotos einmal berechnet, bei Clips für jedes Bild neu
 * (auf der kleinen Fläche ist das billig).
 */
export class BlurredBackground {
  readonly canvas: HTMLCanvasElement;
  private readonly small: HTMLCanvasElement;
  private readonly sctx: CanvasRenderingContext2D;
  private readonly octx: CanvasRenderingContext2D;

  constructor() {
    const w = VIDEO.width / 4;
    const h = VIDEO.height / 4;
    this.small = Object.assign(document.createElement('canvas'), { width: w, height: h });
    this.canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    this.sctx = this.small.getContext('2d')!;
    this.octx = this.canvas.getContext('2d')!;
  }

  /** draw zeichnet die Quelle (Breite sw, Höhe sh) ins übergebene Rechteck. */
  update(sw: number, sh: number, draw: (ctx: CanvasRenderingContext2D, r: Rect) => void): void {
    const w = this.small.width;
    const h = this.small.height;
    // Erst klein und "cover" zeichnen, dann mit Filter weichzeichnen.
    draw(this.sctx, coverRect(sw, sh, w, h, 1.15));
    const octx = this.octx;
    const small = this.small;
    octx.filter = 'blur(10px) saturate(1.1)';
    // Etwas größer zeichnen, damit die Ränder nach dem Weichzeichnen nicht transparent auslaufen.
    octx.drawImage(small, -20, -20, w + 40, h + 40);
    octx.filter = 'none';
    octx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    octx.fillRect(0, 0, w, h);
  }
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
