import type { VideoSample } from 'mediabunny';
import { VIDEO } from '../config';
import { BlurredBackground, containRect, coverRect } from '../media/photo';

let bg: BlurredBackground | null = null;

/** Zeichnet ein Clipbild: Hochformat füllend, Querformat ganz auf unscharfem Hintergrund. */
export function drawClipFrame(
  ctx: CanvasRenderingContext2D,
  sample: VideoSample,
  width: number,
  height: number,
  fillsFrame: boolean,
): void {
  const W = VIDEO.width;
  const H = VIDEO.height;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (fillsFrame) {
    const r = coverRect(width, height, W, H);
    sample.draw(ctx, r.x, r.y, r.w, r.h);
    return;
  }

  bg ??= new BlurredBackground();
  bg.update(width, height, (c, r) => sample.draw(c, r.x, r.y, r.w, r.h));
  ctx.drawImage(bg.canvas, 0, 0, W, H);

  const r = containRect(width, height, W, H);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 40;
  sample.draw(ctx, r.x, r.y, r.w, r.h);
  ctx.restore();
}
