import type { VideoSample } from 'mediabunny';
import { VIDEO } from '../config';
import { BlurredBackground, containRect, coverRect } from '../media/photo';

let bg: BlurredBackground | null = null;

/**
 * Wie ein Querformat-Clip ins Hochformat kommt:
 * pan = füllend, Ausschnitt wandert langsam quer übers Bild; center = füllend, fester Mittelausschnitt;
 * full = ganzes Bild auf unscharfem Hintergrund.
 */
export type ClipFit = 'pan' | 'center' | 'full';
export const CLIP_FITS: { id: ClipFit; label: string }[] = [
  { id: 'pan', label: '↔️ Füllend mit Schwenk' },
  { id: 'center', label: '⏹️ Füllend, Bildmitte' },
  { id: 'full', label: '🖼️ Ganzes Bild' },
];

/** Höchste Schwenkgeschwindigkeit in Ausgabepixeln pro Sekunde, damit kurze Clips nicht hetzen. */
const PAN_PX_PER_SEC = 80;

/**
 * Zeichnet ein Clipbild. Hochformat füllt immer. Querformat je nach fit.
 * progress 0..1 über die Cliplänge, duration in Sekunden, reverse = Schwenk von rechts nach links.
 */
export function drawClipFrame(
  ctx: CanvasRenderingContext2D,
  sample: VideoSample,
  width: number,
  height: number,
  fillsFrame: boolean,
  fit: ClipFit = 'full',
  progress = 0,
  duration = 0,
  reverse = false,
): void {
  const W = VIDEO.width;
  const H = VIDEO.height;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (fillsFrame || fit !== 'full') {
    const r = coverRect(width, height, W, H);
    if (!fillsFrame && fit === 'pan') {
      const room = Math.max(0, r.w - W);
      const travel = Math.min(room * 0.9, PAN_PX_PER_SEC * duration);
      const p = Math.min(1, Math.max(0, progress));
      const e = p * p * (3 - 2 * p); // sanft an- und auslaufen
      const off = (e - 0.5) * travel * (reverse ? -1 : 1);
      r.x -= off;
    }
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
