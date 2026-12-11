import { VIDEO } from '../config';
import { formatDurationHm, formatNm, type RouteData } from '../route/gpx';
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
}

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
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const prep = { pts, cum, total: cum[cum.length - 1] || 1 };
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

export function drawRouteCard(ctx: CanvasRenderingContext2D, route: RouteData, info: DayInfo, local: number): void {
  const W = VIDEO.width;
  drawCardBackground(ctx, local);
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
  const head = routeLabel(info) || 'Route des Tages';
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
  const f = easeInOut(Math.min(1, Math.max(0, (local - DRAW_START) / DRAW_SEC)));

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
  label(ctx, info.start.trim(), s0.x, s0.y, '#ffffff');
  ctx.restore();

  // Boot an der Spitze
  if (f > 0 && f < 1) {
    ctx.save();
    ctx.globalAlpha = base;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(head2.x, head2.y, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Ziel erscheint, wenn die Linie ankommt
  const end = p.pts[p.pts.length - 1];
  const arrive = smooth((local - DRAW_START - DRAW_SEC) / 0.4);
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
    label(ctx, info.dest.trim(), end.x, end.y, ACCENT);
    ctx.restore();
  }

  // Zahlen unten
  const stats = smooth((local - DRAW_START - DRAW_SEC * 0.6) / 0.6);
  if (stats > 0) {
    ctx.save();
    ctx.globalAlpha = base * stats;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = font(800, 96);
    ctx.fillStyle = '#ffffff';
    const y = 1540 + (1 - stats) * 20;
    ctx.fillText(formatNm(route.distanceNm), W / 2, y);
    if (route.durationSec) {
      ctx.font = font(500, 44);
      ctx.fillStyle = MUTED;
      ctx.fillText(`${formatDurationHm(route.durationSec)} unterwegs`, W / 2, y + 116);
    }
    ctx.restore();
  }
}
