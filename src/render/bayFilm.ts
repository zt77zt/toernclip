/**
 * Buchtenfilm: kurzer Infofilm über einen Ankerplatz (Instagram, YouTube Shorts).
 * Ablauf: Titel über dem ersten Bild → Lage auf der Seekarte mit der Anfahrt → die freigegebenen
 * Aufnahmen mit Info-Einblendungen aus dem Steckbrief → Schlussbild „Besucht am …“.
 * Alles offline; Texte in der Filmsprache des Törns.
 */
import { VIDEO } from '../config';
import { FilmText, type Bi, type Lang } from '../i18n';
import type { ClipTrim } from '../media/clip';
import type { RouteData } from '../route/gpx';
import { windText, type Weather } from '../weather';
import { DIRS, distM, posText, type Anchorage, type BerthKind, type Dir } from '../anchor/anchorage';
import { drawPlacesMap } from '../anchor/anchorDraw';
import { drawCardBackground } from './cards';
import { prepareRouteMap, routeMapCanvas, routeProjector } from './routeCard';
import { fitText, font, roundRect } from './text';
import { smooth } from './timeline';

export const BAY_MAP_SEC = 4.5;
export const BAY_END_SEC = 5;
/** Clips laufen im Buchtenfilm höchstens so lange (der Tagesfilm zeigt sie voll). */
export const BAY_CLIP_MAX = 8;
/** Zielgröße: unter einer Minute */
export const BAY_MAX_SEC = 60;

const GOLD = '#ffcf7a';
const MUTED = '#c9d7e4';

// ---------- Texte in drei Sprachen ----------

type Dict = Record<string, string>;
const T: Record<Lang, Dict> = {
  de: {
    anchor: 'Ankerplatz', buoy: 'Bojenfeld', marina: 'Marina', place: 'Liegeplatz',
    ground: 'Grund', depth: 'Tiefe', hold: 'Halt', swell: 'Schwell', shelter: 'Geschützt bei Wind aus',
    wind: 'Wind bei unserem Besuch', note: 'Gut zu wissen', resto: 'Restaurant', location: 'Lage',
    visited: 'Besucht', noNav: 'Keine Navigationsgrundlage', round: 'Unsere Buchten', fact: 'Wusstest du?',
    Sand: 'Sand', Seegras: 'Seegras', Schlamm: 'Schlamm', Kies: 'Kies', Fels: 'Fels',
    good: 'gut', medium: 'mittel', poor: 'schlecht', calm: 'ruhig', some: 'etwas Schwell', rolly: 'unruhig',
  },
  pl: {
    anchor: 'Kotwicowisko', buoy: 'Pole boi', marina: 'Marina', place: 'Postój',
    ground: 'Dno', depth: 'Głębokość', hold: 'Trzymanie', swell: 'Fala', shelter: 'Osłona przy wietrze z',
    wind: 'Wiatr podczas naszego postoju', note: 'Warto wiedzieć', resto: 'Restauracja', location: 'Położenie',
    visited: 'Odwiedzone', noNav: 'Nie do celów nawigacyjnych', round: 'Nasze zatoki', fact: 'Czy wiesz, że…',
    Sand: 'piasek', Seegras: 'trawa morska', Schlamm: 'muł', Kies: 'żwir', Fels: 'skała',
    good: 'dobre', medium: 'średnie', poor: 'słabe', calm: 'spokojnie', some: 'lekka fala', rolly: 'rozkołys',
  },
  en: {
    anchor: 'Anchorage', buoy: 'Mooring field', marina: 'Marina', place: 'Berth',
    ground: 'Seabed', depth: 'Depth', hold: 'Holding', swell: 'Swell', shelter: 'Sheltered from',
    wind: 'Wind during our stay', note: 'Good to know', resto: 'Restaurant', location: 'Location',
    visited: 'Visited', noNav: 'Not for navigation', round: 'Our anchorages', fact: 'Did you know?',
    Sand: 'sand', Seegras: 'seagrass', Schlamm: 'mud', Kies: 'gravel', Fels: 'rock',
    good: 'good', medium: 'fair', poor: 'poor', calm: 'calm', some: 'some swell', rolly: 'rolly',
  },
};
const LOCALE: Record<Lang, string> = { de: 'de-DE', pl: 'pl-PL', en: 'en-GB' };

function langs(ft: FilmText): Lang[] {
  return ft.langs.second ? [ft.langs.primary, ft.langs.second] : [ft.langs.primary];
}

/** Text je Sprache; gleiche Fassungen nur einmal */
function bi(ft: FilmText, f: (d: Dict, l: Lang) => string): Bi {
  const [a, b] = langs(ft).map((l) => f(T[l], l));
  return b && b !== a ? [a, b] : [a];
}

function dirName(d: Dir, l: Lang): string {
  return l === 'de' ? d.replace(/E/g, 'O') : d;
}

export function kindText(k: BerthKind, ft: FilmText): Bi {
  return bi(ft, (d) => d[k || 'place']);
}

/** „12. Juni 2026“ */
export function visitDates(dates: string[], ft: FilmText): Bi {
  const ds = [...new Set(dates)].sort();
  return bi(ft, (_d, l) =>
    ds
      .map((iso) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
        return m ? new Intl.DateTimeFormat(LOCALE[l], { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(+m[1], +m[2] - 1, +m[3])) : iso;
      })
      .join(' · '),
  );
}

// ---------- Info-Einblendungen ----------

export interface BayCard {
  label: Bi;
  value: Bi;
  /** kleine Windrose: grün = geschützt */
  rose?: Dir[];
}

/** Hinweise aus den Notizen: je Satz oder Zeile eine Einblendung (höchstens drei) */
function noteParts(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2)
    .slice(0, 3);
}

/**
 * Alle Einblendungen aus dem Steckbrief, in Film-Reihenfolge. Fehlende Angaben fallen weg.
 * ai: kurze Einblendungen des KI-Helfers statt der eigenen Notizen und des Restaurants.
 */
export function bayCards(a: Anchorage, wind: Weather | null, ft: FilmText, ai?: { notes: string[]; resto: string } | null, fact = ''): BayCard[] {
  const out: BayCard[] = [];
  const f = (n: number, l: Lang) => n.toLocaleString(LOCALE[l], { maximumFractionDigits: 1 });
  if (a.ground.length) out.push({ label: bi(ft, (d) => d.ground), value: bi(ft, (d) => a.ground.map((g) => d[g] ?? g).join(', ')) });
  if (a.depthMin != null || a.depthMax != null) {
    out.push({
      label: bi(ft, (d) => d.depth),
      value: bi(ft, (_d, l) =>
        a.depthMin != null && a.depthMax != null && a.depthMax !== a.depthMin ? `${f(a.depthMin, l)}–${f(a.depthMax, l)} m` : `${f((a.depthMin ?? a.depthMax)!, l)} m`,
      ),
    });
  }
  if (a.hold) out.push({ label: bi(ft, (d) => d.hold), value: bi(ft, (d) => d[a.hold] ?? a.hold) });
  if (a.shield.length) {
    out.push({ label: bi(ft, (d) => d.shelter), value: bi(ft, (_d, l) => DIRS.filter((x) => a.shield.includes(x)).map((x) => dirName(x, l)).join(', ')), rose: a.shield });
  }
  if (a.swell) out.push({ label: bi(ft, (d) => d.swell), value: bi(ft, (d) => d[a.swell] ?? a.swell) });
  if (wind && (wind.bft != null || wind.dir)) {
    const w = bi(ft, (_d, l) => windText(wind, l));
    if (w[0]) out.push({ label: bi(ft, (d) => d.wind), value: w });
  }
  if (fact) {
    const own = ft.own(fact);
    if (own.length) out.push({ label: bi(ft, (d) => d.fact), value: own as Bi });
  }
  for (const n of ai ? ai.notes : noteParts(a.notes)) {
    const own = ft.own(n);
    if (own.length) out.push({ label: bi(ft, (d) => d.note), value: own as Bi });
  }
  const resto = ai?.resto || a.resto;
  if (resto.trim()) {
    const own = ft.own(resto);
    if (own.length) out.push({ label: bi(ft, (d) => d.resto), value: own as Bi });
  }
  return out;
}

/**
 * Verteilt die Einblendungen auf die Aufnahmen. Jede Aufnahme hat Plätze (Foto 1, langer Clip 2),
 * die nacheinander gezeigt werden; je Platz eine oder zwei Einblendungen, damit alle Angaben vorkommen.
 */
export function spreadCards(cards: BayCard[], slotsPerShot: number[]): BayCard[][][] {
  const total = slotsPerShot.reduce((s, n) => s + n, 0);
  const out: BayCard[][][] = slotsPerShot.map((n) => Array.from({ length: n }, () => []));
  if (!total) return out;
  // meist eine oder zwei je Platz; bei wenigen Aufnahmen höchstens drei, damit nichts wegfällt
  const per = Math.min(3, Math.ceil(cards.length / total));
  const flat = out.flat();
  cards.slice(0, per * total).forEach((c, i) => flat[Math.floor(i / per)].push(c));
  return out.map((slots) => slots.filter((x) => x.length));
}

/** Plätze für Einblendungen: Clips ab 6 s zeigen zwei nacheinander */
export function slotsFor(kind: 'photo' | 'clip', seconds: number): number {
  return kind === 'clip' && seconds >= 6 ? 2 : 1;
}

/** Welche Einblendung gerade läuft und wie sichtbar sie ist */
export function activeSlot(n: number, local: number, from: number, to: number): { k: number; alpha: number } {
  const len = (to - from) / n;
  const k = Math.min(n - 1, Math.max(0, Math.floor((local - from) / len)));
  const t0 = from + k * len;
  const inA = (local - t0 - 0.35) / 0.4;
  const outA = (t0 + len - (k < n - 1 ? 0.25 : 0) - local) / 0.4;
  return { k, alpha: smooth(Math.min(inA, outA, 1)) };
}

function miniRose(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, shield: Dir[]): void {
  const ri = r * 0.34;
  ctx.save();
  DIRS.forEach((d, i) => {
    const a0 = ((i * 45 - 22.5 - 90) * Math.PI) / 180;
    const a1 = ((i * 45 + 22.5 - 90) * Math.PI) / 180;
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1);
    ctx.arc(cx, cy, ri, a1, a0, true);
    ctx.closePath();
    ctx.fillStyle = shield.includes(d) ? '#3ecf8e' : 'rgba(255,255,255,0.18)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(5,18,32,0.8)';
    ctx.stroke();
  });
  ctx.fillStyle = '#fff';
  ctx.font = font(800, Math.round(r * 0.42));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', cx, cy - r - r * 0.32);
  ctx.restore();
}

/** Info-Tafel im unteren Drittel (bis zu zwei Einblendungen übereinander) */
export function drawBayInfo(ctx: CanvasRenderingContext2D, cards: BayCard[], alpha: number): void {
  if (!cards.length || alpha <= 0) return;
  const W = VIDEO.width;
  const padX = 40;
  const padY = 30;
  const boxW = W - 2 * 80;
  const roseW = 150;
  type Row = { c: BayCard; label: string; main: { lines: string[]; size: number }; sub: { lines: string[]; size: number }; h: number };
  const rows: Row[] = cards.map((c) => {
    const tw = boxW - 2 * padX - (c.rose ? roseW + 20 : 0);
    const two = cards.length > 1;
    const main = fitText(ctx, c.value[0], 700, tw, two ? 2 : 3, 60, 40);
    const sub = c.value[1] ? fitText(ctx, c.value[1], 400, tw, 2, 40, 32) : { lines: [], size: 0 };
    const h = 44 + main.lines.length * main.size * 1.18 + (sub.lines.length ? 6 + sub.lines.length * sub.size * 1.25 : 0);
    return { c, label: c.label.join(' · '), main, sub, h: Math.max(h, c.rose ? roseW + 10 : 0) };
  });
  const gap = 26;
  const boxH = rows.reduce((s, r) => s + r.h, 0) + gap * (rows.length - 1) + 2 * padY;
  const x = 80;
  const y = VIDEO.height - 320 - boxH + (1 - alpha) * 18;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = 'rgba(5, 18, 32, 0.62)';
  roundRect(ctx, x, y, boxW, boxH, 26);
  ctx.fill();
  // goldene Kante links
  ctx.fillStyle = GOLD;
  roundRect(ctx, x, y + 22, 8, boxH - 44, 4);
  ctx.fill();
  let yy = y + padY;
  rows.forEach((r, k) => {
    if (k) {
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(x + padX, yy - gap / 2 - 1, boxW - 2 * padX, 2);
    }
    let tx = x + padX;
    if (r.c.rose) {
      miniRose(ctx, tx + roseW / 2, yy + r.h / 2 + 12, roseW / 2 - 14, r.c.rose);
      tx += roseW + 20;
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 6;
    ctx.fillStyle = GOLD;
    ctx.font = font(700, 32);
    ctx.fillText(r.label.toLocaleUpperCase(), tx, yy, boxW - (tx - x) - padX);
    let ly = yy + 44;
    ctx.fillStyle = '#ffffff';
    ctx.font = font(700, r.main.size);
    r.main.lines.forEach((l, i) => ctx.fillText(l, tx, ly + i * r.main.size * 1.18));
    ly += r.main.lines.length * r.main.size * 1.18 + 6;
    if (r.sub.lines.length) {
      ctx.fillStyle = MUTED;
      ctx.font = 'italic ' + font(400, r.sub.size);
      r.sub.lines.forEach((l, i) => ctx.fillText(l, tx, ly + i * r.sub.size * 1.25));
    }
    yy += r.h + gap;
  });
  ctx.restore();
}

/** Bildunterschrift oben im Bild (Buchtenfilm), unten stehen die Info-Tafeln */
export function drawBayHead(ctx: CanvasRenderingContext2D, text: Bi, alpha: number): void {
  if (alpha <= 0 || !text[0]) return;
  const W = VIDEO.width;
  const maxW = W - 160;
  ctx.save();
  ctx.globalAlpha *= alpha;
  const g = ctx.createLinearGradient(0, 0, 0, 520);
  g.addColorStop(0, 'rgba(0,0,0,0.5)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, 520);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 3;
  const main = fitText(ctx, text[0], 800, maxW, 2, 66, 46);
  let y = 190 + (1 - alpha) * -16;
  ctx.fillStyle = '#ffffff';
  ctx.font = font(800, main.size);
  main.lines.forEach((l, i) => ctx.fillText(l, W / 2, y + i * main.size * 1.15, maxW + 40));
  y += main.lines.length * main.size * 1.15 + 10;
  if (text[1]) {
    const sub = fitText(ctx, text[1], 400, maxW, 2, 42, 32);
    ctx.fillStyle = MUTED;
    ctx.font = 'italic ' + font(400, sub.size);
    sub.lines.forEach((l, i) => ctx.fillText(l, W / 2, y + i * sub.size * 1.2, maxW + 40));
  }
  ctx.restore();
}

// ---------- Lage auf der Seekarte ----------

/** Die letzten Kilometer der Anfahrt (Ende der GPX-Route des Tages) */
export function approachTail(route: RouteData | null | undefined, a: Anchorage, maxM = 9000): [number, number][] | null {
  const p = route?.points;
  if (!p || p.length < 2) return null;
  const [lon, lat] = p[p.length - 1];
  if (distM(lat, lon, a.lat, a.lon) > 1500) return null;
  const out: [number, number][] = [[lon, lat]];
  let sum = 0;
  for (let i = p.length - 2; i >= 0 && sum < maxM; i--) {
    sum += distM(p[i][1], p[i][0], p[i + 1][1], p[i + 1][0]);
    out.push([p[i][0], p[i][1]]);
  }
  return out.reverse();
}

export class BayMap {
  private constructor(
    private readonly bg: HTMLCanvasElement | null,
    private readonly track: { x: number; y: number }[],
    private readonly at: { x: number; y: number },
    private readonly name: string,
    private readonly label: string,
    private readonly kind: BerthKind,
  ) {}

  /** Kartenausschnitt um den Platz (mind. ca. 5 km), Landflächen offline aus den Kartendaten */
  static async create(a: Anchorage, tail: [number, number][] | null, name: string, label: string): Promise<BayMap> {
    const pad = 0.025;
    const lons = [a.lon, ...(tail ?? []).map((p) => p[0])];
    const lats = [a.lat, ...(tail ?? []).map((p) => p[1])];
    const box = {
      date: '',
      points: [
        [Math.min(...lons) - pad, Math.min(...lats) - pad],
        [Math.max(...lons) + pad, Math.max(...lats) + pad],
      ],
      distanceNm: 0,
      durationSec: null,
    } as unknown as RouteData;
    await prepareRouteMap(box, 'seekarte').catch(() => false);
    const proj = routeProjector(box);
    return new BayMap(routeMapCanvas(box, 'seekarte'), (tail ?? []).map(([lo, la]) => proj(lo, la)), proj(a.lon, a.lat), name, label, a.kind);
  }

  draw(ctx: CanvasRenderingContext2D, local: number): void {
    const W = VIDEO.width;
    const H = VIDEO.height;
    // langsam auf den Platz zu zoomen
    const z = 1 + 0.14 * smooth(local / BAY_MAP_SEC);
    ctx.save();
    ctx.translate(this.at.x, this.at.y);
    ctx.scale(z, z);
    ctx.translate(-this.at.x, -this.at.y);
    if (this.bg) ctx.drawImage(this.bg, 0, 0, W, H);
    else {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#bcdcee');
      g.addColorStop(1, '#a6cde4');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    // Anfahrt zeichnet sich
    const f = smooth((local - 0.3) / 2.2);
    if (this.track.length > 1 && f > 0) {
      const n = Math.max(2, Math.round(this.track.length * f));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const [w, c] of [[16, 'rgba(217, 72, 15, 0.25)'], [7, '#d9480f']] as const) {
        ctx.lineWidth = w / z;
        ctx.strokeStyle = c;
        ctx.setLineDash(w === 7 ? [] : []);
        ctx.beginPath();
        this.track.slice(0, n).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.stroke();
      }
    }
    ctx.restore();
    // Marker (ohne Zoom, damit er scharf und gleich groß bleibt)
    const m = smooth((local - (this.track.length > 1 ? 2.3 : 0.5)) / 0.5);
    const x = this.at.x;
    const y = this.at.y;
    if (m > 0) {
      const ripple = (local * 0.9) % 1;
      ctx.save();
      ctx.globalAlpha = m * (1 - ripple) * 0.7;
      ctx.strokeStyle = '#0b2545';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(x, y, 34 + ripple * 70, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = m;
      ctx.shadowColor = 'rgba(0,0,0,0.4)';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#0b2545';
      ctx.beginPath();
      ctx.arc(x, y, 34 * (0.6 + 0.4 * m), 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = font(800, 34);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.kind === 'marina' ? 'M' : this.kind === 'buoy' ? '●' : '⚓', x, y + 2);
      // Name neben dem Marker
      ctx.font = font(800, 50);
      const tw = ctx.measureText(this.name).width;
      let tx = x < W / 2 ? x + 60 : x - 60 - tw;
      tx = Math.max(40, Math.min(W - 40 - tw, tx));
      ctx.fillStyle = 'rgba(11, 37, 69, 0.85)';
      roundRect(ctx, tx - 20, y - 40, tw + 40, 80, 16);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'left';
      ctx.fillText(this.name, tx, y + 2);
      ctx.restore();
    }
    // Überschrift oben
    const h = smooth((local - 0.2) / 0.6);
    ctx.save();
    ctx.globalAlpha = h;
    const grad = ctx.createLinearGradient(0, 0, 0, 360);
    grad.addColorStop(0, 'rgba(11, 37, 69, 0.75)');
    grad.addColorStop(1, 'rgba(11, 37, 69, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, 360);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = font(600, 40);
    ctx.fillText(this.label, W / 2, 150, W - 120);
    ctx.restore();
  }
}

// ---------- Schlussbild ----------

export interface BayEndInfo {
  name: string;
  stars: number;
  visited: Bi;
  website: string;
}

export function drawBayEnd(ctx: CanvasRenderingContext2D, e: BayEndInfo, local: number, ft: FilmText): void {
  const W = VIDEO.width;
  const H = VIDEO.height;
  drawCardBackground(ctx, local);
  const enter = (delay: number) => {
    const a = smooth((local - delay) / 0.6);
    return { a, dy: (1 - a) * 30 };
  };
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const maxW = W - 200;
  const name = fitText(ctx, e.name, 800, maxW, 3, 104, 64);
  const visited = bi(ft, (d) => d.visited).join(' · ');
  const dates = e.visited.map((s) => fitText(ctx, s, 600, maxW, 3, 50, 36));
  const starH = e.stars ? 90 : 0;
  const total = name.lines.length * name.size * 1.12 + starH + 80 + 50 + dates.reduce((s, d) => s + d.lines.length * d.size * 1.25 + 10, 0);
  let y = H * 0.42 - total / 2;
  let en = enter(0.2);
  ctx.globalAlpha = en.a;
  ctx.fillStyle = '#ffffff';
  ctx.font = font(800, name.size);
  name.lines.forEach((l, i) => ctx.fillText(l, W / 2, y + en.dy + i * name.size * 1.12));
  y += name.lines.length * name.size * 1.12;
  if (e.stars) {
    en = enter(0.5);
    ctx.globalAlpha = en.a;
    ctx.font = font(400, 64);
    ctx.fillStyle = '#ffb547';
    ctx.fillText('★'.repeat(e.stars) + '☆'.repeat(5 - e.stars), W / 2, y + 24 + en.dy);
    y += starH;
  }
  y += 80;
  en = enter(0.8);
  ctx.globalAlpha = en.a;
  ctx.fillStyle = GOLD;
  ctx.font = font(700, 40);
  ctx.fillText(visited.toLocaleUpperCase(), W / 2, y + en.dy, maxW);
  y += 60;
  dates.forEach((d, k) => {
    ctx.fillStyle = k ? MUTED : '#ffffff';
    ctx.font = (k ? 'italic ' : '') + font(k ? 400 : 600, d.size);
    d.lines.forEach((l, i) => ctx.fillText(l, W / 2, y + en.dy + i * d.size * 1.25));
    y += d.lines.length * d.size * 1.25 + 10;
  });
  // klein unten: Hinweis und optional Website
  en = enter(1.3);
  ctx.globalAlpha = en.a * 0.85;
  ctx.fillStyle = MUTED;
  if (e.website) {
    ctx.font = font(600, 40);
    ctx.fillText(e.website, W / 2, H - 330, W - 120);
  }
  ctx.font = font(400, 30);
  ctx.fillText(bi(ft, (d) => d.noNav).join(' · '), W / 2, H - 250, W - 120);
  ctx.restore();
}

// ---------- Teilen-Text ----------

const TAGS: Record<Lang, string> = { de: '#segeln #ankerplatz #segeltörn', pl: '#żeglarstwo #kotwicowisko #rejs', en: '#sailing #anchorage #sailinglife' };

/** Text zum Einfügen bei Instagram/YouTube, in der Hauptsprache */
export function bayShareText(a: Anchorage, cards: BayCard[], visited: Bi, pos: string, ft: FilmText): string {
  const l = ft.langs.primary;
  const d = T[l];
  const tag = '#' + a.name.replace(/[^\p{L}\p{N}]+/gu, '');
  return [
    `⚓ ${a.name} – ${d[a.kind || 'place']}${a.stars ? ` ${'★'.repeat(a.stars)}` : ''}`,
    `📍 ${pos}`,
    '',
    ...cards.map((c) => `${c.label[0]}${/[?…]$/.test(c.label[0]) ? ' ' : ': '}${c.value[0]}`),
    '',
    ...(visited[0] ? [`${d.visited}: ${visited[0]}`] : []),
    `(${d.noNav})`,
    '',
    `${TAGS[l]}${tag.length > 1 ? ` ${tag}` : ''}`,
  ].join('\n');
}

/** Schluss des Teilen-Texts: Position und Hinweis, in der Hauptsprache */
export function shareFooter(pos: string, ft: FilmText): string {
  return `📍 ${pos}\n(${T[ft.langs.primary].noNav})`;
}

/** Hinweis „Keine Navigationsgrundlage“ in der Hauptsprache */
export function noNavText(ft: FilmText): string {
  return T[ft.langs.primary].noNav;
}

/** Einblendung mit einer eigenen Zeile zur Bucht (z. B. vom KI-Helfer) */
export function lineCard(text: string, ft: FilmText): BayCard | null {
  const own = ft.own(text);
  return own.length ? { label: bi(ft, (d) => d.note), value: own as Bi } : null;
}

/** Angaben zum Platz als deutsche Zeilen für den KI-Helfer (ohne Notizen und Restaurant) */
export function bayFactLines(a: Anchorage, wind: Weather | null, dates: string[]): string[] {
  const de = new FilmText({ primary: 'de', second: null });
  const facts = [`Art: ${T.de[a.kind || 'place']}`, `Position: ${posText(a.lat, a.lon)}`];
  if (a.stars) facts.push(`Bewertung des Skippers: ${a.stars} von 5 Sternen`);
  for (const c of bayCards({ ...a, notes: '', resto: '' }, wind, de)) facts.push(`${c.label[0]}: ${c.value[0]}`);
  if (dates.length) facts.push(`Besucht: ${visitDates(dates, de)[0]}`);
  return facts;
}

// ---------- Buchten-Runde eines Törns ----------

export const ROUND_MAP_SEC = 5.5;

export function roundTitle(ft: FilmText): Bi {
  return bi(ft, (d) => d.round);
}

/** „5 Buchten“, „5 zatok“, „5 anchorages“ */
export function stopsText(n: number, ft: FilmText): Bi {
  return bi(ft, (_d, l) => {
    if (l === 'de') return `${n} ${n === 1 ? 'Bucht' : 'Buchten'}`;
    if (l === 'en') return `${n} ${n === 1 ? 'anchorage' : 'anchorages'}`;
    const m10 = n % 10, m100 = n % 100;
    return `${n} ${n === 1 ? 'zatoka' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'zatoki' : 'zatok'}`;
  });
}

/** Einblendung „2 · Ankerplatz ★★★★ / Baia di Trentova“ */
export function stopCard(no: number, a: Anchorage, ft: FilmText): BayCard {
  const k = kindText(a.kind, ft);
  return { label: [`${no} · ${k[0]}${a.stars ? ` ${'★'.repeat(a.stars)}` : ''}`], value: [a.name] };
}

/** wichtigste Angabe einer Bucht: Windschutz, sonst die erste vorhandene */
export function keyCard(a: Anchorage, ft: FilmText): BayCard | null {
  const cards = bayCards(a, null, ft);
  return cards.find((c) => c.rose) ?? cards[0] ?? null;
}

/** Übersichtskarte: nummerierte Plätze, Verbindungslinie zeichnet sich in Besuchsreihenfolge */
export class RoundMap {
  private constructor(
    private readonly bg: HTMLCanvasElement,
    private readonly pts: { x: number; y: number }[],
    private readonly head: string,
  ) {}

  static async create(places: Anchorage[], head: string): Promise<RoundMap> {
    const res = await drawPlacesMap(places, VIDEO.width, VIDEO.height, { color: () => '#0b2545', label: (a) => a.name, num: true, scale: 2.3 });
    return new RoundMap(res.canvas, res.markers.map((m) => ({ x: m.x, y: m.y })), head);
  }

  draw(ctx: CanvasRenderingContext2D, local: number): void {
    const W = VIDEO.width;
    const H = VIDEO.height;
    const z = 1.06 - 0.06 * smooth(local / ROUND_MAP_SEC);
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(z, z);
    ctx.translate(-W / 2, -H / 2);
    ctx.drawImage(this.bg, 0, 0);
    // Linie von Platz zu Platz (unter den Markern wäre schöner, darüber ist sie aber gut lesbar)
    const f = smooth((local - 0.5) / 3) * (this.pts.length - 1);
    if (f > 0) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash([22, 16]);
      ctx.lineWidth = 7;
      ctx.strokeStyle = 'rgba(217, 72, 15, 0.9)';
      ctx.beginPath();
      ctx.moveTo(this.pts[0].x, this.pts[0].y);
      const full = Math.floor(f);
      for (let i = 1; i <= full; i++) ctx.lineTo(this.pts[i].x, this.pts[i].y);
      if (full < this.pts.length - 1) {
        const a = this.pts[full];
        const b = this.pts[full + 1];
        const u = f - full;
        ctx.lineTo(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
    const h = smooth((local - 0.2) / 0.6);
    ctx.save();
    ctx.globalAlpha = h;
    const grad = ctx.createLinearGradient(0, 0, 0, 380);
    grad.addColorStop(0, 'rgba(11, 37, 69, 0.8)');
    grad.addColorStop(1, 'rgba(11, 37, 69, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, 380);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = font(700, 48);
    ctx.fillText(this.head, W / 2, 150, W - 120);
    ctx.restore();
  }
}

export function roundShareText(toernName: string, stops: { a: Anchorage; key: BayCard | null }[], dates: Bi, ft: FilmText): string {
  const l = ft.langs.primary;
  const d = T[l];
  return [
    `⛵ ${toernName} – ${d.round}`,
    dates[0] ?? '',
    '',
    ...stops.map(({ a, key }, i) => `${i + 1}. ${a.name} – ${d[a.kind || 'place']}${a.stars ? ` ${'★'.repeat(a.stars)}` : ''}${key ? ` (${key.label[0]}: ${key.value[0]})` : ''}`),
    '',
    `(${d.noNav})`,
    '',
    TAGS[l],
  ].join('\n');
}

// ---------- Hilfen ----------

/** Höchstens 8 s aus der Mitte eines Clips (bzw. des von Hand gekürzten Teils) */
export function clipWindow(duration: number, trim?: ClipTrim, max = BAY_CLIP_MAX): ClipTrim | undefined {
  const s = trim?.start ?? 0;
  const e = trim ? Math.min(trim.end, s + duration) : duration;
  const len = e - s;
  if (len <= max + 0.05) return trim;
  const start = s + (len - max) / 2;
  return { start, end: start + max };
}

export function locationLabel(ft: FilmText, pos: string): string {
  return `${bi(ft, (d) => d.location).join(' · ')}  ·  ${pos}`;
}
