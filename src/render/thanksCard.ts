import qrcode from 'qrcode-generator';
import { VIDEO } from '../config';
import { contactLine, type SkipperSettings } from '../skipper';
import { drawCardBackground } from './cards';
import { fitText, font } from './text';
import { smooth } from './timeline';
import { FilmText, thanksUrlFor } from '../i18n';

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
export function drawThanksCard(ctx: CanvasRenderingContext2D, s: SkipperSettings, local: number, ft: FilmText = new FilmText()): void {
  const W = VIDEO.width;
  drawCardBackground(ctx, local);
  const base = ctx.globalAlpha;
  const a1 = smooth((local - 0.2) / 0.6);
  const a2 = smooth((local - 0.7) / 0.6);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.globalAlpha = base * a1;
  const title = ft.t('thanks');
  const two = title.length > 1;
  const t = fitText(ctx, title[0], 800, W - 160, 2, two ? 88 : 100, 60);
  ctx.font = font(800, t.size);
  ctx.fillStyle = '#ffffff';
  const top = two ? 190 : 230;
  t.lines.forEach((l, i) => ctx.fillText(l, W / 2, top + i * t.size * 1.15));
  let y = top + t.lines.length * t.size * 1.15;
  const subTitle = title[1];
  if (subTitle) {
    const t2 = fitText(ctx, subTitle, 600, W - 160, 2, 54, 40);
    ctx.font = 'italic ' + font(600, t2.size);
    ctx.fillStyle = '#c9d7e4';
    t2.lines.forEach((l, i) => ctx.fillText(l, W / 2, y + 12 + i * t2.size * 1.15));
    y += 12 + t2.lines.length * t2.size * 1.15;
  }
  ctx.font = font(600, 50);
  ctx.fillStyle = '#ffb547';
  ctx.fillText(ft.line('skipper', s.name.trim()).trim(), W / 2, y + 26, W - 100);

  const url = thanksUrlFor(s.thanksUrl, ft.pageLang);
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
    const qrText = ft.t('qr');
    ctx.font = font(600, 46);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(qrText[0], W / 2, y0 + size + 50, W - 100);
    if (qrText[1]) {
      ctx.font = 'italic ' + font(500, 40);
      ctx.fillStyle = '#c9d7e4';
      ctx.fillText(qrText[1], W / 2, y0 + size + 112, W - 100);
    }
  }

  const contact = contactLine(s);
  if (contact) {
    ctx.globalAlpha = base * a2 * 0.9;
    ctx.font = font(500, 40);
    ctx.fillStyle = '#a9bdd0';
    ctx.fillText(contact, W / 2, 1530, W - 100);
  }
  ctx.restore();
}
