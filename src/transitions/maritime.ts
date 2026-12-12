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

/** Feste Pseudo-Zufallszahlen, damit jeder Durchlauf (und jedes Bild des Exports) gleich aussieht. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface Drop {
  x: number;
  y: number;
  t0: number;
  r: number;
}
const dropCache = new Map<string, { drops: Drop[]; specks: Drop[] }>();
function sprayDrops(w: number, h: number) {
  const key = `${w}x${h}`;
  let d = dropCache.get(key);
  if (!d) {
    const rand = rng(7);
    const cols = 6;
    const rows = 10;
    const cw = w / cols;
    const ch = h / rows;
    const drops: Drop[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = (c + 0.5 + (rand() - 0.5) * 0.7) * cw;
        const y = (r + 0.5 + (rand() - 0.5) * 0.7) * ch;
        // Gischt steigt von unten auf: unten früher, mit etwas Zufall
        drops.push({ x, y, t0: 0.42 * (y / h) * -1 + 0.42 + rand() * 0.16, r: Math.hypot(cw, ch) * (0.95 + rand() * 0.3) });
      }
    }
    const specks: Drop[] = [];
    for (let i = 0; i < 46; i++) specks.push({ x: rand() * w, y: h * (0.5 + rand() * 0.7), t0: rand() * 0.4, r: 4 + rand() * 9 });
    d = { drops, specks };
    dropCache.set(key, d);
  }
  return d;
}

/**
 * Gischt: Bild B erscheint in vielen Wassertropfen, die von unten aufspritzen, wachsen und ineinanderlaufen.
 */
export const spray: TransitionDef = {
  id: 'spray',
  name: 'Gischt',
  category: 'maritim',
  duration: 1.2,
  fn(ctx, a, b, p, w, h) {
    const { drops, specks } = sprayDrops(w, h);
    const grow = 0.48;
    ctx.drawImage(a, 0, 0, w, h);
    const area = new Path2D();
    const rims: { x: number; y: number; r: number; k: number }[] = [];
    for (const d of drops) {
      const k = (p - d.t0) / grow;
      if (k <= 0) continue;
      const r = d.r * easeInOutCubic(Math.min(1, k));
      area.moveTo(d.x + r, d.y);
      area.arc(d.x, d.y, r, 0, Math.PI * 2);
      if (k < 1) rims.push({ x: d.x, y: d.y, r, k });
    }
    ctx.save();
    ctx.clip(area);
    ctx.drawImage(b, 0, 0, w, h);
    ctx.restore();
    // zum Schluss sicher ganz auf B
    const finish = smooth((p - 0.88) / 0.12);
    if (finish > 0) {
      ctx.globalAlpha = finish;
      ctx.drawImage(b, 0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    // Schaumränder der wachsenden Tropfen
    ctx.save();
    for (const r of rims) {
      if (r.k > 0.6) continue;
      const f = 1 - r.k / 0.6;
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.8 * f * f})`;
      ctx.lineWidth = 2 + 6 * f;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Spritzer, die nach oben fliegen
    for (const s of specks) {
      const k = (p - s.t0) / 0.6;
      if (k <= 0 || k >= 1) continue;
      ctx.fillStyle = `rgba(255, 255, 255, ${0.85 * Math.sin(Math.PI * k)})`;
      ctx.beginPath();
      ctx.arc(s.x + Math.sin(k * 3 + s.x) * 30, s.y - k * h * 0.6, s.r * (1 - k * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  },
};

/** Zeichnet ein Bild in waagerechten Streifen, jeweils seitlich versetzt (Wasserverzerrung). */
function drawWobbly(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  w: number,
  h: number,
  scale: number,
  amp: number,
  phase: number,
): void {
  const sw = w * scale;
  const x0 = (w - sw) / 2;
  const cy = h / 2;
  if (amp < 0.5) {
    ctx.drawImage(img, x0, cy - cy * scale, sw, h * scale);
    return;
  }
  const strip = 12;
  const pad = Math.ceil(amp) + 2;
  for (let y = 0; y < h; y += strip) {
    const off = amp * Math.sin(y / 70 + phase) + amp * 0.4 * Math.sin(y / 23 - phase * 1.7);
    // etwas breiter zeichnen, damit an den Rändern keine Lücken entstehen
    ctx.drawImage(img, 0, y, w, strip, x0 + off - pad, cy + (y - cy) * scale, sw + pad * 2, strip * scale + 1);
  }
}

const bubbleCache = new Map<string, Drop[]>();

/**
 * Eintauchen: Bild A taucht mit Wasserverzerrung und Blaufärbung ab (die Kamera sinkt hinein),
 * Luftblasen steigen auf, und Bild B taucht aus dem Blau wieder klar auf.
 */
export const dive: TransitionDef = {
  id: 'dive',
  name: 'Eintauchen',
  category: 'maritim',
  duration: 1.4,
  fn(ctx, a, b, p, w, h) {
    const phase = p * 9;
    // Tiefe 0..1..0: schnell abtauchen, gegen Ende wieder klar
    const depth = p < 0.5 ? smooth(p / 0.5) : 1 - smooth((p - 0.5) / 0.4);
    const mixB = smooth((p - 0.38) / 0.26);

    ctx.fillStyle = '#06324f';
    ctx.fillRect(0, 0, w, h);
    if (mixB < 1) {
      ctx.globalAlpha = 1 - mixB;
      drawWobbly(ctx, a, w, h, 1 + 0.18 * easeInOutCubic(clamp01(p / 0.6)), 26 * depth, phase);
    }
    if (mixB > 0) {
      ctx.globalAlpha = mixB;
      drawWobbly(ctx, b, w, h, 1 + 0.14 * (1 - easeInOutCubic(clamp01((p - 0.4) / 0.6))), 26 * depth, phase + 2);
    }
    ctx.globalAlpha = 1;

    // Wasserfarbe: oben heller, unten dunkler
    if (depth > 0.01) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, `rgba(40, 140, 190, ${0.45 * depth})`);
      g.addColorStop(1, `rgba(3, 30, 60, ${0.7 * depth})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    // Luftblasen
    const key = `${w}x${h}`;
    let bubbles = bubbleCache.get(key);
    if (!bubbles) {
      const rand = rng(11);
      bubbles = Array.from({ length: 34 }, () => ({ x: rand() * w, y: h * (0.4 + rand() * 0.8), t0: rand() * 0.45, r: 8 + rand() * 26 }));
      bubbleCache.set(key, bubbles);
    }
    ctx.save();
    for (const bb of bubbles) {
      const k = (p - bb.t0) / 0.55;
      if (k <= 0 || k >= 1) continue;
      const x = bb.x + Math.sin(k * 6 + bb.x) * 20;
      const y = bb.y - k * h * 0.75;
      const al = Math.sin(Math.PI * k);
      ctx.strokeStyle = `rgba(220, 245, 255, ${0.8 * al})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, bb.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = `rgba(255, 255, 255, ${0.6 * al})`;
      ctx.beginPath();
      ctx.arc(x - bb.r * 0.35, y - bb.r * 0.35, bb.r * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  },
};
