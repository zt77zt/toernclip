import { VIDEO } from '../config';
import { containRect, coverRect, type PreparedPhoto } from '../media/photo';

/** Stärke der Zoombewegung (Ken-Burns). 0,08 = 8 % über die Dauer eines Bildes. */
const ZOOM_AMOUNT = 0.08;
/** Maximaler Schwenk in Pixeln (bei Fotos, die das Bild füllen). */
const PAN_PX = 40;

/**
 * Zeichnet ein Foto mit sanfter Zoombewegung.
 * @param local Fortschritt 0..1 innerhalb der Anzeigedauer dieses Fotos
 * @param variant bestimmt Richtung von Zoom und Schwenk (abwechselnd je Foto)
 */
export function drawPhoto(ctx: CanvasRenderingContext2D, p: PreparedPhoto, local: number, variant: number): void {
  const W = VIDEO.width;
  const H = VIDEO.height;
  const e = easeInOut(local);
  const zoomIn = variant % 2 === 0;
  const zoom = 1 + ZOOM_AMOUNT * (zoomIn ? e : 1 - e);
  const panDir = variant % 4 < 2 ? 1 : -1;
  const pan = (e - 0.5) * 2 * PAN_PX * panDir;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (p.fillsFrame) {
    const r = coverRect(p.image.width, p.image.height, W, H, zoom);
    // Schwenk nur so weit, wie Bildrand vorhanden ist.
    const maxPanX = Math.max(0, (r.w - W) / 2);
    const dx = clamp(pan, -maxPanX, maxPanX);
    ctx.drawImage(p.image, r.x + dx, r.y, r.w, r.h);
    return;
  }

  // Breites Foto: unscharfer Hintergrund + vollständiges Foto in der Mitte.
  if (p.blurredBg) {
    const bz = 1 + ZOOM_AMOUNT * 0.5 * e;
    const bw = W * bz;
    const bh = H * bz;
    ctx.drawImage(p.blurredBg, (W - bw) / 2, (H - bh) / 2, bw, bh);
  }
  const r = containRect(p.image.width, p.image.height, W, H, zoom);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 40;
  ctx.drawImage(p.image, r.x, r.y + pan * 0.3, r.w, r.h);
  ctx.restore();
}

function easeInOut(x: number): number {
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
