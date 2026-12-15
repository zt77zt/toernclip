/**
 * Künstlerische Übergänge: Aquarell, Tusche im Wasser, Pinselstrich, Papier reißen, Ölgemälde.
 * Canvas 2D. Weiche Masken werden klein (1/4 bzw. 1/6) gerechnet und hochskaliert, das spart Rechenzeit
 * und ergibt von selbst weiche Ränder. Zufallswerte mit festem Startwert: jeder Durchlauf sieht gleich aus.
 */
import { clamp01, easeInOutCubic, smooth } from './easing';
import type { TransitionDef } from './types';

const sstep = (e0: number, e1: number, x: number) => smooth((x - e0) / (e1 - e0));
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------------------------------------------------------------- Hilfsflächen

const layers = new Map<string, CanvasRenderingContext2D>();
/** Wiederverwendete Zeichenfläche. readback: wird per getImageData gelesen oder per putImageData beschrieben. */
function layer(key: string, w: number, h: number, readback = false): CanvasRenderingContext2D {
  const k = `${key}:${w}x${h}`;
  let g = layers.get(k);
  if (!g) {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    g = c.getContext('2d', readback ? { willReadFrequently: true } : undefined)!;
    layers.set(k, g);
  }
  return g;
}

/** Bild b in voller Größe, nur dort sichtbar, wo die (kleine) Maske deckt. */
function masked(key: string, img: CanvasImageSource, mask: CanvasImageSource, w: number, h: number, filter = 'none') {
  const g = layer(key, w, h);
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, w, h);
  g.filter = filter;
  g.drawImage(img, 0, 0, w, h);
  g.filter = 'none';
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(mask, 0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
  return g.canvas;
}

function finish(ctx: CanvasRenderingContext2D, b: CanvasImageSource, p: number, from: number, w: number, h: number) {
  const fin = smooth((p - from) / (1 - from));
  if (fin <= 0) return;
  ctx.globalAlpha = fin;
  ctx.drawImage(b, 0, 0, w, h);
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- Wertrauschen

const perm = (() => {
  const r = rng(12345);
  const t = new Float32Array(256 * 256);
  for (let i = 0; i < t.length; i++) t[i] = r();
  return t;
})();

function noise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = xi & 255;
  const x1 = (xi + 1) & 255;
  const y0 = (yi & 255) << 8;
  const y1 = ((yi + 1) & 255) << 8;
  const a = perm[y0 | x0];
  const b = perm[y0 | x1];
  const c = perm[y1 | x0];
  const d = perm[y1 | x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x: number, y: number, oct = 4): number {
  let s = 0;
  let amp = 0.5;
  let f = 1;
  let n = 0;
  for (let i = 0; i < oct; i++) {
    s += amp * noise(x * f, y * f);
    n += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return s / n;
}

/** Statisches Rauschfeld in Maskengröße, einmal berechnet. */
const fields = new Map<string, Float32Array>();
function field(key: string, mw: number, mh: number, scale: number, oct: number, seed: number): Float32Array {
  const k = `${key}:${mw}x${mh}`;
  let f = fields.get(k);
  if (!f) {
    f = new Float32Array(mw * mh);
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) f[y * mw + x] = fbm(x * scale + seed * 17.3, y * scale + seed * 9.1, oct);
    fields.set(k, f);
  }
  return f;
}

/** Aquarellpapier-Korn in voller Größe (einmal). */
function paper(w: number, h: number): HTMLCanvasElement {
  const k = `paper:${w}x${h}`;
  const hit = layers.get(k);
  if (hit) return hit.canvas;
  const g = layer('paper', w, h);
  const sw = w >> 1;
  const sh = h >> 1;
  const sg = layer('paper-small', sw, sh, true);
  const id = sg.createImageData(sw, sh);
  const r = rng(99);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const n = fbm(x * 0.08, y * 0.08, 3) * 0.6 + r() * 0.4;
      const v = 226 + n * 28;
      const i = (y * sw + x) * 4;
      id.data[i] = v + 6;
      id.data[i + 1] = v + 2;
      id.data[i + 2] = v - 8;
      id.data[i + 3] = 255;
    }
  }
  sg.putImageData(id, 0, 0);
  g.drawImage(sg.canvas, 0, 0, w, h);
  return g.canvas;
}

// ---------------------------------------------------------------- Aquarell

/** Farbkleckse: Mitte x, y (Anteil) und Startzeit. */
const BLOOMS: [number, number, number][] = [
  [0.32, 0.3, 0.0],
  [0.7, 0.58, 0.06],
  [0.42, 0.84, 0.12],
  [0.82, 0.14, 0.18],
  [0.1, 0.62, 0.22],
  [0.6, 0.92, 0.26],
  [0.15, 0.08, 0.3],
  [0.88, 0.8, 0.34],
];
const bloomDist = new Map<string, Float32Array[]>();
function bloomDistances(mw: number, mh: number): Float32Array[] {
  const k = `${mw}x${mh}`;
  let d = bloomDist.get(k);
  if (!d) {
    const R = Math.hypot(mw, mh);
    d = BLOOMS.map(([bx, by]) => {
      const f = new Float32Array(mw * mh);
      for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) f[y * mw + x] = Math.hypot(x - bx * mw, y - by * mh) / R;
      return f;
    });
    bloomDist.set(k, d);
  }
  return d;
}

/**
 * Aquarell: Bild B blüht in mehreren Farbklecksen auf, mit dunklerem Pigmentrand (aus B's eigenen Farben)
 * und Papierstruktur. Solange die Farbe „nass“ ist, leuchtet B etwas kräftiger.
 */
export const watercolor: TransitionDef = {
  id: 'watercolor',
  name: 'Aquarell',
  category: 'kunst',
  duration: 2.0,
  fn(ctx, a, b, p, w, h) {
    if (p <= 0) {
      ctx.drawImage(a, 0, 0, w, h);
      return;
    }
    const mw = w >> 2;
    const mh = h >> 2;
    const F = field('wc', mw, mh, 0.045, 5, 1);
    const G = field('wc2', mw, mh, 0.16, 3, 2);
    const D = bloomDistances(mw, mh);
    const bs = layer('wc-bs', mw, mh, true);
    bs.drawImage(b, 0, 0, mw, mh);
    const bd = bs.getImageData(0, 0, mw, mh).data;
    const mg = layer('wc-mask', mw, mh, true);
    const tg = layer('wc-tint', mw, mh, true);
    const md = mg.createImageData(mw, mh);
    const td = tg.createImageData(mw, mh);
    const radii = BLOOMS.map(([, , s]) => Math.pow(Math.max(0, (p - s) / (1 - s)), 1.6) * 0.46);
    const fade = 1 - smooth((p - 0.85) / 0.15);
    for (let i = 0; i < mw * mh; i++) {
      const wob = (F[i] - 0.5) * 0.3 + (G[i] - 0.5) * 0.025;
      let val = -1;
      for (let k = 0; k < BLOOMS.length; k++) {
        const r = radii[k];
        val = Math.max(val, r - D[k][i] + wob * Math.min(1, r * 5));
      }
      const al = sstep(-0.012, 0.012, val);
      const j = i * 4;
      md.data[j + 3] = al * 255;
      // Pigment sammelt sich am Rand
      const ring = Math.exp(-Math.pow((val - 0.008) / 0.009, 2)) * al;
      td.data[j] = bd[j] * 0.55;
      td.data[j + 1] = bd[j + 1] * 0.55;
      td.data[j + 2] = bd[j + 2] * 0.6;
      td.data[j + 3] = ring * 150 * fade;
    }
    mg.putImageData(md, 0, 0);
    tg.putImageData(td, 0, 0);
    const wet = 1 - smooth((p - 0.55) / 0.45);
    const full = masked('wc-full', b, mg.canvas, w, h, wet > 0.01 ? `saturate(${1 + 0.25 * wet}) brightness(${1 + 0.1 * wet})` : 'none');
    ctx.drawImage(a, 0, 0, w, h);
    ctx.drawImage(full, 0, 0, w, h);
    ctx.drawImage(tg.canvas, 0, 0, w, h);
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.4 * Math.sin(Math.PI * p);
    ctx.drawImage(paper(w, h), 0, 0, w, h);
    ctx.restore();
    finish(ctx, b, p, 0.9, w, h);
  },
};

// ---------------------------------------------------------------- Tusche im Wasser

/**
 * Tusche im Wasser: dunkelblaue Tinte sinkt von oben ins Bild und wirbelt (verzerrtes Rauschen, das nach unten strömt).
 * Unter der dichten Tinte wird von A nach B gewechselt, dann klart die Tinte in Schlieren auf.
 */
export const ink: TransitionDef = {
  id: 'ink',
  name: 'Tusche im Wasser',
  category: 'kunst',
  duration: 2.2,
  fn(ctx, a, b, p, w, h) {
    if (p <= 0 || p >= 1) {
      ctx.drawImage(p <= 0 ? a : b, 0, 0, w, h);
      return;
    }
    const mw = Math.round(w / 6);
    const mh = Math.round(h / 6);
    const mg = layer('ink', mw, mh, true);
    const d = mg.createImageData(mw, mh);
    const cIn = easeInOutCubic(p / 0.42);
    const cOut = clamp01((p - 0.36) / 0.6);
    const t = p * 2.2;
    for (let y = 0; y < mh; y++) {
      const v = y / mh;
      for (let x = 0; x < mw; x++) {
        const u = x / mw;
        const wx = fbm(u * 3, v * 3 - t * 0.9, 3);
        const wy = fbm(u * 3 + 5.2, v * 3 + 1.3 - t * 0.6, 3);
        const n = fbm(u * 2.2 + wx * 1.8, v * 2.2 + wy * 1.8 - t * 0.35, 4);
        // Tinte fällt zuerst in der Mitte
        const plume = Math.abs(u - 0.5 - (wx - 0.5) * 0.6) * 0.9;
        const dIn = sstep(0.28, 0.6, n + cIn * 1.9 - v * 0.75 - plume - 0.55);
        const dOut = sstep(0.28, 0.6, n + 0.75 - cOut * 1.5 - (1 - v) * 0.15);
        const den = Math.min(dIn, dOut);
        if (den <= 0.003) continue;
        const n2 = fbm(u * 7 + wx * 2, v * 7 + wy * 2 - t * 0.8, 2);
        const marb = 0.5 + 0.5 * Math.sin(n * 46 + wx * 9);
        const deep = sstep(0.4, 1, den);
        const lt = Math.max(0, (1 - deep) * 0.85 + marb * 0.1 + (n2 - 0.5) * 0.5);
        const j = (y * mw + x) * 4;
        d.data[j] = 8 + lt * 50;
        d.data[j + 1] = 16 + lt * 80;
        d.data[j + 2] = 40 + lt * 120;
        d.data[j + 3] = Math.pow(den, 0.9) * 238;
      }
    }
    mg.putImageData(d, 0, 0);
    ctx.drawImage(a, 0, 0, w, h);
    const mix = smooth((p - 0.34) / 0.16);
    if (mix > 0) {
      ctx.globalAlpha = mix;
      ctx.drawImage(b, 0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(mg.canvas, 0, 0, w, h);
  },
};

// ---------------------------------------------------------------- Pinselstrich

interface Bristle {
  o: number;
  lag: number;
  start: number;
  lw: number;
  wav: number;
  tone: number;
}
interface Stroke {
  dir: number;
  yc: number;
  tilt: number;
  bow: number;
  delay: number;
  bristles: Bristle[];
}
const brushCache = new Map<string, Stroke[]>();
function brushStrokes(w: number, h: number): Stroke[] {
  const k = `${w}x${h}`;
  const hit = brushCache.get(k);
  if (hit) return hit;
  const r = rng(31);
  const N = 5;
  const T = (h / N) * 1.45;
  const NB = 64;
  const strokes: Stroke[] = [];
  for (let i = 0; i < N; i++) {
    const bristles: Bristle[] = [];
    for (let j = 0; j < NB; j++) {
      const o = (j / (NB - 1) - 0.5) * T;
      const edge = Math.abs(o) / (T / 2);
      bristles.push({
        o: o + (r() - 0.5) * 6,
        lag: r() * 0.08 + edge * edge * r() * 0.18,
        start: r() * 0.04 + edge * r() * 0.08,
        lw: (T / NB) * (1.4 + r() * 1.8) * (1 - edge * 0.4),
        wav: r() * Math.PI * 2,
        tone: r(),
      });
    }
    strokes.push({ dir: i % 2 === 0 ? 1 : -1, yc: (h * (i + 0.5)) / N, tilt: (r() - 0.5) * h * 0.06, bow: (r() - 0.5) * 60, delay: i * 0.13, bristles });
  }
  brushCache.set(k, strokes);
  return strokes;
}

/**
 * Pinselstrich: fünf breite Striche malen B im Zickzack von oben nach unten ins Bild.
 * Jeder Strich besteht aus vielen Borsten unterschiedlicher Länge, daher die ausgefransten Enden und Rillen.
 */
export const brush: TransitionDef = {
  id: 'brush',
  name: 'Pinselstrich',
  category: 'kunst',
  duration: 1.8,
  fn(ctx, a, b, p, w, h) {
    if (p <= 0) {
      ctx.drawImage(a, 0, 0, w, h);
      return;
    }
    const strokes = brushStrokes(w, h);
    const sc = 0.5;
    const mg = layer('brush', w >> 1, h >> 1);
    mg.clearRect(0, 0, w >> 1, h >> 1);
    mg.lineCap = 'round';
    mg.lineJoin = 'round';
    mg.strokeStyle = '#000';
    const tex: [number[], Bristle][] = [];
    const x0 = -0.08 * w;
    const x1 = 1.08 * w;
    const steps = 14;
    for (const s of strokes) {
      const t = easeInOutCubic((p - s.delay) / 0.42);
      if (t <= 0) continue;
      for (const br of s.bristles) {
        const tEnd = t * (1 + br.lag + 0.02) - br.lag;
        if (tEnd <= br.start) continue;
        const pts: number[] = [];
        for (let k = 0; k <= steps; k++) {
          const f = br.start + (tEnd - br.start) * (k / steps);
          pts.push(s.dir > 0 ? x0 + (x1 - x0) * f : x1 - (x1 - x0) * f);
          pts.push(s.yc + br.o + s.tilt * (f - 0.5) + s.bow * Math.sin(Math.PI * f) + Math.sin(f * 9 + br.wav) * 3);
        }
        mg.lineWidth = br.lw * sc;
        mg.beginPath();
        mg.moveTo(pts[0] * sc, pts[1] * sc);
        for (let k = 2; k < pts.length; k += 2) mg.lineTo(pts[k] * sc, pts[k + 1] * sc);
        mg.stroke();
        tex.push([pts, br]);
      }
    }
    const full = masked('brush-full', b, mg.canvas, w, h);
    ctx.drawImage(a, 0, 0, w, h);
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.drawImage(full, 0, 0, w, h);
    ctx.restore();
    // Borstenrillen in der nassen Farbe, verschwinden zum Schluss
    const k = 0.22 * (1 - smooth((p - 0.7) / 0.25));
    if (k > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      for (const [pts, br] of tex) {
        ctx.strokeStyle = br.tone > 0.5 ? `rgba(255, 255, 255, ${k * (br.tone - 0.5)})` : `rgba(0, 0, 0, ${k * (0.5 - br.tone)})`;
        ctx.lineWidth = br.lw * 0.35;
        ctx.beginPath();
        ctx.moveTo(pts[0], pts[1] + 2);
        for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1] + 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    finish(ctx, b, p, 0.86, w, h);
  },
};

// ---------------------------------------------------------------- Papier reißen

interface Tear {
  pts: [number, number][];
  rim: number[];
  fibers: { i: number; len: number; ang: number; dy: number }[];
}
const tearCache = new Map<string, Tear>();
function tearData(w: number, h: number): Tear {
  const k = `${w}x${h}`;
  const hit = tearCache.get(k);
  if (hit) return hit;
  const r = rng(77);
  const n = 160;
  const pts: [number, number][] = [];
  let drift = 0;
  for (let i = 0; i <= n; i++) {
    drift = (drift + (r() - 0.5) * 22) * 0.9;
    pts.push([w * (0.47 + 0.08 * (i / n)) + drift + (r() - 0.5) * 16 + Math.sin(i * 0.21) * 26, (h * i) / n]);
  }
  const rim = pts.map(() => 8 + r() * 16);
  const fibers = Array.from({ length: 260 }, () => ({ i: Math.floor(r() * n), len: 4 + r() * 12, ang: (r() - 0.5) * 1.4, dy: r() * (h / n) }));
  const d = { pts, rim, fibers };
  tearCache.set(k, d);
  return d;
}

/**
 * Papier reißen: A reißt von oben nach unten entlang einer gezackten Linie mit weißem Faserrand auf,
 * dann kippen die Hälften zur Seite weg und geben B frei.
 */
export const tear: TransitionDef = {
  id: 'tear',
  name: 'Papier reißen',
  category: 'kunst',
  duration: 1.7,
  fn(ctx, a, b, p, w, h) {
    if (p <= 0) {
      ctx.drawImage(a, 0, 0, w, h);
      return;
    }
    const { pts, rim, fibers } = tearData(w, h);
    const tearP = easeInOutCubic(p / 0.35);
    const fly = Math.pow(clamp01((p - 0.28) / 0.72), 2.2);
    const s = 1.08 - 0.08 * easeOut((p - 0.2) / 0.8);
    ctx.drawImage(b, w / 2 - (w * s) / 2, h / 2 - (h * s) / 2, w * s, h * s);
    const ty = tearP * h;
    // Rissöffnung: oben weiter offen als unten
    const open = (y: number) => (y < ty ? (1 - y / Math.max(1, ty)) * 14 * tearP + 3 : 0);
    for (const side of [-1, 1]) {
      ctx.save();
      const px = side < 0 ? 0 : w;
      ctx.translate(px + side * fly * w * 0.85, h + fly * h * 0.08);
      ctx.rotate(side * (0.015 * tearP + 0.3 * fly));
      ctx.translate(-px, -h);
      const edge = pts.map(([x, y]) => [x + side * open(y), y] as [number, number]);
      const path = new Path2D();
      const out = side < 0 ? -40 : w + 40;
      path.moveTo(out, -40);
      for (const [x, y] of edge) path.lineTo(x, y);
      path.lineTo(out, h + 40);
      path.closePath();
      // Schatten auf B
      ctx.save();
      ctx.shadowColor = `rgba(0, 0, 0, ${0.5 * smooth(p / 0.25)})`;
      ctx.shadowBlur = 40;
      ctx.shadowOffsetX = side * 6;
      ctx.shadowOffsetY = 10;
      ctx.fillStyle = '#ddd';
      ctx.fill(path);
      ctx.restore();
      ctx.save();
      ctx.clip(path);
      ctx.drawImage(a, 0, 0, w, h);
      ctx.restore();
      // weißer Faserrand am Riss (links breit, rechts schmal)
      if (ty > 0) {
        const rp = new Path2D();
        const back: [number, number][] = [];
        for (let i = 0; i < edge.length; i++) {
          const [x, y] = edge[i];
          if (y > ty + 2) break;
          const rw = rim[i] * (side < 0 ? 1 : 0.35) * Math.min(1, (ty - y) / 60 + 0.2);
          if (i === 0) rp.moveTo(x, y);
          else rp.lineTo(x, y);
          back.push([x - side * rw, y]);
        }
        for (let i = back.length - 1; i >= 0; i--) rp.lineTo(back[i][0], back[i][1]);
        rp.closePath();
        ctx.fillStyle = '#f6f2e8';
        ctx.fill(rp);
        ctx.strokeStyle = 'rgba(246, 242, 232, 0.9)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (const f of fibers) {
          const [x, y] = edge[f.i];
          if (y > ty) continue;
          ctx.moveTo(x, y + f.dy);
          ctx.lineTo(x + side * Math.cos(f.ang) * f.len, y + f.dy + Math.sin(f.ang) * f.len);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  },
};

// ---------------------------------------------------------------- Ölgemälde

interface Dab {
  x: number;
  y: number;
  cos: number;
  sin: number;
  len: number;
  wid: number;
  delay: number;
  shade: number;
  hi: boolean;
}
const dabCache = new Map<string, Dab[]>();
function dabs(w: number, h: number): Dab[] {
  const k = `${w}x${h}`;
  const hit = dabCache.get(k);
  if (hit) return hit;
  const r = rng(5);
  const out: Dab[] = [];
  const sp = 24;
  for (let y = -sp; y < h + sp; y += sp) {
    for (let x = -sp; x < w + sp; x += sp) {
      const xx = x + r() * sp;
      const yy = y + r() * sp;
      // Pinselrichtung folgt einem weichen Strömungsfeld
      const ang = fbm(xx * 0.0016, yy * 0.0016, 3) * Math.PI * 4 + (r() - 0.5) * 0.5;
      out.push({ x: xx, y: yy, cos: Math.cos(ang), sin: Math.sin(ang), len: 30 + r() * 34, wid: 13 + r() * 10, delay: fbm(xx * 0.002 + 9, yy * 0.002, 3), shade: (r() - 0.5) * 34, hi: r() > 0.55 });
    }
  }
  // zufällige Malreihenfolge
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  dabCache.set(k, out);
  return out;
}

/**
 * Ölgemälde: A zerfällt in pastose Pinseltupfer (Farben aus dem Bild), die Tupfer wechseln ihre Farbe zu B,
 * dann werden sie kleiner und B ist wieder scharf. Darunter liegt eine verwischte Mischung als Malgrund.
 */
export const oil: TransitionDef = {
  id: 'oil',
  name: 'Ölgemälde',
  category: 'kunst',
  duration: 2.2,
  fn(ctx, a, b, p, w, h) {
    if (p <= 0 || p >= 1) {
      ctx.drawImage(p <= 0 ? a : b, 0, 0, w, h);
      return;
    }
    const list = dabs(w, h);
    const cell = 20;
    const sw = Math.round(w / cell);
    const sh = Math.round(h / cell);
    const ga = layer('oil-a', sw, sh, true);
    const gb = layer('oil-b', sw, sh, true);
    ga.drawImage(a, 0, 0, sw, sh);
    gb.drawImage(b, 0, 0, sw, sh);
    const da = ga.getImageData(0, 0, sw, sh).data;
    const db = gb.getImageData(0, 0, sw, sh).data;
    const bw = w >> 3;
    const bh = h >> 3;
    const base = layer('oil-base', bw, bh);
    base.globalAlpha = 1;
    base.drawImage(a, 0, 0, bw, bh);
    base.globalAlpha = smooth((p - 0.38) / 0.24);
    base.drawImage(b, 0, 0, bw, bh);
    base.globalAlpha = 1;
    ctx.save();
    ctx.drawImage(p < 0.5 ? a : b, 0, 0, w, h);
    ctx.globalAlpha = smooth(p / 0.25) * (1 - smooth((p - 0.72) / 0.28));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(base.canvas, 0, 0, w, h);
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    for (const d of list) {
      const g = smooth((p - d.delay * 0.22) / 0.28) * (1 - smooth((p - 0.58 - d.delay * 0.22) / 0.2));
      if (g <= 0.02) continue;
      const m = smooth((p - 0.32 - d.delay * 0.2) / 0.26);
      const sx = Math.min(sw - 1, Math.max(0, Math.floor(d.x / cell)));
      const sy = Math.min(sh - 1, Math.max(0, Math.floor(d.y / cell)));
      const j = (sy * sw + sx) * 4;
      const cr = da[j] + (db[j] - da[j]) * m + d.shade;
      const cg = da[j + 1] + (db[j + 1] - da[j + 1]) * m + d.shade;
      const cb = da[j + 2] + (db[j + 2] - da[j + 2]) * m + d.shade * 0.8;
      const L = d.len * g * 0.5;
      ctx.strokeStyle = `rgb(${cr | 0}, ${cg | 0}, ${cb | 0})`;
      ctx.lineWidth = d.wid * g;
      ctx.beginPath();
      ctx.moveTo(d.x - d.cos * L, d.y - d.sin * L);
      ctx.lineTo(d.x + d.cos * L, d.y + d.sin * L);
      ctx.stroke();
      if (d.hi) {
        // Glanzlicht der pastosen Farbe
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.22 * g})`;
        ctx.lineWidth = d.wid * g * 0.22;
        ctx.beginPath();
        ctx.moveTo(d.x - d.cos * L * 0.7 - d.sin * 3, d.y - d.sin * L * 0.7 + d.cos * 3);
        ctx.lineTo(d.x + d.cos * L * 0.6 - d.sin * 3, d.y + d.sin * L * 0.6 + d.cos * 3);
        ctx.stroke();
      }
    }
    ctx.restore();
  },
};
