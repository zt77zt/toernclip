/**
 * Wolken: Flug durch eine Wolkenbank. Bild A zoomt heran, Wolkenballen kommen auf die Kamera zu,
 * mitten im Übergang ist alles weiß (wie in der Wolke), dann reißt es auf und Bild B erscheint.
 * Canvas 2D. Wolkenballen und Nebel werden einmal als Bild gerechnet und danach nur noch skaliert gezeichnet.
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

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Licht- und Schattenfarbe der Wolken
const LIT = [255, 253, 248];
const SHADE = [176, 190, 210];

// ---------------------------------------------------------------- Wolkenballen (Sprites)

const SW = 420;
const SH = 260;
let sprites: HTMLCanvasElement[] | null = null;

/** Ein Kumulus-Ballen: mehrere weiche Kugeln, flache Unterseite, ausgefranste Ränder, oben hell, unten bläulich. */
function makeSprite(seed: number): HTMLCanvasElement {
  const r = rng(seed * 7919 + 3);
  const blobs: { x: number; y: number; r: number }[] = [];
  const n = 10 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) {
    const t = r();
    const x = 0.18 + t * 0.64;
    // in der Mitte höher aufgetürmt, unregelmäßig
    const hump = Math.sin(t * Math.PI);
    const rad = 0.07 + hump * 0.1 + r() * 0.07;
    blobs.push({ x, y: 0.62 - hump * 0.14 + (r() - 0.5) * 0.14, r: rad });
  }
  const c = Object.assign(document.createElement('canvas'), { width: SW, height: SH });
  const g = c.getContext('2d')!;
  const img = g.createImageData(SW, SH);
  const d = img.data;
  const ox = seed * 31.7;
  const oy = seed * 11.3;
  for (let y = 0; y < SH; y++) {
    const yn = y / SH;
    // flache Unterseite
    const bottom = 1 - sstep(0.66, 0.9, yn) * 0.8;
    for (let x = 0; x < SW; x++) {
      const xn = x / SW;
      let dens = 0;
      for (const b of blobs) {
        const dx = (xn - b.x) / b.r;
        const dy = ((yn - b.y) * SH) / SW / b.r;
        const q = 1 - (dx * dx + dy * dy);
        if (q > 0) dens += q * q;
      }
      dens = Math.min(1.2, dens);
      if (dens <= 0) continue;
      const n1 = fbm(x * 0.022 + ox, y * 0.022 + oy, 5);
      const v = dens * bottom * (0.3 + n1 * 1.2);
      const a = sstep(0.06, 0.6, v);
      if (a <= 0) continue;
      // Licht von oben, dazu etwas Struktur
      const n2 = fbm(x * 0.045 + oy, y * 0.045 + ox, 3);
      const lit = clamp01(1.25 - yn * 1.05 + (n2 - 0.5) * 0.7 - (1 - dens) * 0.15);
      const i = (y * SW + x) * 4;
      d[i] = SHADE[0] + (LIT[0] - SHADE[0]) * lit;
      d[i + 1] = SHADE[1] + (LIT[1] - SHADE[1]) * lit;
      d[i + 2] = SHADE[2] + (LIT[2] - SHADE[2]) * lit;
      d[i + 3] = a * 255;
    }
  }
  g.putImageData(img, 0, 0);
  // leicht weichzeichnen: Wolken haben keine harten Kanten
  const soft = Object.assign(document.createElement('canvas'), { width: SW, height: SH });
  const sg = soft.getContext('2d')!;
  sg.filter = 'blur(3px)';
  sg.drawImage(c, 0, 0);
  return soft;
}

function getSprites(): HTMLCanvasElement[] {
  if (!sprites) sprites = [1, 2, 3, 4].map(makeSprite);
  return sprites;
}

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

// ---------------------------------------------------------------- Ballen im Raum

interface Puff {
  x: number;
  y: number;
  z0: number;
  size: number;
  sprite: number;
  flip: boolean;
}

const SPEED = 4.5;
const puffs: Puff[] = (() => {
  const r = rng(2024);
  const n = 30;
  const out: Puff[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      x: (r() - 0.5) * 2.6,
      y: (r() - 0.5) * 3.4,
      // gleichmäßig in der Tiefe verteilt: der letzte Ballen zieht genau am Ende an der Kamera vorbei
      z0: 1.2 + (i / (n - 1)) * 3.3 + (r() - 0.5) * 0.15,
      size: 1.3 + r() * 1.3,
      sprite: i % 4,
      flip: r() < 0.5,
    });
  }
  // weit hinten zuerst zeichnen
  return out.sort((a, b) => b.z0 - a.z0);
})();

/** Bild in voller Größe, um die Mitte skaliert */
function drawScaled(ctx: CanvasRenderingContext2D, img: CanvasImageSource, w: number, h: number, s: number) {
  ctx.drawImage(img, (w - w * s) / 2, (h - h * s) / 2, w * s, h * s);
}

export const cloud: TransitionDef = {
  id: 'cloud',
  name: 'Wolken',
  category: 'wow',
  duration: 2.0,
  fn(ctx, a, b, p, w, h) {
    const spr = getSprites();
    // 1) Bild: A fliegt heran, B wird aus der Nähe sichtbar und beruhigt sich
    if (p < 0.5) {
      drawScaled(ctx, a, w, h, 1 + 0.35 * easeIn(p / 0.5));
      const haze = 0.3 * sstep(0.08, 0.45, p);
      if (haze > 0) {
        ctx.fillStyle = `rgba(240, 245, 252, ${haze})`;
        ctx.fillRect(0, 0, w, h);
      }
    } else {
      drawScaled(ctx, b, w, h, 1.3 - 0.3 * easeOut((p - 0.5) / 0.5));
      const haze = 0.3 * (1 - sstep(0.55, 0.92, p));
      if (haze > 0) {
        ctx.fillStyle = `rgba(240, 245, 252, ${haze})`;
        ctx.fillRect(0, 0, w, h);
      }
    }

    // 2) Mitten in der Wolke: deckender Nebel, der langsam an der Kamera vorbeizieht
    const fogA = sstep(0.2, 0.46, p) * (1 - sstep(0.54, 0.8, p));
    if (fogA > 0) {
      ctx.globalAlpha = fogA;
      ctx.imageSmoothingEnabled = true;
      drawScaled(ctx, fog(w, h), w, h, 1.15 + p * 0.7);
      // warmes Licht von oben, als schiene die Sonne durch
      const glow = ctx.createRadialGradient(w * 0.7, h * 0.12, 0, w * 0.7, h * 0.12, h * 0.75);
      glow.addColorStop(0, 'rgba(255, 242, 220, 0.4)');
      glow.addColorStop(1, 'rgba(255, 242, 220, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
    }

    // 3) Wolkenballen kommen auf die Kamera zu und ziehen vorbei
    const env = sstep(0, 0.16, p) * (1 - sstep(0.84, 1, p));
    if (env > 0) {
      const U = w * 0.55;
      for (const q of puffs) {
        const z = q.z0 - p * SPEED;
        if (z <= 0.1 || z >= 4.6) continue;
        // im dichten Nebel heben sich die Ballen kaum ab
        const alpha = env * (1 - 0.6 * fogA) * sstep(0.1, 0.6, z) * (1 - sstep(2.8, 4.6, z));
        if (alpha <= 0.01) continue;
        const sw = (q.size / z) * U;
        const sh = (sw * SH) / SW;
        const sx = w / 2 + (q.x / z) * U;
        const sy = h / 2 + (q.y / z) * U;
        if (sx + sw / 2 < 0 || sx - sw / 2 > w || sy + sh / 2 < 0 || sy - sh / 2 > h) continue;
        ctx.globalAlpha = alpha;
        if (q.flip) {
          ctx.save();
          ctx.translate(sx, sy);
          ctx.scale(-1, 1);
          ctx.drawImage(spr[q.sprite], -sw / 2, -sh / 2, sw, sh);
          ctx.restore();
        } else {
          ctx.drawImage(spr[q.sprite], sx - sw / 2, sy - sh / 2, sw, sh);
        }
      }
      ctx.globalAlpha = 1;
    }
  },
};

// ================================================================ Varianten mit Rausch-Wolken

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

/** bilinear, am Rand festgehalten (Felder sind groß genug, dass der Rand nie sichtbar wird) */
function sample(f: Float32Array, fw: number, fh: number, x: number, y: number): number {
  x = Math.min(fw - 1.001, Math.max(0, x));
  y = Math.min(fh - 1.001, Math.max(0, y));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = x0 + 1;
  const y1 = y0 + 1;
  const tx = x - x0;
  const ty = y - y0;
  const a = f[y0 * fw + x0];
  const b = f[y0 * fw + x1];
  const c = f[y1 * fw + x0];
  const d = f[y1 * fw + x1];
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

const smallLayers = new Map<string, { g: CanvasRenderingContext2D; img: ImageData }>();
function small(key: string, mw: number, mh: number) {
  const k = `${key}:${mw}x${mh}`;
  let s = smallLayers.get(k);
  if (!s) {
    const g = Object.assign(document.createElement('canvas'), { width: mw, height: mh }).getContext('2d', { willReadFrequently: true })!;
    s = { g, img: g.createImageData(mw, mh) };
    smallLayers.set(k, s);
  }
  return s;
}

/** Wolkenfarbe: oben hell (Licht), unten bläulicher Schatten; lit 0..1 */
function shadePx(d: Uint8ClampedArray, i: number, lit: number, a: number, cool = 0) {
  d[i] = SHADE[0] + (LIT[0] - SHADE[0]) * lit - cool * 10;
  d[i + 1] = SHADE[1] + (LIT[1] - SHADE[1]) * lit - cool * 5;
  d[i + 2] = SHADE[2] + (LIT[2] - SHADE[2]) * lit;
  d[i + 3] = a * 255;
}

// ---------------------------------------------------------------- Variante: Nebelschleier (zieht seitlich durch)

export const cloudMist: TransitionDef = {
  id: 'cloud-mist',
  name: 'Nebelschleier',
  category: 'wow',
  duration: 2.0,
  fn(ctx, a, b, p, w, h) {
    if (p < 0.5) drawScaled(ctx, a, w, h, 1 + 0.06 * smooth(p / 0.5));
    else drawScaled(ctx, b, w, h, 1.06 - 0.06 * smooth((p - 0.5) / 0.5));
    const mw = Math.max(16, Math.round(w / 6));
    const mh = Math.max(16, Math.round(h / 6));
    const fw = Math.ceil(mw * 2.3);
    const far = density('mist-far', fw, mh, 0.018, 3);
    const near = density('mist-near', fw, mh, 0.011, 5);
    const { g, img } = small('mist', mw, mh);
    const d = img.data;
    // Schleier zuerst dünn, ganz zu nur kurz um die Mitte
    const c0 = sstep(0, 0.48, p) * (1 - sstep(0.52, 1, p));
    const c = c0 * c0 * (1.6 - 0.6 * c0);
    const cap = 0.82 + 0.18 * Math.pow(c0, 8);
    // Wind: die Schleier ziehen nach links, nahe Schicht schneller
    const ofar = p * mw * 0.45;
    const onear = p * mw * 1.2;
    for (let y = 0; y < mh; y++) {
      const yn = y / mh;
      for (let x = 0; x < mw; x++) {
        const df = sample(far, fw, mh, x + ofar, y);
        const dn = sample(near, fw, mh, x + onear, y);
        // ganz zu ist es nur kurz um die Mitte
        const tf = 1.3 - 1.5 * c;
        const tn = 1.3 - 1.5 * c;
        const af = sstep(tf - 0.18, tf + 0.18, df);
        const an = sstep(tn - 0.14, tn + 0.14, dn);
        const al = (an + af * (1 - an)) * cap;
        const i = (y * mw + x) * 4;
        if (al <= 0.003) {
          d[i + 3] = 0;
          continue;
        }
        // Licht: Dichte nach oben abnehmend = hell, dazu oben im Bild heller
        const up = sample(near, fw, mh, x + onear, y - 3);
        const lit = clamp01(0.72 + (dn - up) * 2.2 + (1 - yn) * 0.25 - an * 0.1);
        shadePx(d, i, lit, al);
      }
    }
    g.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(g.canvas, 0, 0, w, h);
  },
};

// ---------------------------------------------------------------- Variante: Durch die Wolkendecke (Kamera schwenkt nach oben)

export const cloudDeck: TransitionDef = {
  id: 'cloud-deck',
  name: 'Wolkendecke',
  category: 'wow',
  duration: 2.0,
  fn(ctx, a, b, p, w, h) {
    ctx.fillStyle = '#e8eef5';
    ctx.fillRect(0, 0, w, h);
    if (p < 0.5) {
      const dy = 0.25 * h * easeIn(p / 0.5);
      ctx.drawImage(a, 0, dy, w, h);
    } else {
      const dy = -0.25 * h * (1 - easeOut((p - 0.5) / 0.5));
      ctx.drawImage(b, 0, dy, w, h);
    }
    const mw = Math.max(16, Math.round(w / 6));
    const mh = Math.max(16, Math.round(h / 6));
    const fh = Math.ceil(mh * 2.3);
    const D = density('deck', mw, fh, 0.014, 9);
    const { g, img } = small('deck', mw, mh);
    const d = img.data;
    const f1 = -0.35 + 1.7 * smooth(p / 0.52);
    const f2 = -0.35 + 1.7 * smooth((p - 0.45) / 0.55);
    // die Wolken ziehen sichtbar nach unten
    const oy = (1 - p) * mh * 1.2;
    for (let y = 0; y < mh; y++) {
      const yn = y / mh;
      for (let x = 0; x < mw; x++) {
        const v = sample(D, mw, fh, x, y + oy);
        const rag = (v - 0.5) * 0.55;
        const cov = sstep(-0.12, 0.12, f1 - yn + rag) * (1 - sstep(-0.12, 0.12, f2 - yn + rag));
        const al = cov * sstep(0.02, 0.35, v + cov * 0.6);
        const i = (y * mw + x) * 4;
        if (al <= 0.003) {
          d[i + 3] = 0;
          continue;
        }
        const up = sample(D, mw, fh, x, y + oy - 3);
        const lit = clamp01(0.75 + (v - up) * 2.2 + (1 - yn) * 0.2);
        shadePx(d, i, lit, al);
      }
    }
    g.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(g.canvas, 0, 0, w, h);
  },
};

// ---------------------------------------------------------------- Variante: Flug durch Wolkenschichten

const texCache = new Map<string, HTMLCanvasElement>();
/** Wolkenschicht mit Lücken, ganze Bildfläche, Drittelgröße. */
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

export const cloudFly: TransitionDef = {
  id: 'cloud-fly',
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
