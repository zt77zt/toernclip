import { VIDEO } from '../config';
import { font, fitText } from './text';
import { smooth } from './timeline';

export interface DayInfo {
  /** ISO-Datum JJJJ-MM-TT oder leer. */
  date: string;
  start: string;
  dest: string;
  bay: string;
  dayText: string;
}

const ACCENT = '#ffb547';
const TEXT = '#e6eef6';

export function formatDateDe(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}

/** "9.–15. Oktober 2026" bzw. "28. Sept. – 4. Okt. 2026" */
export function formatDateRangeDe(fromIso: string, toIso: string): string {
  const p = (iso: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  };
  const a = p(fromIso);
  const b = p(toIso);
  if (!a) return '';
  const long = (d: Date) => new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  if (!b || fromIso === toIso) return long(a);
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) return `${a.getDate()}.–${long(b)}`;
  const short = (d: Date) => new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' }).format(d);
  return `${short(a)} – ${a.getFullYear() === b.getFullYear() ? short(b) + ' ' + b.getFullYear() : long(b)}`;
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

export function drawTitleCard(ctx: CanvasRenderingContext2D, info: DayInfo, local: number): void {
  drawTitleText(ctx, formatDateDe(info.date), routeLabel(info), local);
}

/** Titelbild: kleine Zeile oben (z. B. Datum), große Zeile darunter (z. B. Start → Ziel oder Törnname). */
export function drawTitleText(ctx: CanvasRenderingContext2D, date: string, route: string, local: number): void {
  const W = VIDEO.width;
  const H = VIDEO.height;
  drawCardBackground(ctx, local);
  const maxW = W - 2 * 100;

  const r = route ? fitText(ctx, route, 800, maxW, 4, 110, 64) : { lines: [], size: 0 };
  const routeLineH = r.size * 1.15;
  const dateSize = 50;
  const gap = route && date ? 40 : 0;
  const blockH = (date ? dateSize : 0) + gap + r.lines.length * routeLineH;
  let y = H * 0.42 - blockH / 2;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const base = ctx.globalAlpha;
  if (date) {
    const e = enter(local, 0.3);
    ctx.globalAlpha = base * e.a;
    ctx.font = font(600, dateSize);
    ctx.fillStyle = ACCENT;
    ctx.fillText(date, W / 2, y + e.dy);
    y += dateSize + gap;
  }
  if (route) {
    const e = enter(local, 0.6);
    ctx.globalAlpha = base * e.a;
    ctx.font = font(800, r.size);
    ctx.fillStyle = '#ffffff';
    r.lines.forEach((l, i) => ctx.fillText(l, W / 2, y + e.dy + i * routeLineH));
  }
  ctx.restore();
}

export function drawEndCard(ctx: CanvasRenderingContext2D, info: DayInfo, local: number, contact = ''): void {
  const W = VIDEO.width;
  const H = VIDEO.height;
  drawCardBackground(ctx, local);
  const bay = info.bay.trim();
  const text = info.dayText.trim();
  const maxW = W - 2 * 100;

  const b = bay ? fitText(ctx, bay, 800, maxW, 3, 96, 60) : { lines: [], size: 0 };
  const bayLineH = b.size * 1.15;
  const t = text ? fitText(ctx, text, 400, maxW, 14, 50, 34) : { lines: [], size: 0 };
  const textLineH = t.size * 1.4;
  const labelSize = 40;
  const gapLabel = bay ? 22 : 0;
  const gapText = bay && text ? 56 : 0;
  const blockH = (bay ? labelSize + gapLabel + b.lines.length * bayLineH : 0) + gapText + t.lines.length * textLineH;
  let y = Math.max(140, H * 0.44 - blockH / 2);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const base = ctx.globalAlpha;
  if (bay) {
    const e = enter(local, 0.3);
    ctx.globalAlpha = base * e.a;
    ctx.font = font(600, labelSize);
    ctx.fillStyle = ACCENT;
    ctx.fillText('⚓ Ankerplatz', W / 2, y + e.dy);
    y += labelSize + gapLabel;
    ctx.font = font(800, b.size);
    ctx.fillStyle = '#ffffff';
    b.lines.forEach((l, i) => ctx.fillText(l, W / 2, y + e.dy + i * bayLineH));
    y += b.lines.length * bayLineH + gapText;
  }
  if (text) {
    const e = enter(local, bay ? 0.9 : 0.3);
    ctx.globalAlpha = base * e.a;
    ctx.font = font(400, t.size);
    ctx.fillStyle = TEXT;
    t.lines.forEach((l, i) => ctx.fillText(l, W / 2, y + e.dy + i * textLineH));
  }
  if (contact) {
    const e = enter(local, 1.4);
    ctx.globalAlpha = base * e.a * 0.85;
    ctx.font = font(500, 36);
    ctx.fillStyle = '#a9bdd0';
    ctx.fillText(contact, W / 2, H - 260 + e.dy, W - 120);
  }
  ctx.restore();
}
