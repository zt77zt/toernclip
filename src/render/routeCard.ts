import { VIDEO } from '../config';
import { avgKn, formatDurationHm, type RouteData } from '../route/gpx';
import { FilmText } from '../i18n';
import { drawBoatSide, drawBoatTop, type BoatKind, type BoatView } from './boat';
import { landTiles } from '../route/land';
import type { DayInfo } from './cards';
import { drawCardBackground, routeLabel } from './cards';
import { font } from './text';
import { smooth } from './timeline';

export const ROUTE_SEC = 5.5;
/** Zeit, in der die Linie gezeichnet wird (nach kurzer Pause am Anfang). */
const DRAW_START = 0.5;
const DRAW_SEC = 3.2;

const ACCENT = '#ffb547';
const MUTED = '#a9bdd0';

interface Prepared {
  pts: { x: number; y: number }[];
  cum: number[];
  total: number;
  /** Geo -> Bild */
  project: (lon: number, lat: number) => { x: number; y: number };
  /** Bild -> Geo */
  unproject: (x: number, y: number) => { lon: number; lat: number };
}

/** Vorberechneter Kartenhintergrund je Route (Land und Wasser). */
const maps = new WeakMap<RouteData, HTMLCanvasElement>();

const cache = new WeakMap<RouteData, Prepared>();

/** Projektion in den Bildbereich: Nord oben, Abstände längentreu um die Mitte (für einen Tagestörn genau genug). */
function prepare(route: RouteData): Prepared {
  const hit = cache.get(route);
  if (hit) return hit;
  const box = { x: 110, y: 380, w: VIDEO.width - 220, h: 1020 };
  const lats = route.points.map((p) => p[1]);
  const lons = route.points.map((p) => p[0]);
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const kx = Math.cos((midLat * Math.PI) / 180);
  const xs = lons.map((l) => l * kx);
  const ys = lats;
  let minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  // Mindestausdehnung ~500 m, damit ein Ankertag nicht zum Pixelhaufen wird
  const minSpan = 0.0045;
  if (maxX - minX < minSpan) {
    const c = (minX + maxX) / 2;
    minX = c - minSpan / 2;
    maxX = c + minSpan / 2;
  }
  if (maxY - minY < minSpan) {
    const c = (minY + maxY) / 2;
    minY = c - minSpan / 2;
    maxY = c + minSpan / 2;
  }
  const s = Math.min(box.w / (maxX - minX), box.h / (maxY - minY));
  const ox = box.x + (box.w - (maxX - minX) * s) / 2;
  const oy = box.y + (box.h - (maxY - minY) * s) / 2;
  const pts = xs.map((x, i) => ({ x: ox + (x - minX) * s, y: oy + (maxY - ys[i]) * s }));
  const project = (lon: number, lat: number) => ({ x: ox + (lon * kx - minX) * s, y: oy + (maxY - lat) * s });
  const unproject = (x: number, y: number) => ({ lon: ((x - ox) / s + minX) / kx, lat: maxY - (y - oy) / s });
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const prep = { pts, cum, total: cum[cum.length - 1] || 1, project, unproject };
  cache.set(route, prep);
  return prep;
}

/** Punkt bei Anteil f der Gesamtlänge und Index des Segments. */
function pointAt(p: Prepared, f: number): { x: number; y: number; i: number } {
  const target = f * p.total;
  let lo = 0;
  let hi = p.cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (p.cum[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  const i = Math.max(1, lo);
  const segLen = p.cum[i] - p.cum[i - 1] || 1;
  const u = Math.min(1, Math.max(0, (target - p.cum[i - 1]) / segLen));
  const a = p.pts[i - 1];
  const b = p.pts[i] ?? a;
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, i };
}

function easeInOut(x: number): number {
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string): void {
  if (!text) return;
  ctx.font = font(700, 44);
  const w = ctx.measureText(text).width;
  const W = VIDEO.width;
  // Beschriftung zur Bildmitte hin, damit sie nicht aus dem Bild läuft
  let tx = x < W / 2 ? x + 34 : x - 34 - w;
  tx = Math.max(40, Math.min(W - 40 - w, tx));
  ctx.save();
  ctx.fillStyle = 'rgba(5, 18, 32, 0.6)';
  ctx.beginPath();
  ctx.roundRect(tx - 16, y - 34, w + 32, 64, 14);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, tx, y);
  ctx.restore();
}

const SEA_TOP = '#0d2a45';
const SEA_BOTTOM = '#071827';
const LAND = '#2c4a3e';
const COAST = 'rgba(220, 230, 210, 0.55)';

/**
 * Lädt die Landflächen im sichtbaren Bereich und zeichnet den Kartenhintergrund einmal vor.
 * Ohne Kartendaten (z. B. außerhalb Europas) bleibt der schlichte Hintergrund.
 */
export async function prepareRouteMap(route: RouteData): Promise<boolean> {
  if (maps.has(route)) return true;
  const W = VIDEO.width;
  const H = VIDEO.height;
  const p = prepare(route);
  const a = p.unproject(0, 0);
  const b = p.unproject(W, H);
  const tiles = await landTiles(Math.min(a.lon, b.lon), Math.min(a.lat, b.lat), Math.max(a.lon, b.lon), Math.max(a.lat, b.lat));
  if (tiles.length === 0) return false;

  const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, SEA_TOP);
  g.addColorStop(1, SEA_BOTTOM);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Land je Kachel füllen (evenodd: Seen bleiben Wasser); dünner Rand in Landfarbe gegen Haarfugen
  for (const t of tiles) {
    const path = new Path2D();
    for (const r of t.rings) {
      for (let i = 0; i < r.length; i += 2) {
        const q = p.project(r[i], r[i + 1]);
        if (i === 0) path.moveTo(q.x, q.y);
        else path.lineTo(q.x, q.y);
      }
      path.closePath();
    }
    ctx.fillStyle = LAND;
    ctx.fill(path, 'evenodd');
    ctx.strokeStyle = LAND;
    ctx.lineWidth = 1.5;
    ctx.stroke(path);
  }
  // Küstenlinie: alle Kanten außer denen auf Kachelrändern
  ctx.strokeStyle = COAST;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  const coast = new Path2D();
  for (const t of tiles) {
    const onEdge = (x: number, y: number) => x === t.lon0 || x === t.lon0 + 1 || y === t.lat0 || y === t.lat0 + 1;
    for (const r of t.rings) {
      const n = r.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const x1 = r[i * 2], y1 = r[i * 2 + 1], x2 = r[j * 2], y2 = r[j * 2 + 1];
        if ((x1 === x2 && (x1 === t.lon0 || x1 === t.lon0 + 1)) || (y1 === y2 && (y1 === t.lat0 || y1 === t.lat0 + 1))) continue;
        if (onEdge(x1, y1) && onEdge(x2, y2) && (x1 === x2 || y1 === y2)) continue;
        const q1 = p.project(x1, y1);
        const q2 = p.project(x2, y2);
        coast.moveTo(q1.x, q1.y);
        coast.lineTo(q2.x, q2.y);
      }
    }
  }
  ctx.stroke(coast);

  // oben und unten abdunkeln, damit Schrift lesbar bleibt
  const top = ctx.createLinearGradient(0, 0, 0, 340);
  top.addColorStop(0, 'rgba(6, 18, 31, 0.85)');
  top.addColorStop(1, 'rgba(6, 18, 31, 0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, W, 340);
  const bot = ctx.createLinearGradient(0, H - 520, 0, H);
  bot.addColorStop(0, 'rgba(6, 18, 31, 0)');
  bot.addColorStop(1, 'rgba(6, 18, 31, 0.9)');
  ctx.fillStyle = bot;
  ctx.fillRect(0, H - 520, W, 520);

  maps.set(route, c);
  return true;
}

/** Abweichungen für die Gesamtroute eines Törns. */
export interface RouteCardOptions {
  headline?: string;
  startLabel?: string;
  endLabel?: string;
  /** Zeile(n) unter den Seemeilen, z. B. "12 Tage auf See" (zweisprachig zwei Zeilen) */
  statsSub?: string[];
  /** Punktindizes, an denen ein Tag endet (kleine Markierungen) */
  dayEnds?: number[];
  /** Dauer der Linienanimation in Sekunden */
  drawSec?: number;
  /** Boot statt Punkt an der Spitze der Linie */
  boat?: { kind: BoatKind; view: BoatView } | null;
}

export function drawRouteCard(
  ctx: CanvasRenderingContext2D,
  route: RouteData,
  info: DayInfo,
  local: number,
  opts: RouteCardOptions = {},
  ft: FilmText = new FilmText(),
): void {
  const drawSec = opts.drawSec ?? DRAW_SEC;
  const W = VIDEO.width;
  const H = VIDEO.height;
  const map = maps.get(route);
  if (map) {
    ctx.drawImage(map, 0, 0, W, H);
  } else {
    drawCardBackground(ctx, local);
  }
  const base = ctx.globalAlpha;

  // feines Gitter wie auf einer Seekarte
  ctx.save();
  ctx.strokeStyle = 'rgba(169, 189, 208, 0.07)';
  ctx.lineWidth = 2;
  for (let x = 60; x < W; x += 120) {
    ctx.beginPath();
    ctx.moveTo(x, 300);
    ctx.lineTo(x, 1480);
    ctx.stroke();
  }
  for (let y = 300; y <= 1480; y += 120) {
    ctx.beginPath();
    ctx.moveTo(40, y);
    ctx.lineTo(W - 40, y);
    ctx.stroke();
  }
  ctx.restore();

  // Kopfzeile
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.globalAlpha = base * smooth(local / 0.5);
  ctx.font = font(600, 46);
  ctx.fillStyle = ACCENT;
  const head = opts.headline ?? (routeLabel(info) || ft.line('routeOfDay'));
  ctx.fillText(head, W / 2, 170, W - 160);
  // Nordpfeil
  ctx.translate(W - 110, 300);
  ctx.fillStyle = MUTED;
  ctx.beginPath();
  ctx.moveTo(0, -30);
  ctx.lineTo(16, 14);
  ctx.lineTo(0, 4);
  ctx.lineTo(-16, 14);
  ctx.closePath();
  ctx.fill();
  ctx.font = font(700, 30);
  ctx.fillText('N', 0, 22);
  ctx.restore();

  const p = prepare(route);
  const f = easeInOut(Math.min(1, Math.max(0, (local - DRAW_START) / drawSec)));

  // ganze Route schwach als Vorahnung
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.globalAlpha = base * 0.18;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.beginPath();
  p.pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
  ctx.stroke();
  ctx.restore();

  // gesegelter Teil
  const head2 = pointAt(p, f);
  if (f > 0) {
    ctx.save();
    ctx.globalAlpha = base;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 11;
    ctx.shadowColor = 'rgba(255, 181, 71, 0.55)';
    ctx.shadowBlur = 24;
    ctx.beginPath();
    ctx.moveTo(p.pts[0].x, p.pts[0].y);
    for (let i = 1; i < head2.i; i++) ctx.lineTo(p.pts[i].x, p.pts[i].y);
    ctx.lineTo(head2.x, head2.y);
    ctx.stroke();
    ctx.restore();
  }

  // Start
  const s0 = p.pts[0];
  ctx.save();
  ctx.globalAlpha = base * smooth((local - 0.2) / 0.4);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(s0.x, s0.y, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0b1f33';
  ctx.lineWidth = 6;
  ctx.stroke();
  label(ctx, opts.startLabel ?? info.start.trim(), s0.x, s0.y, '#ffffff');
  ctx.restore();

  // Tagesetappen: kleine Punkte, sobald die Linie sie erreicht
  if (opts.dayEnds?.length) {
    ctx.save();
    for (const idx of opts.dayEnds.slice(0, -1)) {
      const q = p.pts[idx];
      if (!q || p.cum[idx] > f * p.total) continue;
      ctx.globalAlpha = base;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(q.x, q.y, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Boot an der Spitze
  if (f > 0 && f < 1 && !opts.boat) {
    ctx.save();
    ctx.globalAlpha = base;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(head2.x, head2.y, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const boat = opts.boat;
  const boatDraw = boat && f > 0 ? () => {
    // Kurs aus einem Stück Linie vor und hinter dem Boot (glättet Zickzack)
    // am Ziel längeres Stück nehmen, damit Hafenmanöver das Boot nicht verdrehen
    const back = pointAt(p, Math.max(0, f - (f >= 1 ? 0.08 : 0.035)));
    const fwd = pointAt(p, Math.min(1, f + 0.01));
    const ang = Math.atan2(fwd.y - back.y, fwd.x - back.x);
    ctx.save();
    ctx.globalAlpha = base;
    if (boat.view === 'top') drawBoatTop(ctx, head2.x, head2.y, ang, boat.kind);
    else drawBoatSide(ctx, head2.x, head2.y + 10, Math.cos(ang) >= 0 ? 1 : -1, boat.kind);
    ctx.restore();
  } : null;

  boatDraw?.();

  // Ziel erscheint, wenn die Linie ankommt (über dem Boot, damit der Name lesbar bleibt)
  const end = p.pts[p.pts.length - 1];
  const arrive = smooth((local - DRAW_START - drawSec) / 0.4);
  if (arrive > 0) {
    ctx.save();
    ctx.globalAlpha = base * arrive;
    ctx.fillStyle = ACCENT;
    ctx.beginPath();
    ctx.arc(end.x, end.y, 14 + 8 * arrive, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.stroke();
    label(ctx, opts.endLabel ?? info.dest.trim(), end.x, end.y, ACCENT);
    ctx.restore();
  }

  // Zahlen unten
  const stats = smooth((local - DRAW_START - drawSec * 0.6) / 0.6);
  if (stats > 0) {
    ctx.save();
    ctx.globalAlpha = base * stats;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = font(800, 96);
    ctx.fillStyle = '#ffffff';
    const y = 1540 + (1 - stats) * 20;
    ctx.fillText(ft.nm(route.distanceNm), W / 2, y);
    const sub = opts.statsSub ?? (route.durationSec ? ft.t('underway', formatDurationHm(route.durationSec)) : []);
    sub.forEach((line, i) => {
      ctx.font = i ? 'italic ' + font(400, 38) : font(500, 44);
      ctx.fillStyle = MUTED;
      ctx.fillText(line, W / 2, y + 116 + i * 56);
    });
    const speeds = ft.speeds(avgKn(route), route.maxKn ?? null);
    if (speeds) {
      ctx.font = font(600, 44);
      ctx.fillStyle = ACCENT;
      ctx.fillText(speeds, W / 2, y + 116 + sub.length * 56 + 12);
    }
    ctx.restore();
  }

  if (map) {
    ctx.save();
    ctx.globalAlpha = base * 0.7;
    ctx.font = font(500, 24);
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(ft.t('map')[0], W - 30, H - 24);
    ctx.restore();
  }
}
