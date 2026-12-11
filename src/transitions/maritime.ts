import { clamp01, easeInOutCubic, smooth } from './easing';
import type { TransitionDef } from './types';

/**
 * Welle: Bild B steigt von unten wie die Flut ins Bild, mit Schaumkrone an der Wasserlinie.
 */
export const wave: TransitionDef = {
  id: 'wave',
  name: 'Welle',
  category: 'maritim',
  duration: 1.1,
  fn(ctx, a, b, p, w, h) {
    const e = easeInOutCubic(p);
    const amp = 70;
    // Wasserlinie startet unterhalb des Bildes und endet oberhalb, damit Anfang und Ende sauber sind.
    const level = h + amp * 2 - e * (h + amp * 4);
    const yAt = (x: number) =>
      level + amp * Math.sin((x / w) * Math.PI * 3 + p * 7) + amp * 0.45 * Math.sin((x / w) * Math.PI * 6.6 - p * 5);

    const line = new Path2D();
    for (let x = 0; x <= w; x += 12) {
      if (x === 0) line.moveTo(x, yAt(x));
      else line.lineTo(x, yAt(x));
    }
    const area = new Path2D(line);
    area.lineTo(w, h + 10);
    area.lineTo(0, h + 10);
    area.closePath();

    ctx.drawImage(a, 0, 0, w, h);
    ctx.save();
    ctx.clip(area);
    ctx.drawImage(b, 0, 0, w, h);
    // leichter Wasserschleier direkt unter der Linie
    const g = ctx.createLinearGradient(0, level - amp, 0, level + 260);
    g.addColorStop(0, 'rgba(120, 190, 230, 0.35)');
    g.addColorStop(1, 'rgba(120, 190, 230, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, level - amp * 2, w, 260 + amp * 3);
    ctx.restore();

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 12;
    ctx.stroke(line);
    ctx.translate(0, 26);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 6;
    ctx.stroke(line);
    ctx.restore();
  },
};

/**
 * Segelwischer: eine gebauchte Kante wie das Achterliek eines Segels fegt von links nach rechts über das Bild.
 */
export const sail: TransitionDef = {
  id: 'sail',
  name: 'Segelwischer',
  category: 'maritim',
  duration: 1.0,
  fn(ctx, a, b, p, w, h) {
    const e = easeInOutCubic(p);
    const bulge = 260; // Bauch des Segels
    const tilt = 220; // Neigung: oben weiter vorn als unten
    const x0 = -bulge - tilt + e * (w + 2 * (bulge + tilt));
    // Kante: oben (Kopf) bei x0+tilt, unten (Hals) bei x0-tilt, dazwischen gebaucht nach rechts.
    const edge = new Path2D();
    edge.moveTo(x0 + tilt, -10);
    edge.quadraticCurveTo(x0 + bulge * 2, h * 0.45, x0 - tilt, h + 10);

    const area = new Path2D(edge);
    area.lineTo(-10, h + 10);
    area.lineTo(-10, -10);
    area.closePath();

    ctx.drawImage(a, 0, 0, w, h);
    ctx.save();
    ctx.clip(area);
    ctx.drawImage(b, 0, 0, w, h);
    ctx.restore();

    // Schatten und helles Liek
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.lineWidth = 46;
    ctx.stroke(edge);
    ctx.strokeStyle = 'rgba(250, 250, 245, 0.95)';
    ctx.lineWidth = 14;
    ctx.stroke(edge);
    ctx.restore();
  },
};

/**
 * Bullauge: Bild B öffnet sich in einem runden Messingrahmen aus der Bildmitte.
 */
export const porthole: TransitionDef = {
  id: 'porthole',
  name: 'Bullauge',
  category: 'maritim',
  duration: 1.1,
  fn(ctx, a, b, p, w, h) {
    const e = easeInOutCubic(p);
    const cx = w / 2;
    const cy = h * 0.46;
    const maxR = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy)) + 60;
    const r = Math.max(1, e * maxR);

    ctx.drawImage(a, 0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(b, 0, 0, w, h);
    ctx.restore();

    // Messingring, verblasst gegen Ende
    const ringAlpha = 1 - smooth((p - 0.75) / 0.25);
    if (ringAlpha <= 0) return;
    const ringW = 34 + 20 * clamp01(e * 2);
    ctx.save();
    ctx.globalAlpha = ringAlpha;
    const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    g.addColorStop(0, '#f1d48a');
    g.addColorStop(0.5, '#b8893b');
    g.addColorStop(1, '#7a5520');
    ctx.strokeStyle = g;
    ctx.lineWidth = ringW;
    ctx.beginPath();
    ctx.arc(cx, cy, r + ringW / 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(60, 40, 10, 0.6)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 2, 0, Math.PI * 2);
    ctx.stroke();
    // Nieten
    ctx.fillStyle = '#5c3f14';
    const n = 12;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + 0.2;
      const rr = r + ringW / 2;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr, ringW * 0.13, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  },
};
