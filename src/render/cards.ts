import { VIDEO } from '../config';
import { font, fitText } from './text';
import { smooth } from './timeline';
import { FilmText } from '../i18n';
import type { Weather } from '../weather';

export interface DayInfo {
  /** ISO-Datum JJJJ-MM-TT oder leer. */
  date: string;
  start: string;
  dest: string;
  bay: string;
  dayText: string;
  /** Wind und Wetter (optional) */
  weather?: Weather;
}

const ACCENT = '#ffb547';
const TEXT = '#e6eef6';

export function formatDateDe(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}

export function routeLabel(info: DayInfo): string {
  const s = info.start.trim();
  const z = info.dest.trim();
  if (s && z) return `${s} → ${z}`;
  return s || z;
}

export function hasTitle(info: DayInfo): boolean {
  return Boolean(formatDateDe(info.date) || routeLabel(info));
}

export function hasEnd(info: DayInfo): boolean {
  return Boolean(info.bay.trim() || info.dayText.trim());
}

export const TITLE_SEC = 3.5;

/** Schlussbild-Dauer nach Textlänge: etwa 18 Zeichen pro Sekunde Lesezeit, 4 bis 12 s. */
export function endSeconds(info: DayInfo): number {
  const chars = info.bay.trim().length + info.dayText.trim().length;
  return Math.min(12, Math.max(4, 2.5 + chars / 18));
}

/** Schlichter maritimer Hintergrund: Verlauf und langsam laufende Wellenlinien. */
export function drawCardBackground(ctx: CanvasRenderingContext2D, t: number): void {
  const W = VIDEO.width;
  const H = VIDEO.height;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0d2a45');
  g.addColorStop(1, '#06121f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.lineWidth = 3;
  for (let k = 0; k < 6; k++) {
    const baseY = H * 0.74 + k * 46;
    ctx.strokeStyle = `rgba(169, 189, 208, ${0.05 + k * 0.018})`;
    ctx.beginPath();
    for (let x = -20; x <= W + 20; x += 20) {
      const y = baseY + Math.sin(x / 140 + t * 0.9 + k * 0.7) * (10 + k * 2);
      if (x === -20) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Ein Textblock blendet ein und gleitet dabei leicht nach oben. */
function enter(local: number, delay: number): { a: number; dy: number } {
  const a = smooth((local - delay) / 0.6);
  return { a, dy: (1 - a) * 30 };
}

const MUTED = '#a9bdd0';

/** Ein Textblock auf Titel- und Schlussbild. */
interface Block {
  text: string;
  weight: number;
  maxSize: number;
  minSize: number;
  maxLines: number;
  color: string;
  /** Zeilenhöhe relativ zur Schriftgröße */
  lineH: number;
  /** Abstand über dem Block */
  gap: number;
  delay: number;
  italic?: boolean;
  /** fester Text ohne Umbruch (z. B. Datum) */
  single?: boolean;
}

function fontFor(b: Block, size: number): string {
  return (b.italic ? 'italic ' : '') + font(b.weight, size);
}

/** Setzt Blöcke untereinander, mittig um centerY (nicht höher als minTop). */
function drawBlocks(ctx: CanvasRenderingContext2D, blocks: Block[], centerY: number, minTop: number, local: number): void {
  const W = VIDEO.width;
  const maxW = W - 2 * 100;
  const laid = blocks
    .filter((b) => b.text.trim())
    .map((b) => {
      if (b.single) {
        ctx.font = fontFor(b, b.maxSize);
        return { b, lines: [b.text], size: b.maxSize };
      }
      const f = fitText(ctx, b.text, b.weight, maxW, b.maxLines, b.maxSize, b.minSize);
      return { b, lines: f.lines, size: f.size };
    });
  const height = laid.reduce((h, l, i) => h + (i ? l.b.gap : 0) + l.lines.length * l.size * l.b.lineH, 0);
  let y = Math.max(minTop, centerY - height / 2);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const base = ctx.globalAlpha;
  laid.forEach((l, i) => {
    if (i) y += l.b.gap;
    const e = enter(local, l.b.delay);
    ctx.globalAlpha = base * e.a;
    ctx.font = fontFor(l.b, l.size);
    ctx.fillStyle = l.b.color;
    l.lines.forEach((line, k) => ctx.fillText(line, W / 2, y + e.dy + k * l.size * l.b.lineH, maxW + 60));
    y += l.lines.length * l.size * l.b.lineH;
  });
  ctx.restore();
}

export function drawTitleCard(ctx: CanvasRenderingContext2D, info: DayInfo, local: number, ft: FilmText = new FilmText()): void {
  drawTitleText(ctx, ft.date(info.date), routeLabel(info), local);
}

/**
 * Titelbild: kleine Zeile oben (z. B. Datum, zweisprachig zwei Zeilen),
 * große Zeile darunter (z. B. Start → Ziel oder Törnname), optional eine zweite Sprache des großen Texts.
 */
export function drawTitleText(ctx: CanvasRenderingContext2D, date: string[], main: string, local: number, mainSub = ''): void {
  drawCardBackground(ctx, local);
  const blocks: Block[] = [];
  if (date[0]) blocks.push({ text: date[0], weight: 600, maxSize: 50, minSize: 50, maxLines: 1, color: ACCENT, lineH: 1.2, gap: 0, delay: 0.3, single: true });
  if (date[1]) blocks.push({ text: date[1], weight: 500, maxSize: 40, minSize: 40, maxLines: 1, color: '#d9a35a', lineH: 1.2, gap: 6, delay: 0.4, single: true });
  if (main) blocks.push({ text: main, weight: 800, maxSize: 110, minSize: 64, maxLines: 4, color: '#ffffff', lineH: 1.15, gap: 40, delay: 0.6 });
  if (mainSub) blocks.push({ text: mainSub, weight: 600, maxSize: 64, minSize: 44, maxLines: 3, color: MUTED, lineH: 1.15, gap: 18, delay: 0.8 });
  drawBlocks(ctx, blocks, VIDEO.height * 0.42, 140, local);
}

export function drawEndCard(ctx: CanvasRenderingContext2D, info: DayInfo, local: number, contact = '', ft: FilmText = new FilmText()): void {
  const W = VIDEO.width;
  const H = VIDEO.height;
  drawCardBackground(ctx, local);
  const bay = ft.own(info.bay);
  const text = ft.own(info.dayText);
  const blocks: Block[] = [];
  if (bay.length) {
    blocks.push({ text: `⚓ ${ft.line('anchorage')}`, weight: 600, maxSize: 40, minSize: 40, maxLines: 1, color: ACCENT, lineH: 1.2, gap: 0, delay: 0.3, single: true });
    blocks.push({ text: bay[0], weight: 800, maxSize: 96, minSize: 60, maxLines: 3, color: '#ffffff', lineH: 1.15, gap: 22, delay: 0.3 });
    if (bay[1]) blocks.push({ text: bay[1], weight: 600, maxSize: 60, minSize: 42, maxLines: 2, color: MUTED, lineH: 1.15, gap: 10, delay: 0.5 });
  }
  if (text.length) {
    const two = text.length === 2;
    blocks.push({ text: text[0], weight: 400, maxSize: 50, minSize: 34, maxLines: two ? 8 : 14, color: TEXT, lineH: 1.4, gap: 56, delay: bay.length ? 0.9 : 0.3 });
    if (text[1]) blocks.push({ text: text[1], weight: 400, maxSize: 42, minSize: 30, maxLines: 8, color: MUTED, lineH: 1.4, gap: 34, delay: bay.length ? 1.2 : 0.6, italic: true });
  }
  drawBlocks(ctx, blocks, H * 0.44, 140, local);
  if (contact) {
    const e = enter(local, 1.4);
    ctx.save();
    ctx.globalAlpha *= e.a * 0.85;
    ctx.font = font(500, 36);
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(contact, W / 2, H - 260 + e.dy, W - 120);
    ctx.restore();
  }
}
