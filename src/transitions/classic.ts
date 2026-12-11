import { easeInOutCubic, smooth } from './easing';
import type { TransitionDef } from './types';

/** Zeichnet ein Bild um die Mitte skaliert. */
function drawScaled(ctx: CanvasRenderingContext2D, img: CanvasImageSource, s: number, w: number, h: number): void {
  const sw = w * s;
  const sh = h * s;
  ctx.drawImage(img, (w - sw) / 2, (h - sh) / 2, sw, sh);
}

export const fade: TransitionDef = {
  id: 'fade',
  name: 'Überblenden',
  category: 'klassisch',
  duration: 0.8,
  fn(ctx, a, b, p, w, h) {
    ctx.drawImage(a, 0, 0, w, h);
    ctx.globalAlpha = smooth(p);
    ctx.drawImage(b, 0, 0, w, h);
    ctx.globalAlpha = 1;
  },
};

export const slideLeft: TransitionDef = {
  id: 'slide-left',
  name: 'Schieben ←',
  category: 'klassisch',
  duration: 0.7,
  fn(ctx, a, b, p, w, h) {
    const x = easeInOutCubic(p) * w;
    ctx.drawImage(a, -x, 0, w, h);
    ctx.drawImage(b, w - x, 0, w, h);
  },
};

export const slideUp: TransitionDef = {
  id: 'slide-up',
  name: 'Schieben ↑',
  category: 'klassisch',
  duration: 0.7,
  fn(ctx, a, b, p, w, h) {
    const y = easeInOutCubic(p) * h;
    ctx.drawImage(a, 0, -y, w, h);
    ctx.drawImage(b, 0, h - y, w, h);
  },
};

export const zoom: TransitionDef = {
  id: 'zoom',
  name: 'Zoom',
  category: 'klassisch',
  duration: 0.8,
  fn(ctx, a, b, p, w, h) {
    const e = easeInOutCubic(p);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    drawScaled(ctx, a, 1 + 0.35 * e, w, h);
    ctx.globalAlpha = smooth(p * 1.25 - 0.1);
    drawScaled(ctx, b, 1.35 - 0.35 * e, w, h);
    ctx.globalAlpha = 1;
  },
};
