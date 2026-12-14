/**
 * Kino-Titelbild: Foto (oder Himmel ohne Foto) blendet dunkel und unscharf auf, wird in 2 s hell
 * und scharf und zoomt dabei langsam heran. Dazu eine Farbstimmung und optional Glitzern, Möwen oder Regen.
 *
 * Für das Handy vorbereitet: Foto, Stimmung, Unschärfe und Abdunklung der Ränder werden einmal
 * „eingebacken“. Pro Bild wird nur noch skaliert, überblendet und gezeichnet (kein ctx.filter pro Bild).
 */
import { VIDEO } from '../config';
import { drawLogo, LOGO_ASPECT } from '../brand/logo';
import { containRect, coverRect } from '../media/photo';
import { TITLE_SEC } from './cards';
import { fitText, font } from './text';
import { smooth } from './timeline';

export type TitleMood = 'natural' | 'morning' | 'turquoise' | 'sunset' | 'storm';
export type TitleEffect = 'none' | 'sparkle' | 'gulls' | 'rain';
export type TitleLevel = 'light' | 'medium' | 'strong';

export interface TitleStyle {
  mood: TitleMood;
  effect: TitleEffect;
  level: TitleLevel;
}

export const DEFAULT_TITLE_STYLE: TitleStyle = { mood: 'natural', effect: 'none', level: 'medium' };

interface MoodDef {
  id: TitleMood;
  label: string;
  /** Farbverlauf über dem Foto (soft-light), oben und unten */
  top?: string;
  bottom?: string;
  /** leichte Tönung (Blendmodus color) */
  tint?: string;
  /** Entsättigen 0..1 */
  desat?: number;
  /** Himmel ohne Foto: oben, Mitte, unten */
  sky: [string, string, string];
}

export const TITLE_MOODS: readonly MoodDef[] = [
  { id: 'natural', label: 'Natürlich', sky: ['#0d2a45', '#0a2038', '#06121f'] },
  { id: 'morning', label: 'Morgenblau', top: 'rgba(168,208,255,0.8)', bottom: 'rgba(14,58,112,0.7)', tint: 'rgba(40,90,170,0.18)', sky: ['#9cc4ea', '#2b5f8f', '#0b2238'] },
  { id: 'turquoise', label: 'Türkis', top: 'rgba(143,248,234,0.6)', bottom: 'rgba(0,122,128,0.6)', tint: 'rgba(0,200,190,0.1)', sky: ['#bff3ee', '#2aa5b0', '#053d4a'] },
  { id: 'sunset', label: 'Sonnenuntergang', top: 'rgba(255,154,64,0.85)', bottom: 'rgba(122,31,85,0.7)', tint: 'rgba(255,120,40,0.16)', sky: ['#ffb36b', '#c8546a', '#2a1238'] },
  { id: 'storm', label: 'Sturmgrau', top: 'rgba(170,180,189,0.5)', bottom: 'rgba(20,28,36,0.6)', desat: 0.75, sky: ['#7d8893', '#3a4550', '#141b22'] },
];

export const TITLE_EFFECTS: readonly { id: TitleEffect; label: string }[] = [
  { id: 'none', label: 'Aus' },
  { id: 'sparkle', label: '✨ Glitzern' },
  { id: 'gulls', label: '🕊️ Möwen' },
  { id: 'rain', label: '🌧️ Regen' },
];

export const TITLE_LEVELS: readonly { id: TitleLevel; label: string }[] = [
  { id: 'light', label: 'Leicht' },
  { id: 'medium', label: 'Mittel' },
  { id: 'strong', label: 'Stark' },
];

export function isMood(v: unknown): v is TitleMood {
  return TITLE_MOODS.some((m) => m.id === v);
}
export function isEffect(v: unknown): v is TitleEffect {
  return TITLE_EFFECTS.some((m) => m.id === v);
}
export function isLevel(v: unknown): v is TitleLevel {
  return TITLE_LEVELS.some((m) => m.id === v);
}

function moodDef(id: TitleMood): MoodDef {
  return TITLE_MOODS.find((m) => m.id === id) ?? TITLE_MOODS[0];
}

/** Größte Zoomstufe am Ende des Titels */
const ZOOM = 1.08;
/** So lange dauert das Aufblenden (dunkel/unscharf → hell/scharf) */
const REVEAL_SEC = 2;
/** Breiter als das (Panorama) wird das Foto nicht mehr beschnitten, sondern auf unscharfem Grund gezeigt */
const FILL_MAX_WIDE = 1.8;

export type TitleSource = CanvasImageSource & { width: number; height: number };

function canvas(w: number, h: number): HTMLCanvasElement {
  return Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
}

function easeOut(x: number): number {
  const c = Math.min(1, Math.max(0, x));
  return 1 - Math.pow(1 - c, 3);
}

/** Kleiner deterministischer Zufall: gleiches Ergebnis in Vorschau und Export */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Abdunklung der Ränder und unten (Schutz für den Text). Für alle Titel gleich, darum nur einmal. */
let overlay: HTMLCanvasElement | null = null;
function overlayLayer(): HTMLCanvasElement {
  if (overlay) return overlay;
  const W = VIDEO.width;
  const H = VIDEO.height;
  overlay = canvas(W, H);
  const g = overlay.getContext('2d')!;
  const v = g.createRadialGradient(W / 2, H * 0.45, H * 0.25, W / 2, H * 0.5, H * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = v;
  g.fillRect(0, 0, W, H);
  const s = g.createLinearGradient(0, H * 0.48, 0, H);
  s.addColorStop(0, 'rgba(0,0,0,0)');
  s.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  s.addColorStop(1, 'rgba(0,0,0,0.7)');
  g.fillStyle = s;
  g.fillRect(0, H * 0.48, W, H * 0.52);
  return overlay;
}

/** Glanzpunkt für das Glitzern, einmal vorgezeichnet */
let sparkSprite: HTMLCanvasElement | null = null;
function spark(): HTMLCanvasElement {
  if (sparkSprite) return sparkSprite;
  sparkSprite = canvas(64, 64);
  const g = sparkSprite.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.15, 'rgba(255,250,230,0.8)');
  r.addColorStop(1, 'rgba(255,240,200,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(32, 2);
  g.lineTo(32, 62);
  g.moveTo(2, 32);
  g.lineTo(62, 32);
  g.stroke();
  return sparkSprite;
}

/** Partikel mit Tiefe (fern = klein und langsam, nah = groß und schnell). Feste Arrays, keine Objekte pro Bild. */
class Particles {
  private readonly n: number;
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly z: Float32Array;
  private readonly ph: Float32Array;
  private readonly sp: Float32Array;

  constructor(
    private readonly effect: TitleEffect,
    level: TitleLevel,
    seed: number,
    /** Bereich für das Glitzern (Wasser), Anteil der Höhe */
    private readonly waterTop: number,
    private readonly waterBottom: number,
    /** Möwen hell statt dunkel (auf dunklem Grund) */
    private readonly lightBirds: boolean,
  ) {
    const k = level === 'light' ? 1 : level === 'strong' ? 3.2 : 2;
    const per = effect === 'sparkle' ? 45 : effect === 'gulls' ? 3 : effect === 'rain' ? 160 : 0;
    this.n = Math.round(per * k);
    this.x = new Float32Array(this.n);
    this.y = new Float32Array(this.n);
    this.z = new Float32Array(this.n);
    this.ph = new Float32Array(this.n);
    this.sp = new Float32Array(this.n);
    const r = rng(seed);
    for (let i = 0; i < this.n; i++) {
      this.x[i] = r();
      this.y[i] = r();
      this.z[i] = r();
      this.ph[i] = r() * Math.PI * 2;
      this.sp[i] = 0.6 + r() * 1.4;
    }
  }

  draw(ctx: CanvasRenderingContext2D, t: number): void {
    if (!this.n) return;
    const W = VIDEO.width;
    const H = VIDEO.height;
    ctx.save();
    if (this.effect === 'sparkle') {
      const img = spark();
      ctx.globalCompositeOperation = 'lighter';
      const top = H * this.waterTop;
      const span = H * (this.waterBottom - this.waterTop);
      for (let i = 0; i < this.n; i++) {
        const tw = Math.pow(Math.max(0, Math.sin(t * 3.2 * this.sp[i] + this.ph[i])), 6);
        if (tw < 0.02) continue;
        const z = this.z[i];
        const s = (14 + 46 * z) * (0.6 + 0.4 * tw);
        ctx.globalAlpha = tw * (0.5 + 0.5 * z);
        ctx.drawImage(img, this.x[i] * W - s / 2 + Math.sin(t * 0.5 + this.ph[i]) * 6, top + this.y[i] * span - s / 2, s, s);
      }
    } else if (this.effect === 'gulls') {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const rgb = this.lightBirds ? '225,232,240' : '20,24,30';
      for (let i = 0; i < this.n; i++) {
        const z = this.z[i];
        const s = 26 + 60 * z;
        const dir = this.ph[i] > Math.PI ? 1 : -1;
        const x = (this.x[i] * 1.4 - 0.2 + t * (0.03 + 0.05 * z) * dir) * W;
        const y = H * (0.08 + 0.38 * this.y[i]) + Math.sin(t * 1.3 + this.ph[i]) * 10;
        const flap = Math.sin(t * (5 + 3 * this.sp[i]) + this.ph[i]);
        ctx.strokeStyle = `rgba(${rgb},${(0.55 + 0.4 * z).toFixed(2)})`;
        ctx.lineWidth = 2.5 + 4 * z;
        ctx.beginPath();
        ctx.moveTo(x - s, y - flap * s * 0.35);
        ctx.quadraticCurveTo(x - s * 0.45, y - s * 0.35 - flap * s * 0.2, x, y);
        ctx.quadraticCurveTo(x + s * 0.45, y - s * 0.35 - flap * s * 0.2, x + s, y - flap * s * 0.35);
        ctx.stroke();
      }
    } else if (this.effect === 'rain') {
      ctx.lineCap = 'round';
      for (let i = 0; i < this.n; i++) {
        const z = this.z[i];
        const len = 30 + 70 * z;
        const y = ((this.y[i] * (H + 200) + t * (900 + 1300 * z)) % (H + 200)) - 100;
        const x = this.x[i] * W + y * 0.12;
        ctx.strokeStyle = `rgba(220,230,240,${(0.12 + 0.3 * z).toFixed(2)})`;
        ctx.lineWidth = 1 + 2.5 * z;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + len * 0.12, y + len);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

/** Fertig vorbereitetes Titelbild (Hintergrund ohne Text). */
export class TitleLook {
  private readonly sharp: HTMLCanvasElement | null;
  private readonly soft: HTMLCanvasElement | null;
  private readonly particles: Particles;
  private readonly mood: MoodDef;

  constructor(src: TitleSource | null, readonly style: TitleStyle, seed = 7) {
    this.mood = moodDef(style.mood);
    if (src && src.width > 0 && src.height > 0) {
      this.sharp = bake(src, this.mood);
      // Unscharfe Fassung in Viertelgröße, einmal weichgezeichnet
      this.soft = canvas(this.sharp.width / 4, this.sharp.height / 4);
      const g = this.soft.getContext('2d')!;
      g.filter = 'blur(4px)';
      g.drawImage(this.sharp, -8, -8, this.soft.width + 16, this.soft.height + 16);
      g.filter = 'none';
    } else {
      this.sharp = this.soft = null;
    }
    const photo = !!this.sharp;
    this.particles = new Particles(style.effect, style.level, seed, photo ? 0.3 : 0.6, photo ? 0.72 : 0.95, !photo && (style.mood === 'natural' || style.mood === 'storm'));
  }

  get hasPhoto(): boolean {
    return !!this.sharp;
  }

  /** Hintergrund des Titels zur Zeit local (Sekunden ab Beginn). */
  draw(ctx: CanvasRenderingContext2D, local: number): void {
    const W = VIDEO.width;
    const H = VIDEO.height;
    const e = easeOut(local / REVEAL_SEC);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (this.sharp && this.soft) {
      const z = 1 + (ZOOM - 1) * Math.min(1, Math.max(0, local / TITLE_SEC));
      const dw = W * z;
      const dh = H * z;
      const x = (W - dw) / 2;
      const y = (H - dh) / 2;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      if (e < 0.999) ctx.drawImage(this.soft, x, y, dw, dh);
      ctx.globalAlpha = e;
      ctx.drawImage(this.sharp, x, y, dw, dh);
      ctx.globalAlpha = 1;
    } else {
      this.drawSky(ctx, local, e);
    }
    // Aufhellen: von Helligkeit 0,3 auf 1
    const dark = 0.7 * (1 - e);
    if (dark > 0.002) {
      ctx.fillStyle = `rgba(0,0,0,${dark.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.drawImage(overlayLayer(), 0, 0);
    this.particles.draw(ctx, local);
    // Aus Schwarz aufblenden (erste 0,4 s)
    if (local < 0.4) {
      ctx.fillStyle = `rgba(0,0,0,${(1 - local / 0.4).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  /** Ohne Foto: Himmel in der Farbe der Stimmung, Lichtschein und ruhiges Meer mit Wellenlinien. */
  private drawSky(ctx: CanvasRenderingContext2D, t: number, e: number): void {
    const W = VIDEO.width;
    const H = VIDEO.height;
    const [c0, c1, c2] = this.mood.sky;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, c0);
    g.addColorStop(0.55, c1);
    g.addColorStop(1, c2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    if (this.mood.id !== 'natural') {
      const sy = H * (0.5 - 0.06 * e);
      const r = ctx.createRadialGradient(W / 2, sy, 0, W / 2, sy, 520);
      r.addColorStop(0, `rgba(255,240,210,${(0.55 * e).toFixed(3)})`);
      r.addColorStop(1, 'rgba(255,240,210,0)');
      ctx.fillStyle = r;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, H * 0.56, W, H * 0.44);
    }
    ctx.lineWidth = 3;
    for (let k = 0; k < 9; k++) {
      const baseY = H * 0.58 + k * k * 9 + k * 30;
      ctx.strokeStyle = `rgba(255,255,255,${(0.05 + k * 0.014).toFixed(3)})`;
      ctx.beginPath();
      for (let x = -20; x <= W + 20; x += 20) {
        const y = baseY + Math.sin(x / (120 + k * 14) + t * 0.9 + k * 0.7) * (4 + k * 2);
        if (x === -20) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
}

/** Foto auf Endgröße (inkl. Zoomreserve) bringen und die Stimmung einbacken. */
function bake(src: TitleSource, mood: MoodDef): HTMLCanvasElement {
  const BW = Math.round(VIDEO.width * ZOOM);
  const BH = Math.round(VIDEO.height * ZOOM);
  const c = canvas(BW, BH);
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  const aspect = src.width / src.height;
  if (aspect <= FILL_MAX_WIDE) {
    const r = coverRect(src.width, src.height, BW, BH);
    g.drawImage(src, r.x, r.y, r.w, r.h);
  } else {
    // Panorama: unscharfer Hintergrund, Foto vollständig in der Mitte
    const small = canvas(BW / 8, BH / 8);
    const sg = small.getContext('2d')!;
    const r = coverRect(src.width, src.height, small.width, small.height, 1.15);
    sg.filter = 'blur(6px)';
    sg.drawImage(src, r.x, r.y, r.w, r.h);
    g.drawImage(small, 0, 0, BW, BH);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(0, 0, BW, BH);
    const f = containRect(src.width, src.height, BW, BH);
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.45)';
    g.shadowBlur = 40;
    g.drawImage(src, f.x, f.y, f.w, f.h);
    g.restore();
  }
  if (mood.desat) {
    g.globalCompositeOperation = 'saturation';
    g.fillStyle = `rgba(128,128,128,${mood.desat})`;
    g.fillRect(0, 0, BW, BH);
  }
  if (mood.top && mood.bottom) {
    g.globalCompositeOperation = 'soft-light';
    const lg = g.createLinearGradient(0, 0, 0, BH);
    lg.addColorStop(0, mood.top);
    lg.addColorStop(1, mood.bottom);
    g.fillStyle = lg;
    g.fillRect(0, 0, BW, BH);
  }
  if (mood.tint) {
    g.globalCompositeOperation = 'color';
    g.fillStyle = mood.tint;
    g.fillRect(0, 0, BW, BH);
  }
  g.globalCompositeOperation = 'source-over';
  return c;
}

const GOLD = '#ffb547';
const GOLD_2 = '#d9a35a';
const MUTED = '#c9d6e3';

function setSpacing(ctx: CanvasRenderingContext2D, px: number): void {
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${px.toFixed(1)}px`;
}

/** Große Zeile: lieber etwas kleiner in einer Zeile als umgebrochen, sonst bis zu 3 Zeilen. */
function fitMain(ctx: CanvasRenderingContext2D, text: string, maxW: number): { lines: string[]; size: number } {
  if (!/\n/.test(text)) {
    for (let size = 112; size >= 80; size -= 4) {
      ctx.font = font(800, size);
      if (ctx.measureText(text).width <= maxW) return { lines: [text], size };
    }
  }
  return fitText(ctx, text, 800, maxW, 3, 104, 64);
}

/**
 * Text des Kino-Titels im unteren Drittel: Datum in Großbuchstaben (golden), feine Linie,
 * darunter groß „Start → Ziel“ bzw. der Törnname, optional zweite Sprache und Logo.
 */
export function drawCinemaText(ctx: CanvasRenderingContext2D, top: string[], main: string, mainSub: string, local: number, logo = false): void {
  const W = VIDEO.width;
  const H = VIDEO.height;
  const maxW = W - 160;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  // Maße bestimmen
  const topLines = top.filter((s) => s.trim()).slice(0, 2);
  const mainFit = main.trim() ? fitMain(ctx, main, maxW) : { lines: [], size: 0 };
  const subFit = mainSub.trim() ? fitText(ctx, mainSub, 600, maxW, 2, 60, 40) : { lines: [], size: 0 };
  const topH = topLines.length ? 46 * 1.25 + (topLines[1] ? 38 * 1.25 + 4 : 0) : 0;
  const lineGap = topLines.length && mainFit.lines.length ? 50 : 0;
  const mainH = mainFit.lines.length * mainFit.size * 1.12;
  const subH = subFit.lines.length ? 16 + subFit.lines.length * subFit.size * 1.15 : 0;
  const total = topH + lineGap + mainH + subH;
  const bottomLimit = H - (logo ? 470 : 240);
  let y = Math.min(H * 0.7 - total / 2, bottomLimit - total);

  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowOffsetY = 4;

  const a1 = smooth((local - 0.7) / 0.7);
  const a2 = smooth((local - 1.1) / 0.8);
  const a3 = easeOut((local - 0.9) / 1.0);
  if (topLines.length) {
    ctx.shadowBlur = 20;
    ctx.globalAlpha = a1;
    setSpacing(ctx, 3);
    ctx.font = font(600, 46);
    ctx.fillStyle = GOLD;
    const dy = (1 - a1) * 20;
    ctx.fillText(topLines[0].toLocaleUpperCase('de-DE'), W / 2, y + dy, maxW + 40);
    if (topLines[1]) {
      ctx.font = font(500, 38);
      ctx.fillStyle = GOLD_2;
      ctx.fillText(topLines[1].toLocaleUpperCase('de-DE'), W / 2, y + 46 * 1.25 + 4 + dy, maxW + 40);
    }
    setSpacing(ctx, 0);
    y += topH;
  }
  if (lineGap) {
    // feine Linie, wächst aus der Mitte
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.85 * Math.max(0, a3);
    ctx.fillStyle = GOLD;
    const lw = 220 * Math.max(0, a3);
    ctx.fillRect(W / 2 - lw / 2, y + 18, lw, 4);
    y += lineGap;
  }
  if (mainFit.lines.length) {
    ctx.shadowBlur = 30;
    ctx.globalAlpha = a2;
    ctx.font = font(800, mainFit.size);
    ctx.fillStyle = '#ffffff';
    setSpacing(ctx, (1 - a2) * 14);
    const dy = (1 - a2) * 24;
    mainFit.lines.forEach((l, k) => ctx.fillText(l, W / 2, y + dy + k * mainFit.size * 1.12, maxW + 40));
    setSpacing(ctx, 0);
    y += mainH;
  }
  if (subFit.lines.length) {
    const a4 = smooth((local - 1.4) / 0.8);
    ctx.shadowBlur = 20;
    ctx.globalAlpha = a4;
    ctx.font = 'italic ' + font(600, subFit.size);
    ctx.fillStyle = MUTED;
    subFit.lines.forEach((l, k) => ctx.fillText(l, W / 2, y + 16 + (1 - a4) * 20 + k * subFit.size * 1.15, maxW + 40));
  }
  ctx.restore();
  if (logo) {
    const lw = 220;
    drawLogo(ctx, true, (W - lw) / 2, H - 200 - lw / LOGO_ASPECT, lw, 0.9 * smooth((local - 1.4) / 0.8));
  }
}
