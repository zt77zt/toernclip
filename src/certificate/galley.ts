/**
 * Kombüsenplan zum Ausdrucken (Entwurf): A4 quer, eine Zeile pro Tag, eine Spalte pro Crewmitglied
 * (ohne Skipper), Kästchen zum Ankreuzen für Frühstück, Kochen und Spülen.
 */
import type { Lang } from '../i18n';
import { canvasesToPdf } from './pdf';

export interface GalleyData {
  lang: Lang;
  toernName: string;
  yacht: string;
  /** Vornamen der Crew, ohne Skipper */
  names: string[];
  /** erster Tag JJJJ-MM-TT */
  start: string;
  days: number;
  breakfast: boolean;
  /** leere Spalten für Nachzügler */
  spare: number;
  /** wie viele Leute pro Dienst und Tag */
  perDay: { breakfast: number; cook: number; wash: number };
  fileBase: string;
}

export interface Share {
  min: number;
  max: number;
}

/** Faire Verteilung: wie oft jeder einen Dienst übernimmt (bei ungerader Teilung „min–max“). */
export function fairShare(slots: number, people: number): Share {
  if (people <= 0) return { min: 0, max: 0 };
  return { min: Math.floor(slots / people), max: Math.ceil(slots / people) };
}

const range = (s: Share) => (s.min === s.max ? `${s.min}` : `${s.min}–${s.max}`);

const T = {
  de: { head: 'Kombüsenplan', how: 'Kreuz an, wann du was übernimmst.', perDay: 'Pro Tag', each: (days: number, n: number) => `Bei ${days} Tagen und ${n} Leuten übernimmt jeder`, services: 'Dienste', soll: 'Soll', day: 'Tag', rest: 'Restaurant', breakfast: 'Frühstück', cook: 'Kochen', wash: 'Spülen', short: ['Früh', 'Kochen', 'Spülen'], letter: ['F', 'K', 'S'], count: 'Anzahl (Soll)', tip: 'Tipp: In eine Klarsichthülle stecken und mit wasserfestem Stift abhaken.', foot: 'Erstellt mit Törnclip.' },
  pl: { head: 'Grafik kambuza', how: 'Zaznacz, kiedy co robisz.', perDay: 'Dziennie', each: (days: number, n: number) => `Przy ${days} dniach i ${n} osobach każdy bierze`, services: 'dyżurów', soll: 'Cel', day: 'Dzień', rest: 'Restauracja', breakfast: 'Śniadanie', cook: 'Gotowanie', wash: 'Zmywanie', short: ['Śniad.', 'Gotow.', 'Zmyw.'], letter: ['Ś', 'G', 'Z'], count: 'Liczba (cel)', tip: 'Wskazówka: włóż do koszulki i odhaczaj wodoodpornym markerem.', foot: 'Utworzono w Törnclip.' },
  en: { head: 'Galley rota', how: 'Tick when you take which duty.', perDay: 'Per day', each: (days: number, n: number) => `With ${days} days and ${n} people everyone takes`, services: 'duties', soll: 'Target', day: 'Day', rest: 'Restaurant', breakfast: 'Breakfast', cook: 'Cooking', wash: 'Washing up', short: ['Bkfst', 'Cook', 'Wash'], letter: ['B', 'C', 'W'], count: 'Count (target)', tip: 'Tip: put it in a clear sleeve and tick with a waterproof marker.', foot: 'Made with Törnclip.' },
};
const LOCALE: Record<Lang, string> = { de: 'de-DE', pl: 'pl-PL', en: 'en-GB' };

const W = 2339;
const H = 1654;
const M = 110;
const NAVY = '#0b2545';
const GOLD = '#c8962e';
const GREY = '#5b6b7b';
const LINE = '#9fb0c0';
const SOFT = '#f2f5f8';
const FONT = 'system-ui, Roboto, "Segoe UI", sans-serif';
const f = (w: number, s: number) => `${w} ${s}px ${FONT}`;

export async function makeGalley(d: GalleyData): Promise<File> {
  const t = T[d.lang];
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'top';

  // Kopf
  ctx.fillStyle = GOLD;
  ctx.font = f(700, 38);
  ctx.fillText(`⚓ ${t.head}`, M, M - 20);
  ctx.fillStyle = NAVY;
  ctx.font = f(800, 66);
  ctx.fillText(d.toernName, M, M + 30, W - 2 * M - 900);
  ctx.fillStyle = GREY;
  ctx.font = f(500, 32);
  ctx.fillText([d.yacht, t.how].filter(Boolean).join('  ·  '), M, M + 112, W - 2 * M);

  // Legende rechts oben
  // bei vielen Spalten nur Buchstaben in den Feldern
  const nCols = d.names.length + d.spare;
  const nDuties = d.breakfast ? 3 : 2;
  const compact = (W - 2 * M - 250 - 190) / nCols / nDuties < 85;
  const lab = compact ? t.letter : t.short;
  const duties = [
    ...(d.breakfast ? [[lab[0], t.breakfast, d.perDay.breakfast, t.letter[0]]] : []),
    [lab[1], t.cook, d.perDay.cook, t.letter[1]],
    [lab[2], t.wash, d.perDay.wash, t.letter[2]],
  ] as [string, string, number, string][];
  const n = d.names.length;
  const shares = duties.map(([, , k]) => fairShare(d.days * k, n));
  const total = fairShare(d.days * duties.reduce((a, [, , k]) => a + k, 0), n);
  ctx.font = f(600, 34);
  let lx = W - M;
  for (const [, word, , letter] of [...duties].reverse()) {
    const label = compact ? `${letter} = ${word}` : word;
    const w = ctx.measureText(label).width;
    lx -= w;
    ctx.fillStyle = NAVY;
    ctx.fillText(label, lx, M + 40);
    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 3;
    ctx.strokeRect(lx - 48, M + 42, 34, 34);
    lx -= 100;
  }

  // faire Verteilung als Kasten
  {
    const by = M + 160;
    const per = `${t.perDay}: ` + duties.map(([, label, k]) => `${k}× ${label}`).join(' · ');
    const each =
      `${t.each(d.days, n)}: ` + duties.map(([, label], i) => `${range(shares[i])}× ${label}`).join(', ') + ` (${range(total)} ${t.services})`;
    ctx.font = f(500, 32);
    const pw = ctx.measureText(per).width;
    ctx.font = f(800, 32);
    const ew = ctx.measureText(`→  ${each}`).width;
    const oneLine = pw + 30 + ew < W - 2 * M - 56;
    const bh = oneLine ? 76 : 96;
    ctx.fillStyle = '#fbf3e2';
    ctx.beginPath();
    ctx.roundRect(M, by, W - 2 * M, bh, 14);
    ctx.fill();
    ctx.textBaseline = 'middle';
    if (oneLine) {
      ctx.font = f(500, 32);
      ctx.fillStyle = GREY;
      ctx.fillText(per, M + 28, by + bh / 2);
      ctx.font = f(800, 32);
      ctx.fillStyle = NAVY;
      ctx.fillText(`→  ${each}`, M + 28 + pw + 30, by + bh / 2);
    } else {
      ctx.font = f(500, 28);
      ctx.fillStyle = GREY;
      ctx.fillText(per, M + 28, by + 27, W - 2 * M - 56);
      ctx.font = f(800, 30);
      ctx.fillStyle = NAVY;
      ctx.fillText(`→  ${each}`, M + 28, by + 67, W - 2 * M - 56);
    }
    ctx.textBaseline = 'top';
  }

  // Tabelle
  const top = M + 270;
  const headH = 90;
  const countH = 90;
  const bottom = H - 150;
  const rowH = (bottom - top - headH - countH) / d.days;
  const dayW = 250;
  const restW = 190;
  const cols = [...d.names, ...Array.from({ length: d.spare }, () => '')];
  const colW = (W - 2 * M - dayW - restW) / cols.length;
  const x0 = M + dayW;
  const restX = x0 + cols.length * colW;

  // Kopfzeile
  ctx.fillStyle = NAVY;
  ctx.fillRect(M, top, W - 2 * M, headH);
  ctx.fillStyle = '#fff';
  ctx.font = f(700, 34);
  ctx.textBaseline = 'middle';
  ctx.fillText(t.day, M + 24, top + headH / 2);
  ctx.textAlign = 'center';
  cols.forEach((n, i) => {
    const cx = x0 + i * colW + colW / 2;
    if (n) ctx.fillText(n, cx, top + headH / 2, colW - 20);
    else {
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - colW * 0.32, top + headH * 0.68);
      ctx.lineTo(cx + colW * 0.32, top + headH * 0.68);
      ctx.stroke();
    }
  });
  ctx.font = f(700, 28);
  ctx.fillText(t.rest, restX + restW / 2, top + headH / 2, restW - 16);
  ctx.textAlign = 'left';

  // Tage
  const loc = LOCALE[d.lang];
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d.start);
  const first = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date();
  const box = 46;
  for (let r = 0; r < d.days; r++) {
    const y = top + headH + r * rowH;
    if (r % 2 === 1) {
      ctx.fillStyle = SOFT;
      ctx.fillRect(M, y, W - 2 * M, rowH);
    }
    const date = new Date(first.getFullYear(), first.getMonth(), first.getDate() + r);
    ctx.fillStyle = NAVY;
    ctx.font = f(800, 38);
    ctx.fillText(new Intl.DateTimeFormat(loc, { weekday: 'short' }).format(date).replace('.', ''), M + 24, y + rowH / 2 - 22);
    ctx.fillStyle = GREY;
    ctx.font = f(500, 30);
    ctx.fillText(new Intl.DateTimeFormat(loc, { day: '2-digit', month: '2-digit' }).format(date), M + 24, y + rowH / 2 + 22);

    // Kästchen je Crewmitglied
    cols.forEach((_, i) => {
      const cx = x0 + i * colW;
      const n = duties.length;
      const slot = Math.min(110, (colW - 20) / n);
      const sx = cx + (colW - slot * n) / 2;
      duties.forEach(([icon], k) => {
        const bx = sx + k * slot;
        ctx.font = f(600, 24);
        ctx.fillStyle = GREY;
        ctx.textAlign = 'center';
        ctx.fillText(icon, bx + slot / 2, y + rowH / 2 - 26, slot - 4);
        ctx.textAlign = 'left';
        ctx.strokeStyle = NAVY;
        ctx.lineWidth = 3;
        ctx.strokeRect(bx + (slot - box) / 2, y + rowH / 2 + 4, box, box);
      });
    });
    // Restaurant
    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 3;
    ctx.strokeRect(restX + (restW - box) / 2, y + (rowH - box) / 2, box, box);
  }

  // Zählzeile
  const cy = top + headH + d.days * rowH;
  ctx.fillStyle = '#e6ecf2';
  ctx.fillRect(M, cy, W - 2 * M, countH);
  ctx.fillStyle = NAVY;
  ctx.font = f(700, 32);
  ctx.fillStyle = NAVY;
  ctx.fillText(`Σ ${t.count}`, M + 24, cy + countH / 2);
  cols.forEach((_, i) => {
    const cx = x0 + i * colW;
    const n = duties.length;
    const slot = Math.min(110, (colW - 20) / n);
    const sx = cx + (colW - slot * n) / 2;
    duties.forEach(([icon], k) => {
      const bx = sx + k * slot;
      ctx.font = f(600, 22);
      ctx.fillStyle = GREY;
      ctx.textAlign = 'center';
      ctx.fillText(i < d.names.length ? `${icon} ${range(shares[k])}` : icon, bx + slot / 2, cy + 26, slot - 4);
      ctx.textAlign = 'left';
      ctx.strokeStyle = GREY;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx + 18, cy + countH - 18);
      ctx.lineTo(bx + slot - 18, cy + countH - 18);
      ctx.stroke();
    });
  });

  // Gitterlinien
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 2;
  ctx.strokeRect(M, top, W - 2 * M, headH + d.days * rowH + countH);
  for (let r = 1; r <= d.days; r++) {
    const y = top + headH + r * rowH;
    ctx.beginPath();
    ctx.moveTo(M, y);
    ctx.lineTo(W - M, y);
    ctx.stroke();
  }
  for (let i = 0; i <= cols.length; i++) {
    const x = x0 + i * colW;
    ctx.lineWidth = i === 0 || i === cols.length ? 3 : 2;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, top + headH + d.days * rowH + countH);
    ctx.stroke();
  }

  // Fuß
  ctx.textBaseline = 'top';
  ctx.fillStyle = GREY;
  ctx.font = f(500, 28);
  ctx.fillText(t.tip, M, H - 110, W - 2 * M - 400);
  ctx.textAlign = 'right';
  ctx.fillText(t.foot, W - M, H - 110);
  ctx.textAlign = 'left';

  const blob = await canvasesToPdf([c], `${t.head} – ${d.toernName}`, 0.9);
  return new File([blob], `${d.fileBase}.pdf`, { type: 'application/pdf' });
}
