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

/**
 * Fernglas: Bild B erscheint in zwei runden Fernglas-Öffnungen, die wachsen, bis sie das Bild füllen.
 * Bild A wird dabei leicht abgedunkelt, wie beim Blick durchs Glas.
 */
export const binoculars: TransitionDef = {
  id: 'binoculars',
  name: 'Fernglas',
  category: 'maritim',
  duration: 1.2,
  fn(ctx, a, b, p, w, h) {
    const cx = w / 2;
    const cy = h * 0.46;
    const k = 0.72; // halber Abstand der Öffnungen relativ zum Radius
    // In der Mitte (oben/unten) ist die Form am schmalsten: dort muss sie am Ende die Bildkante erreichen.
    const rMax = Math.max(cy, h - cy) / Math.sqrt(1 - k * k) + 80;
    // erst kurz durchs Fernglas schauen, dann öffnen
    const grow = 0.16 * smooth(p / 0.25) + 0.84 * easeInOutCubic((p - 0.3) / 0.7);
    const r = Math.max(1, grow * rMax);
    const d = r * k;
    const theta = Math.acos(Math.min(1, d / r)); // Schnittwinkel der Kreise

    ctx.drawImage(a, 0, 0, w, h);
    ctx.fillStyle = `rgba(0, 8, 20, ${0.55 * smooth(p / 0.2)})`;
    ctx.fillRect(0, 0, w, h);
    for (const ox of [-d, d]) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx + ox, cy, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(b, 0, 0, w, h);
      ctx.restore();
    }

    // dunkler Rand des Okulars, nur außen (ohne die Überlappung in der Mitte)
    const rimAlpha = smooth(p / 0.1) * (1 - smooth((p - 0.7) / 0.3));
    if (rimAlpha <= 0) return;
    const outline = new Path2D();
    outline.arc(cx - d, cy, r, theta, Math.PI * 2 - theta);
    outline.arc(cx + d, cy, r, Math.PI + theta, Math.PI - theta + Math.PI * 2);
    outline.closePath();
    ctx.save();
    ctx.globalAlpha = rimAlpha;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 70;
    ctx.stroke(outline);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
    ctx.lineWidth = 16;
    ctx.stroke(outline);
    ctx.restore();
  },
};

/**
 * Leuchtturm: ein Lichtkegel vom linken Bildrand streicht von oben nach unten über das Bild.
 * Wo er vorbeigezogen ist, ist Bild B zu sehen.
 */
export const lighthouse: TransitionDef = {
  id: 'lighthouse',
  name: 'Leuchtturm',
  category: 'maritim',
  duration: 1.4,
  fn(ctx, a, b, p, w, h) {
    // gleichmäßiger Schwenk wie ein echtes Leuchtfeuer, nur sanft an- und auslaufend
    const e = 0.55 * clamp01(p) + 0.45 * smooth(p);
    const ax = -w * 0.35;
    const ay = h * 0.55;
    const far = Math.hypot(w * 1.5, h) + 200;
    const half = 0.16; // halbe Breite des Lichtkegels (rad)
    const from = -1.35 - half * 1.5;
    const to = 1.25 + half * 1.5;
    const ang = from + e * (to - from);

    ctx.drawImage(a, 0, 0, w, h);
    // Nachtstimmung auf Bild A
    ctx.fillStyle = `rgba(0, 10, 30, ${0.35 * Math.sin(Math.PI * clamp01(p))})`;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.arc(ax, ay, far, from - 0.2, ang);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(b, 0, 0, w, h);
    ctx.restore();

    // Lichtkegel als weicher Strahl (konischer Verlauf um die Strahlmitte), verblasst am Ende
    const glow = Math.sin(Math.PI * clamp01(p));
    if (glow <= 0.01) return;
    const span = half / (Math.PI * 2);
    const cone = ctx.createConicGradient(ang - half, ax, ay);
    cone.addColorStop(0, 'rgba(255, 244, 205, 0)');
    cone.addColorStop(span * 0.6, `rgba(255, 244, 205, ${0.35 * glow})`);
    cone.addColorStop(span, `rgba(255, 250, 225, ${0.6 * glow})`);
    cone.addColorStop(span * 1.4, `rgba(255, 244, 205, ${0.35 * glow})`);
    cone.addColorStop(span * 2, 'rgba(255, 244, 205, 0)');
    cone.addColorStop(1, 'rgba(255, 244, 205, 0)');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = cone;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  },
};

/**
 * Kompass: eine Kompassrose erscheint in der Mitte, ihre Nadel dreht sich einmal herum
 * und deckt Bild B wie ein Uhrzeiger auf.
 */
export const compass: TransitionDef = {
  id: 'compass',
  name: 'Kompass',
  category: 'maritim',
  duration: 1.3,
  fn(ctx, a, b, p, w, h) {
    const e = easeInOutCubic(p);
    const cx = w / 2;
    const cy = h * 0.46;
    const far = Math.hypot(w, h);
    const start = -Math.PI / 2; // Nord
    const ang = start + e * Math.PI * 2;

    ctx.drawImage(a, 0, 0, w, h);
    if (e > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, far, start, ang);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(b, 0, 0, w, h);
      ctx.restore();
    }

    const alpha = smooth(p / 0.15) * (1 - smooth((p - 0.8) / 0.2));
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    // Kante des Uhrzeigers
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * far, cy + Math.sin(ang) * far);
    ctx.stroke();

    const R = 170;
    ctx.translate(cx, cy);
    // Scheibe
    ctx.fillStyle = 'rgba(10, 30, 55, 0.55)';
    ctx.beginPath();
    ctx.arc(0, 0, R + 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, R + 30, 0, Math.PI * 2);
    ctx.stroke();
    // Gradstriche
    for (let i = 0; i < 36; i++) {
      const t = (i / 36) * Math.PI * 2;
      const l = i % 9 === 0 ? 26 : 12;
      ctx.lineWidth = i % 9 === 0 ? 5 : 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(t) * (R + 28), Math.sin(t) * (R + 28));
      ctx.lineTo(Math.cos(t) * (R + 28 - l), Math.sin(t) * (R + 28 - l));
      ctx.stroke();
    }
    // Rose: acht Spitzen
    for (let i = 0; i < 8; i++) {
      const t = start + (i / 8) * Math.PI * 2;
      const len = i % 2 === 0 ? R - 10 : (R - 10) * 0.55;
      const wd = i % 2 === 0 ? 30 : 20;
      const tip = [Math.cos(t) * len, Math.sin(t) * len];
      const l1 = [Math.cos(t - Math.PI / 2) * wd, Math.sin(t - Math.PI / 2) * wd];
      const l2 = [Math.cos(t + Math.PI / 2) * wd, Math.sin(t + Math.PI / 2) * wd];
      ctx.fillStyle = 'rgba(245, 245, 240, 0.95)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(tip[0], tip[1]);
      ctx.lineTo(l1[0], l1[1]);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(160, 175, 190, 0.95)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(tip[0], tip[1]);
      ctx.lineTo(l2[0], l2[1]);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', 0, -(R + 70));
    // Nadel
    ctx.rotate(ang + Math.PI / 2);
    ctx.fillStyle = '#e8503a';
    ctx.beginPath();
    ctx.moveTo(0, -(R - 20));
    ctx.lineTo(14, 0);
    ctx.lineTo(-14, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, R - 60);
    ctx.lineTo(14, 0);
    ctx.lineTo(-14, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c9a24a';
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  },
};
