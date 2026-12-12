import { VIDEO } from '../config';
import { fitText, font, roundRect } from './text';

/**
 * Dezente Bildunterschrift im unteren Drittel. Liegt über dem Bereich, den Messenger und
 * Story-Ansichten meist mit eigenen Bedienelementen verdecken.
 */
export function drawCaption(ctx: CanvasRenderingContext2D, text: string[], alpha: number): void {
  if (!text[0]?.trim() || alpha <= 0) return;
  const W = VIDEO.width;
  const maxW = W - 2 * 110;
  const two = text.length > 1 && Boolean(text[1]?.trim());
  const main = fitText(ctx, text[0].trim(), 600, maxW, two ? 2 : 3, 54, 40);
  const mainW = Math.max(...main.lines.map((l) => ctx.measureText(l).width));
  const sub = two ? fitText(ctx, text[1].trim(), 400, maxW, 2, 42, 32) : { lines: [], size: 0 };
  ctx.font = 'italic ' + font(400, sub.size || 40);
  const subW = sub.lines.length ? Math.max(...sub.lines.map((l) => ctx.measureText(l).width)) : 0;
  const lineH = Math.round(main.size * 1.28);
  const subH = Math.round(sub.size * 1.3);
  const gap = two ? 8 : 0;
  const padX = 34;
  const padY = 22;
  const boxW = Math.max(mainW, subW) + 2 * padX;
  const boxH = main.lines.length * lineH + gap + sub.lines.length * subH + 2 * padY;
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
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = '#ffffff';
  ctx.font = font(600, main.size);
  main.lines.forEach((l, i) => ctx.fillText(l, W / 2, y + lift + padY + lineH * (i + 0.5)));
  if (two) {
    ctx.fillStyle = '#c9d7e4';
    ctx.font = 'italic ' + font(400, sub.size);
    const y2 = y + lift + padY + main.lines.length * lineH + gap;
    sub.lines.forEach((l, i) => ctx.fillText(l, W / 2, y2 + subH * (i + 0.5)));
  }
  ctx.restore();
}
