/**
 * Wow-Übergänge: aufwendigere Effekte mit Scherben, 3D, Wirbel, Tropfen, Flagge und Partikeln.
 * Alles Canvas 2D, Zufallswerte mit festem Startwert (jeder Durchlauf sieht gleich aus).
 */
import { clamp01, easeInOutCubic, smooth } from './easing';
import type { TransitionDef } from './types';

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const easeIn = (x: number) => {
  const c = clamp01(x);
  return c * c * c;
};
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);

/** Bild in voller Größe, um (cx, cy) skaliert */
function drawScaled(ctx: CanvasRenderingContext2D, img: CanvasImageSource, w: number, h: number, s: number, cx = w / 2, cy = h / 2) {
  ctx.drawImage(img, cx - cx * s, cy - cy * s, w * s, h * s);
}

// ---------------------------------------------------------------- Glas zerspringt

interface Shard {
  pts: [number, number][];
  cx: number;
  cy: number;
  /** Abstand zum Einschlag 0..1 */
  d: number;
  vx: number;
  vy: number;
  spin: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
const shardCache = new Map<string, { shards: Shard[]; cracks: [number, number][][] }>();

function makeShards(w: number, h: number) {
  const key = `${w}x${h}`;
  const hit = shardCache.get(key);
  if (hit) return hit;
  const rand = rng(7);
  const ix = w * 0.52;
  const iy = h * 0.44;
  const R = Math.hypot(w, h);
  const rays = 14;
  const angles = Array.from({ length: rays }, (_, i) => ((i + 0.25 + rand() * 0.5) / rays) * Math.PI * 2);
  const radii = [0, 70, 170, 320, 520, 780, 1100, 1500, R];
  // Gitterpunkte (Strahl × Ring), leicht verwackelt
  const P = radii.map((r, k) =>
    angles.map((a) => {
      const j = k === 0 || k === radii.length - 1 ? 0 : (rand() - 0.5) * r * 0.18;
      const aj = a + (k === 0 ? 0 : (rand() - 0.5) * 0.12);
      return [ix + Math.cos(aj) * (r + j), iy + Math.sin(aj) * (r + j)] as [number, number];
    }),
  );
  const shards: Shard[] = [];
  for (let k = 0; k < radii.length - 1; k++) {
    for (let i = 0; i < rays; i++) {
      const i2 = (i + 1) % rays;
      const pts: [number, number][] = k === 0 ? [P[0][i], P[1][i], P[1][i2]] : [P[k][i], P[k + 1][i], P[k + 1][i2], P[k][i2]];
      const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length;
      const cy = pts.reduce((s, q) => s + q[1], 0) / pts.length;
      const dx = cx - ix;
      const dy = cy - iy;
      const dist = Math.hypot(dx, dy) || 1;
      const speed = 0.6 + rand() * 0.8;
      shards.push({
        pts,
        cx,
        cy,
        d: Math.min(1, dist / (R * 0.6)),
        vx: (dx / dist) * speed,
        vy: (dy / dist) * speed - 0.25,
        spin: (rand() - 0.5) * 3.2,
        minX: Math.min(...pts.map((q) => q[0])),
        minY: Math.min(...pts.map((q) => q[1])),
        maxX: Math.max(...pts.map((q) => q[0])),
        maxY: Math.max(...pts.map((q) => q[1])),
      });
    }
  }
  // Risslinien: Strahlen und Ringstücke
  const cracks: [number, number][][] = [];
  for (let i = 0; i < rays; i++) cracks.push(P.map((row) => row[i]));
  for (let k = 1; k < radii.length - 1; k++) cracks.push([...P[k], P[k][0]]);
  const out = { shards, cracks };
  shardCache.set(key, out);
  return out;
}

export const shatter: TransitionDef = {
  id: 'shatter',
  name: 'Glas zerspringt',
  category: 'wow',
  duration: 1.5,
  fn(ctx, a, b, p, w, h) {
    const { shards, cracks } = makeShards(w, h);
    const crackP = smooth(p / 0.2);
    const fly = clamp01((p - 0.2) / 0.8);
    if (fly <= 0) {
      ctx.drawImage(a, 0, 0, w, h);
    } else {
      // B dahinter, leicht herangezoomt und abgedunkelt
      drawScaled(ctx, b, w, h, 1.12 - 0.12 * easeOut(fly));
      ctx.fillStyle = `rgba(0, 0, 0, ${0.45 * (1 - easeOut(fly))})`;
      ctx.fillRect(0, 0, w, h);
      for (const s of shards) {
        const t = clamp01((fly - s.d * 0.35) / 0.65);
        if (t >= 1) continue;
        const e = easeIn(t);
        const dx = s.vx * e * w * 1.4;
        const dy = s.vy * e * h * 0.9 + 0.5 * e * e * h * 0.9;
        const sc = 1 - 0.35 * e;
        ctx.save();
        ctx.globalAlpha = 1 - smooth((t - 0.75) / 0.25);
        ctx.translate(s.cx + dx, s.cy + dy);
        ctx.rotate(s.spin * e);
        ctx.scale(sc, sc);
        ctx.translate(-s.cx, -s.cy);
        ctx.beginPath();
        s.pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
        ctx.closePath();
        ctx.save();
        ctx.clip();
        const x0 = Math.max(0, Math.floor(s.minX));
        const y0 = Math.max(0, Math.floor(s.minY));
        const x1 = Math.min(w, Math.ceil(s.maxX));
        const y1 = Math.min(h, Math.ceil(s.maxY));
        if (x1 > x0 && y1 > y0) ctx.drawImage(a, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
        // Glanz auf der Scherbe
        ctx.fillStyle = `rgba(255, 255, 255, ${0.12 + 0.18 * Math.abs(Math.sin(s.spin * e * 2))})`;
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      }
    }
    // Risse wachsen vom Einschlag aus
    if (fly < 0.15 && crackP > 0) {
      ctx.save();
      ctx.globalAlpha = 1 - fly / 0.15;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 3;
      ctx.shadowColor = 'rgba(255, 255, 255, 0.8)';
      ctx.shadowBlur = 6;
      for (const c of cracks) {
        // Teilstück entlang der Linie bis zum Anteil crackP
        const pos = crackP * (c.length - 1);
        const n = Math.floor(pos);
        ctx.beginPath();
        ctx.moveTo(c[0][0], c[0][1]);
        for (let i = 1; i <= n; i++) ctx.lineTo(c[i][0], c[i][1]);
        if (n < c.length - 1) {
          const f = pos - n;
          ctx.lineTo(c[n][0] + (c[n + 1][0] - c[n][0]) * f, c[n][1] + (c[n + 1][1] - c[n][1]) * f);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
    // Lichtblitz beim Einschlag
    const flash = p < 0.08 ? p / 0.08 : 1 - smooth((p - 0.08) / 0.14);
    if (flash > 0) {
      const g = ctx.createRadialGradient(w * 0.52, h * 0.44, 0, w * 0.52, h * 0.44, 420);
      g.addColorStop(0, `rgba(255, 255, 255, ${0.85 * flash})`);
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  },
};

// ---------------------------------------------------------------- 3D-Würfel

export const cube: TransitionDef = {
  id: 'cube',
  name: '3D-Würfel',
  category: 'wow',
  duration: 1.3,
  fn(ctx, a, b, p, w, h) {
    const e = easeInOutCubic(p);
    const theta = -e * (Math.PI / 2);
    const D = w * 2.4;
    const half = w / 2;
    // während der Drehung etwas zurückweichen, damit der Würfel ganz sichtbar ist
    const back = Math.sin(Math.PI * e) * w * 0.55;
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0d2033');
    bg.addColorStop(1, '#04101c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const N = 80;
    // Fläche: Anfangs- und Endkante im Würfel-Koordinatensystem (x, z), Mittelpunkt bei z = half
    const face = (img: CanvasImageSource, x0: number, z0: number, x1: number, z1: number) => {
      const rot = (x: number, z: number) => {
        const c = Math.cos(theta);
        const s = Math.sin(theta);
        return [x * c - z * s, x * s + z * c] as const;
      };
      const [ax, az] = rot(x0, z0);
      const [bx, bz] = rot(x1, z1);
      const proj = (x: number, z: number) => {
        const zz = z + half + back;
        const k = D / (D + zz);
        return { x: w / 2 + x * k, k };
      };
      const pa = proj(ax, az);
      const pb = proj(bx, bz);
      if (pb.x - pa.x < 1) return; // Rückseite
      // Licht: Normalenwinkel zur Kamera
      // Anteil der Fläche, der zur Kamera zeigt (1 = frontal)
      const light = Math.max(0, (bx - ax) / Math.hypot(bx - ax, bz - az));
      const iw = w;
      for (let i = 0; i < N; i++) {
        const u0 = i / N;
        const u1 = (i + 1) / N;
        const q0 = proj(ax + (bx - ax) * u0, az + (bz - az) * u0);
        const q1 = proj(ax + (bx - ax) * u1, az + (bz - az) * u1);
        const k = (q0.k + q1.k) / 2;
        const hh = h * k;
        const dx = q0.x;
        const dw = q1.x - q0.x + 0.8;
        if (dw <= 0) continue;
        ctx.drawImage(img, u0 * iw, 0, iw / N, h, dx, h / 2 - hh / 2, dw, hh);
      }
      // Schattierung und Kante
      const k0 = pa.k;
      const k1 = pb.k;
      ctx.beginPath();
      ctx.moveTo(pa.x, h / 2 - (h * k0) / 2);
      ctx.lineTo(pb.x, h / 2 - (h * k1) / 2);
      ctx.lineTo(pb.x, h / 2 + (h * k1) / 2);
      ctx.lineTo(pa.x, h / 2 + (h * k0) / 2);
      ctx.closePath();
      ctx.fillStyle = `rgba(0, 0, 0, ${0.7 * (1 - light)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.25 * Math.sin(Math.PI * e)})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    };
    // A vorn (z = -half), B rechts (x = +half)
    face(a, -half, -half, half, -half);
    face(b, half, -half, half, half);
    // Spiegelung am Boden
    const refl = 0.18 * Math.sin(Math.PI * e);
    if (refl > 0.01) {
      const g = ctx.createLinearGradient(0, h * 0.82, 0, h);
      g.addColorStop(0, `rgba(120, 170, 220, ${refl})`);
      g.addColorStop(1, 'rgba(120, 170, 220, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, h * 0.82, w, h * 0.18);
    }
  },
};

// ---------------------------------------------------------------- Strudel

export const whirlpool: TransitionDef = {
  id: 'whirlpool',
  name: 'Strudel',
  category: 'wow',
  duration: 1.6,
  fn(ctx, a, b, p, w, h) {
    const cx = w / 2;
    const cy = h / 2;
    const R = Math.hypot(w, h) / 2 + 4;
    const first = p < 0.5;
    const img = first ? a : b;
    // q: 0 = ruhig, 1 = voll im Strudel
    const q = first ? easeIn(p / 0.5) : 1 - easeOut((p - 0.5) / 0.5);
    const twist = q * Math.PI * 4.5 * (first ? 1 : -1) * -1;
    const zoom = 1 - 0.55 * q;
    ctx.drawImage(img, 0, 0, w, h);
    ctx.fillStyle = `rgba(3, 26, 44, ${Math.min(1, 1.4 * q)})`;
    ctx.fillRect(0, 0, w, h);
    const rings = 36;
    for (let i = rings - 1; i >= 0; i--) {
      const r0 = (i / rings) * R;
      const r1 = ((i + 1) / rings) * R + 1.5;
      const m = 1 - (i + 0.5) / rings; // innen stärker verdreht
      const ang = twist * m * m;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r1, 0, Math.PI * 2);
      if (r0 > 0) ctx.arc(cx, cy, r0, 0, Math.PI * 2, true);
      ctx.clip();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      // innen kleiner: wird in die Mitte gesaugt
      const s = zoom * (1 - 0.35 * q * m);
      ctx.scale(s, s);
      ctx.drawImage(img, -cx, -cy, w, h);
      ctx.restore();
    }
    // dunkler Schlund in der Mitte und Spiralschaum
    if (q > 0.02) {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.75);
      g.addColorStop(0, `rgba(2, 12, 24, ${0.95 * q})`);
      g.addColorStop(0.35, `rgba(4, 30, 50, ${0.45 * q})`);
      g.addColorStop(1, 'rgba(4, 30, 50, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.strokeStyle = `rgba(220, 240, 255, ${0.35 * q})`;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      for (let arm = 0; arm < 4; arm++) {
        ctx.beginPath();
        for (let t = 0; t <= 1; t += 0.02) {
          const r = 40 + t * R * 0.9;
          const an = arm * (Math.PI / 2) + t * 5 + twist * (1 - t) * 0.6 + p * 6;
          const x = cx + Math.cos(an) * r;
          const y = cy + Math.sin(an) * r;
          if (t === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  },
};

// ---------------------------------------------------------------- Wassertropfen

interface Splash {
  vx: number;
  vy: number;
  r: number;
}
const splashCache: Splash[] = [];
function splashes(): Splash[] {
  if (splashCache.length) return splashCache;
  const rand = rng(23);
  for (let i = 0; i < 18; i++) {
    const an = -Math.PI / 2 + (rand() - 0.5) * 2.2;
    const sp = 500 + rand() * 700;
    splashCache.push({ vx: Math.cos(an) * sp, vy: Math.sin(an) * sp, r: 6 + rand() * 12 });
  }
  return splashCache;
}

export const drop: TransitionDef = {
  id: 'drop',
  name: 'Wassertropfen',
  category: 'wow',
  duration: 1.7,
  fn(ctx, a, b, p, w, h) {
    const ix = w / 2;
    const iy = h * 0.46;
    const R = Math.hypot(w, h) * 0.62;
    const fall = clamp01(p / 0.16);
    const t = clamp01((p - 0.16) / 0.84); // nach dem Aufprall
    const reveal = easeInOutCubic(clamp01((t - 0.08) / 0.92)) * R;

    ctx.drawImage(a, 0, 0, w, h);

    // Ringwellen auf A, außerhalb der Öffnung
    if (t > 0) {
      for (let k = 0; k < 5; k++) {
        const rr = reveal + 60 + k * 120 + t * 260;
        const amp = (1 - t) * (1 - k / 5);
        if (amp <= 0.02 || rr > R * 1.4) continue;
        ctx.save();
        ctx.beginPath();
        ctx.arc(ix, iy, rr + 34, 0, Math.PI * 2);
        ctx.arc(ix, iy, Math.max(0, rr - 34), 0, Math.PI * 2, true);
        ctx.clip();
        drawScaled(ctx, a, w, h, 1 + 0.035 * amp, ix, iy);
        ctx.restore();
        ctx.save();
        ctx.lineWidth = 6;
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.45 * amp})`;
        ctx.beginPath();
        ctx.arc(ix, iy, rr - 12, Math.PI * 1.05, Math.PI * 1.95);
        ctx.stroke();
        ctx.strokeStyle = `rgba(0, 20, 40, ${0.35 * amp})`;
        ctx.beginPath();
        ctx.arc(ix, iy, rr + 14, Math.PI * 0.05, Math.PI * 0.95);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Öffnung mit B, am Rand Lichtbrechung (Lupenring)
    if (reveal > 1) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(ix, iy, reveal, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(b, 0, 0, w, h);
      const band = Math.min(90, reveal * 0.4);
      ctx.beginPath();
      ctx.arc(ix, iy, reveal, 0, Math.PI * 2);
      ctx.arc(ix, iy, Math.max(0, reveal - band), 0, Math.PI * 2, true);
      ctx.clip();
      drawScaled(ctx, b, w, h, 0.92, ix, iy);
      const g = ctx.createRadialGradient(ix, iy, Math.max(0, reveal - band), ix, iy, reveal);
      g.addColorStop(0, 'rgba(255, 255, 255, 0)');
      g.addColorStop(0.7, 'rgba(180, 225, 255, 0.18)');
      g.addColorStop(1, 'rgba(255, 255, 255, 0.55)');
      ctx.fillStyle = g;
      ctx.fillRect(ix - reveal, iy - reveal, reveal * 2, reveal * 2);
      ctx.restore();
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(ix, iy, reveal, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // fallender Tropfen
    if (fall < 1) {
      const y = -120 + easeIn(fall) * (iy + 120);
      const r = 34;
      ctx.save();
      ctx.translate(ix, y);
      ctx.beginPath();
      ctx.moveTo(0, -r * 2.4);
      ctx.bezierCurveTo(r * 0.5, -r, r, -r * 0.2, r, r * 0.25);
      ctx.arc(0, r * 0.25, r, 0, Math.PI);
      ctx.bezierCurveTo(-r, -r * 0.2, -r * 0.5, -r, 0, -r * 2.4);
      const g = ctx.createLinearGradient(-r, -r, r, r);
      g.addColorStop(0, 'rgba(230, 248, 255, 0.95)');
      g.addColorStop(1, 'rgba(90, 170, 220, 0.85)');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.35, -r * 0.1, r * 0.18, r * 0.32, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Spritzer beim Aufprall
    const st = (p - 0.16) / 0.4;
    if (st > 0 && st < 1) {
      ctx.save();
      for (const s of splashes()) {
        const tt = st * 0.9;
        const x = ix + s.vx * tt;
        const y = iy + s.vy * tt + 0.5 * 2600 * tt * tt;
        ctx.fillStyle = `rgba(235, 248, 255, ${0.9 * (1 - st)})`;
        ctx.beginPath();
        ctx.arc(x, y, s.r * (1 - st * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  },
};

// ---------------------------------------------------------------- Flagge im Wind

export const flag: TransitionDef = {
  id: 'flag',
  name: 'Flagge im Wind',
  category: 'wow',
  duration: 1.6,
  fn(ctx, a, b, p, w, h) {
    // B dahinter, wird heller
    const reveal = smooth((p - 0.25) / 0.6);
    drawScaled(ctx, b, w, h, 1.06 - 0.06 * reveal);
    ctx.fillStyle = `rgba(0, 0, 0, ${0.5 * (1 - reveal)})`;
    ctx.fillRect(0, 0, w, h);

    const wind = smooth(p / 0.35); // Wellen werden stärker
    const go = easeIn(clamp01((p - 0.3) / 0.7)); // löst sich und fliegt
    const N = 72;
    const sw = w / N;
    const time = p * 14;
    // Lage einer Kante bei u (0 = Mast links, 1 = freies Ende)
    const xAt = (u: number) => u * w * (1 - 0.04 * wind) + go * w * (1.1 + 0.9 * u * u) * 1.2;
    for (let i = 0; i < N; i++) {
      const u = (i + 0.5) / N;
      // am Mast fest, zum freien Ende hin stärker
      const amp = (30 + 110 * u) * wind;
      const phase = u * 7 - time;
      const dy = Math.sin(phase) * amp;
      const slope = Math.cos(phase);
      const x0 = xAt(i / N);
      const x1 = xAt((i + 1) / N);
      const y = dy - go * h * 0.5 * (0.5 + u);
      const squash = 1 - 0.06 * wind * Math.abs(slope) - 0.3 * go * u;
      const hh = h * squash;
      ctx.globalAlpha = 1 - smooth((go - 0.7) / 0.3);
      ctx.drawImage(a, i * sw, 0, sw + 1, h, x0, y + (h - hh) / 2, x1 - x0 + 1.2, hh);
      // Falten: Licht und Schatten nach Neigung
      const shade = slope * wind * 0.28;
      ctx.fillStyle = shade > 0 ? `rgba(255, 255, 255, ${shade * 0.6})` : `rgba(0, 0, 0, ${-shade})`;
      ctx.fillRect(x0, y + (h - hh) / 2, x1 - x0 + 1.2, hh);
    }
    ctx.globalAlpha = 1;
  },
};

// ---------------------------------------------------------------- Sand und Gischt

interface Grain {
  sx: number;
  sy: number;
  t0: number;
  vx: number;
  vy: number;
  wob: number;
}
const grainCache = new Map<string, { grains: Grain[]; size: number }>();

function grains(w: number, h: number) {
  const key = `${w}x${h}`;
  const hit = grainCache.get(key);
  if (hit) return hit;
  const size = 30;
  const rand = rng(41);
  const list: Grain[] = [];
  for (let y = 0; y < h; y += size) {
    for (let x = 0; x < w; x += size) {
      // Wind von links unten: erst links, dann nach rechts
      const t0 = (x / w) * 0.45 + (1 - y / h) * 0.12 + rand() * 0.12;
      list.push({ sx: x, sy: y, t0, vx: 0.8 + rand() * 0.9, vy: -(0.25 + rand() * 0.55), wob: rand() * Math.PI * 2 });
    }
  }
  const out = { grains: list, size };
  grainCache.set(key, out);
  return out;
}

export const sand: TransitionDef = {
  id: 'sand',
  name: 'Sand und Gischt',
  category: 'wow',
  duration: 1.8,
  fn(ctx, a, b, p, w, h) {
    const { grains: list, size } = grains(w, h);
    const t = p * 1.05;
    drawScaled(ctx, b, w, h, 1.05 - 0.05 * smooth(p));
    for (const g of list) {
      const k = (t - g.t0) / 0.42;
      if (k >= 1) continue;
      if (k <= 0) {
        ctx.globalAlpha = 1;
        ctx.drawImage(a, g.sx, g.sy, size + 1, size + 1, g.sx, g.sy, size + 1, size + 1);
        continue;
      }
      const e = easeIn(k);
      const x = g.sx + g.vx * e * w * 0.9 + Math.sin(g.wob + k * 9) * 18 * k;
      const y = g.sy + g.vy * e * h * 0.35;
      const s = size * (1 - 0.75 * k);
      ctx.globalAlpha = 1 - k;
      ctx.drawImage(a, g.sx, g.sy, size, size, x, y, s, s);
      // Gischt: helle Funken an den fliegenden Körnern
      if ((g.sx + g.sy) % 4 === 0) {
        ctx.fillStyle = `rgba(255, 255, 255, ${0.8 * (1 - k)})`;
        ctx.fillRect(x + s * 0.3, y - 6, 5, 5);
      }
    }
    ctx.globalAlpha = 1;
  },
};
