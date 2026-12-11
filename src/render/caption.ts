import { VIDEO } from '../config';
import { fitText, roundRect } from './text';

/**
 * Dezente Bildunterschrift im unteren Drittel. Liegt über dem Bereich, den Messenger und
 * Story-Ansichten meist mit eigenen Bedienelementen verdecken.
 */
export function drawCaption(ctx: CanvasRenderingContext2D, text: string, alpha: number): void {
  if (!text.trim() || alpha <= 0) return;
  const W = VIDEO.width;
  const maxW = W - 2 * 110;
  const { lines, size } = fitText(ctx, text.trim(), 600, maxW, 3, 54, 40);
  const lineH = Math.round(size * 1.28);
  const padX = 34;
  const padY = 22;
  const textW = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const boxW = textW + 2 * padX;
  const boxH = lines.length * lineH + 2 * padY;
  const bottom = VIDEO.height - 330;
  const x = (W - boxW) / 2;
  const y = bottom - boxH;
  // leichtes Hochgleiten beim Einblenden
  const lift = (1 - alpha) * 16;

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = 'rgba(5, 18, 32, 0.55)';
  roundRect(ctx, x, y + lift, boxW, boxH, 22);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 6;
  lines.forEach((l, i) => ctx.fillText(l, W / 2, y + lift + padY + lineH * (i + 0.5)));
  ctx.restore();
}
