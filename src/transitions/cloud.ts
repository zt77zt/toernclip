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
