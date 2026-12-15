/**
 * Wolkenflug: Flug durch Wolkenschichten. Bild A zoomt heran, Wolkenschichten kommen auf die Kamera zu und ziehen
 * vorbei, mitten im Übergang ist alles weiß (wie in der Wolke, dort wechselt das Bild), dann wird Bild B frei.
 * Canvas 2D. Die Wolkenschichten kommen aus Rauschfeldern (fbm mit Verwirbelung), werden einmal klein (1/4)
 * gerechnet und danach nur noch skaliert gezeichnet.
 */
import { fbm } from './art';
import { clamp01, smooth } from './easing';
import type { TransitionDef } from './types';

const sstep = (e0: number, e1: number, x: number) => smooth((x - e0) / (e1 - e0));
const easeIn = (x: number) => {
  const c = clamp01(x);
  return c * c * c;
};
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);

// Licht- und Schattenfarbe der Wolken
const LIT = [255, 253, 248];
const SHADE = [176, 190, 210];

// ---------------------------------------------------------------- Nebel (Innenseite der Wolke)

const fogCache = new Map<string, HTMLCanvasElement>();
/** Deckende, leicht wolkige Weißfläche in Viertelgröße; wird hochskaliert und ist dadurch weich. */
function fog(w: number, h: number): HTMLCanvasElement {
  const k = `${w}x${h}`;
  let c = fogCache.get(k);
  if (c) return c;
  const fw = Math.max(8, Math.round(w / 4));
  const fh = Math.max(8, Math.round(h / 4));
  c = Object.assign(document.createElement('canvas'), { width: fw, height: fh });
  const g = c.getContext('2d')!;
  const img = g.createImageData(fw, fh);
  const d = img.data;
  const s = 4 / w;
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      const n = fbm(x * s * 3.2 + 5.1, y * s * 3.2 + 2.7, 5);
      const lit = clamp01(0.55 + (n - 0.5) * 1.6 + (1 - y / fh) * 0.25);
      const i = (y * fw + x) * 4;
      d[i] = 222 + (LIT[0] - 222) * lit;
      d[i + 1] = 230 + (LIT[1] - 230) * lit;
      d[i + 2] = 241 + (LIT[2] - 241) * lit;
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  fogCache.set(k, c);
  return c;
}

/** Dichtefeld (fbm mit leichter Verwirbelung), Werte etwa 0..1. Einmal gerechnet. */
const densFields = new Map<string, Float32Array>();
function density(key: string, fw: number, fh: number, freq: number, seed: number): Float32Array {
  const k = `${key}:${fw}x${fh}`;
  let f = densFields.get(k);
  if (f) return f;
  f = new Float32Array(fw * fh);
  const sx = seed * 13.7;
  const sy = seed * 7.9;
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      const wx = fbm(x * freq * 0.7 + sy, y * freq * 0.7 + sx, 2) - 0.5;
      const wy = fbm(x * freq * 0.7 + sx + 40, y * freq * 0.7 + sy + 40, 2) - 0.5;
      const v = fbm((x + wx * 40) * freq + sx, (y + wy * 40) * freq + sy, 6);
      f[y * fw + x] = clamp01((v - 0.28) / 0.44);
    }
  }
  densFields.set(k, f);
  return f;
}

/** Wolkenfarbe: oben hell (Licht), unten bläulicher Schatten; lit 0..1 */
function shadePx(d: Uint8ClampedArray, i: number, lit: number, a: number) {
  d[i] = SHADE[0] + (LIT[0] - SHADE[0]) * lit;
  d[i + 1] = SHADE[1] + (LIT[1] - SHADE[1]) * lit;
  d[i + 2] = SHADE[2] + (LIT[2] - SHADE[2]) * lit;
  d[i + 3] = a * 255;
}

/** Bild in voller Größe, um die Mitte skaliert */
function drawScaled(ctx: CanvasRenderingContext2D, img: CanvasImageSource, w: number, h: number, s: number) {
  ctx.drawImage(img, (w - w * s) / 2, (h - h * s) / 2, w * s, h * s);
}

// ---------------------------------------------------------------- Wolkenschichten

const texCache = new Map<string, HTMLCanvasElement>();
/** Wolkenschicht mit Lücken, ganze Bildfläche, Viertelgröße. */
function cloudTex(w: number, h: number, seed: number): HTMLCanvasElement {
  const k = `${seed}:${w}x${h}`;
  let c = texCache.get(k);
  if (c) return c;
  const mw = Math.max(16, Math.round(w / 4));
  const mh = Math.max(16, Math.round(h / 4));
  const D = density(`tex${seed}`, mw, mh, 0.012, seed);
  c = Object.assign(document.createElement('canvas'), { width: mw, height: mh });
  const g = c.getContext('2d')!;
  const img = g.createImageData(mw, mh);
  const d = img.data;
  const cx = mw / 2;
  const cy = mh / 2;
  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      const v = D[y * mw + x];
      // zur Mitte hin dünner: man fliegt durch eine Lücke
      const r = Math.hypot((x - cx) / mw, (y - cy) / mw);
      const hole = sstep(0.05, 0.55, r);
      const al = sstep(0.42, 0.75, v * (0.55 + 0.6 * hole));
      const i = (y * mw + x) * 4;
      if (al <= 0) continue;
      const up = y > 2 ? D[(y - 3) * mw + x] : v;
      const lit = clamp01(0.74 + (v - up) * 2.4 + (1 - y / mh) * 0.22);
      shadePx(d, i, lit, al);
    }
  }
  g.putImageData(img, 0, 0);
  texCache.set(k, c);
  return c;
}

// ---------------------------------------------------------------- Übergang

export const cloud: TransitionDef = {
  id: 'cloud',
  name: 'Wolkenflug',
  category: 'wow',
  duration: 2.0,
  fn(ctx, a, b, p, w, h) {
    if (p < 0.5) {
      drawScaled(ctx, a, w, h, 1 + 0.4 * easeIn(p / 0.5));
    } else {
      drawScaled(ctx, b, w, h, 1.35 - 0.35 * easeOut((p - 0.5) / 0.5));
    }
    // dichter Kern in der Mitte, damit der Bildwechsel verdeckt ist
    const fogA = sstep(0.3, 0.47, p) * (1 - sstep(0.53, 0.72, p));
    if (fogA > 0) {
      ctx.globalAlpha = fogA;
      drawScaled(ctx, fog(w, h), w, h, 1.15 + p * 0.7);
      const glow = ctx.createRadialGradient(w * 0.7, h * 0.12, 0, w * 0.7, h * 0.12, h * 0.75);
      glow.addColorStop(0, 'rgba(255, 242, 220, 0.4)');
      glow.addColorStop(1, 'rgba(255, 242, 220, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    // Schichten: erscheinen in voller Bildgröße (z = 1), wachsen auf die Kamera zu und verblassen
    const layers = 9;
    const speed = 2.6;
    const env = sstep(0, 0.12, p) * (1 - sstep(0.88, 1, p));
    ctx.imageSmoothingEnabled = true;
    for (let i = 0; i < layers; i++) {
      // Phase der Schicht: 0 = erscheint, 1 = vorbei
      const t = p * speed - i * ((speed - 1) / (layers - 1));
      if (t <= 0 || t >= 1) continue;
      const scale = 1 / (1 - 0.8 * t); // 1 .. 5
      const al = env * sstep(0, 0.35, t) * (1 - sstep(0.6, 1, t));
      if (al <= 0.01) continue;
      const tex = cloudTex(w, h, 21 + (i % 4));
      ctx.globalAlpha = al;
      ctx.save();
      ctx.translate(w / 2, h / 2);
      if (i % 2) ctx.scale(-1, 1);
      if (i % 3 === 1) ctx.scale(1, -1);
      ctx.drawImage(tex, (-w * scale) / 2, (-h * scale) / 2, w * scale, h * scale);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  },
};
