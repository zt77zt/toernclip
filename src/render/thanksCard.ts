import qrcode from 'qrcode-generator';
import { VIDEO } from '../config';
import { contactLine, type SkipperSettings } from '../skipper';
import { drawCardBackground } from './cards';
import { fitText, font } from './text';
import { smooth } from './timeline';

export const THANKS_SEC = 5;

const qrCache = new Map<string, ReturnType<typeof qrcode>>();

function qrFor(url: string): ReturnType<typeof qrcode> {
  let qr = qrCache.get(url);
  if (!qr) {
    qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    qrCache.set(url, qr);
  }
  return qr;
}

/** Abspann des Gesamtfilms: Dank, QR-Code zur Dankeseite, Kontakt. Der QR-Code steht ruhig, damit man ihn scannen kann. */
export function drawThanksCard(ctx: CanvasRenderingContext2D, s: SkipperSettings, local: number): void {
  const W = VIDEO.width;
  drawCardBackground(ctx, local);
  const base = ctx.globalAlpha;
  const a1 = smooth((local - 0.2) / 0.6);
  const a2 = smooth((local - 0.7) / 0.6);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.globalAlpha = base * a1;
  const t = fitText(ctx, 'Danke für den Törn!', 800, W - 160, 2, 100, 64);
  ctx.font = font(800, t.size);
  ctx.fillStyle = '#ffffff';
  t.lines.forEach((l, i) => ctx.fillText(l, W / 2, 230 + i * t.size * 1.15));
  ctx.font = font(600, 54);
  ctx.fillStyle = '#ffb547';
  ctx.fillText(`Euer Skipper ${s.name.trim() || ''}`.trim(), W / 2, 230 + t.lines.length * t.size * 1.15 + 30);

  const url = s.thanksUrl.trim();
  if (url) {
    ctx.globalAlpha = base * a2;
    const qr = qrFor(url);
    const n = qr.getModuleCount();
    const size = 560;
    const quiet = 4;
    const cell = size / (n + quiet * 2);
    const x0 = (W - size) / 2;
    const y0 = 640;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(x0 - 10, y0 - 10, size + 20, size + 20, 28);
    ctx.fill();
    ctx.fillStyle = '#0b1f33';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (qr.isDark(r, c)) {
          // leicht überlappend zeichnen, damit keine Haarfugen entstehen
          ctx.fillRect(x0 + (c + quiet) * cell, y0 + (r + quiet) * cell, cell + 0.6, cell + 0.6);
        }
      }
    }
    ctx.font = font(600, 46);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('Dem Skipper ein Dankeschön geben', W / 2, y0 + size + 50, W - 100);
  }

  const contact = contactLine(s);
  if (contact) {
    ctx.globalAlpha = base * a2 * 0.9;
    ctx.font = font(500, 40);
    ctx.fillStyle = '#a9bdd0';
    ctx.fillText(contact, W / 2, 1500, W - 100);
  }
  ctx.restore();
}
