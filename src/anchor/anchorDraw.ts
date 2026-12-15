/** Zeichnen für „Meine Ankerplätze“: Windrose (SVG und Canvas) und Übersichtskarte mit Markern. */
import { prepareRouteMap, routeMapCanvas, routeProjector } from '../render/routeCard';
import type { RouteData } from '../route/gpx';
import { DIRS, DIR_DE, type Anchorage, type Dir } from './anchorage';

export const GREEN = '#3ecf8e';
export const GREEN_DARK = '#159a63';
export const GREY_PIN = '#6c7f93';
export const NAVY_PIN = '#0b2545';

function sector(i: number, c: number, r: number, ri: number): string {
  const a0 = ((i * 45 - 22.5 - 90) * Math.PI) / 180;
  const a1 = ((i * 45 + 22.5 - 90) * Math.PI) / 180;
  const p = (a: number, rr: number) => `${(c + rr * Math.cos(a)).toFixed(1)},${(c + rr * Math.sin(a)).toFixed(1)}`;
  return `M${p(a0, ri)} L${p(a0, r)} A${r},${r} 0 0 1 ${p(a1, r)} L${p(a1, ri)} A${ri},${ri} 0 0 0 ${p(a0, ri)}Z`;
}

/**
 * Windrose als SVG: grüne Sektoren = geschützt bei Wind aus dieser Richtung.
 * bare: ohne Buchstaben (klein in Listen), mark: Richtung mit Punkt hervorheben (gewählter Wind).
 */
export function roseSvg(shield: Dir[], size: number, o: { bare?: boolean; mark?: Dir | null; light?: boolean; tap?: boolean } = {}): string {
  const c = size / 2;
  const r = size / 2 - (o.bare ? 3 : size > 150 ? 22 : 16);
  const ri = r * 0.32;
  let s = `<svg class="rose" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Geschützt bei ${shield.map((d) => DIR_DE[d]).join(', ') || 'unbekannt'}">`;
  DIRS.forEach((d, i) => {
    const on = shield.includes(d);
    const fill = on ? GREEN : o.light ? '#e3e9ef' : '#24496d';
    s += `<path d="${sector(i, c, r, ri)}" fill="${fill}" stroke="${o.light ? '#fff' : '#12304d'}" stroke-width="2"${o.tap ? ` data-dir="${d}" style="cursor:pointer"` : ''}/>`;
    const am = ((i * 45 - 90) * Math.PI) / 180;
    if (o.bare) {
      if (o.mark === d) s += `<circle cx="${(c + r * Math.cos(am)).toFixed(1)}" cy="${(c + r * Math.sin(am)).toFixed(1)}" r="${Math.max(3, size / 15).toFixed(1)}" fill="#ffb547" stroke="#12304d" stroke-width="1.5"/>`;
      return;
    }
    const lx = c + (r + (size > 150 ? 13 : 9)) * Math.cos(am);
    const ly = c + (r + (size > 150 ? 13 : 9)) * Math.sin(am);
    const col = o.mark === d ? '#ffb547' : o.light ? '#0b2545' : '#e6eef6';
    s += `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" font-size="${size > 150 ? 16 : size > 100 ? 12 : 9}" font-weight="700" fill="${col}" text-anchor="middle" dominant-baseline="central" font-family="system-ui, Roboto, sans-serif" pointer-events="none">${DIR_DE[d]}</text>`;
  });
  s += `<circle cx="${c}" cy="${c}" r="${(ri - 3).toFixed(1)}" fill="${o.light ? '#fff' : '#12304d'}" pointer-events="none"/></svg>`;
  return s;
}

/** Windrose auf ein Canvas (für das PDF), hell */
export function drawRose(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, shield: Dir[], font: (w: number, s: number) => string): void {
  const r = size / 2 - size * 0.14;
  const ri = r * 0.32;
  ctx.save();
  DIRS.forEach((d, i) => {
    const a0 = ((i * 45 - 22.5 - 90) * Math.PI) / 180;
    const a1 = ((i * 45 + 22.5 - 90) * Math.PI) / 180;
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1);
    ctx.arc(cx, cy, ri, a1, a0, true);
    ctx.closePath();
    ctx.fillStyle = shield.includes(d) ? GREEN : '#e3e9ef';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    const am = ((i * 45 - 90) * Math.PI) / 180;
    ctx.fillStyle = '#0b2545';
    ctx.font = font(700, Math.round(size * 0.1));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(DIR_DE[d], cx + (r + size * 0.075) * Math.cos(am), cy + (r + size * 0.075) * Math.sin(am));
  });
  ctx.restore();
}

export interface MapMarker {
  a: Anchorage;
  /** Position im Canvas (Pixel) */
  x: number;
  y: number;
}

export interface PlacesMap {
  canvas: HTMLCanvasElement;
  markers: MapMarker[];
}

/** Hintergrund + Projektion für eine Menge von Plätzen (wird gecacht, solange die Menge gleich bleibt) */
const bgCache = new Map<string, { route: RouteData }>();

async function background(places: Anchorage[], padLon: number): Promise<{ bg: HTMLCanvasElement | null; proj: (lon: number, lat: number) => { x: number; y: number } }> {
  const key = places.map((p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`).sort().join('|') + `|${padLon}`;
  let hit = bgCache.get(key);
  if (!hit) {
    const lats = places.map((p) => p.lat);
    const lons = places.map((p) => p.lon);
    // etwas Rand, damit ein einzelner Platz nicht riesig wird (mind. ~6 km)
    const pad = 0.03;
    const route = {
      date: '',
      points: [
        [Math.min(...lons) - pad - padLon, Math.min(...lats) - pad],
        [Math.max(...lons) + pad + padLon, Math.max(...lats) + pad],
      ],
      distanceNm: 0,
      durationSec: null,
    } as unknown as RouteData;
    hit = { route };
    if (bgCache.size > 8) bgCache.clear();
    bgCache.set(key, hit);
  }
  await prepareRouteMap(hit.route, 'seekarte').catch(() => false);
  return { bg: routeMapCanvas(hit.route, 'seekarte'), proj: routeProjector(hit.route) };
}

/**
 * Übersichtskarte: Ausschnitt um alle Plätze im Seitenverhältnis w:h (Pixel).
 * color(a) liefert die Füllfarbe des Markers, label(a) den Text daneben (leer = keiner), num = Nummern statt Symbol.
 */
export async function drawPlacesMap(
  places: Anchorage[],
  w: number,
  h: number,
  o: { color: (a: Anchorage) => string; label?: (a: Anchorage) => string; num?: boolean; scale?: number },
): Promise<PlacesMap> {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#a9cfe6';
  g.fillRect(0, 0, w, h);
  if (places.length === 0) return { canvas, markers: [] };
  // Breite Ausschnitte (PDF) brauchen mehr Rand in Ost-West-Richtung, damit der Kartenhintergrund reicht
  const padLon = w / h > 1.3 ? 0.3 : 0;
  const { bg, proj } = await background(places, padLon);
  const pts = places.map((p) => proj(p.lon, p.lat));
  const m = 70 * Math.max(1, (o.scale ?? 1) * 0.9);
  let x0 = Math.min(...pts.map((p) => p.x)) - m, x1 = Math.max(...pts.map((p) => p.x)) + m;
  let y0 = Math.min(...pts.map((p) => p.y)) - m, y1 = Math.max(...pts.map((p) => p.y)) + m;
  const asp = w / h;
  if ((x1 - x0) / (y1 - y0) > asp) {
    const hh = (x1 - x0) / asp, cy = (y0 + y1) / 2;
    y0 = cy - hh / 2;
    y1 = cy + hh / 2;
  } else {
    const ww = (y1 - y0) * asp, cx = (x0 + x1) / 2;
    x0 = cx - ww / 2;
    x1 = cx + ww / 2;
  }
  const k = w / (x1 - x0);
  if (bg) {
    g.imageSmoothingQuality = 'high';
    g.drawImage(bg, x0, y0, x1 - x0, y1 - y0, 0, 0, w, h);
  }
  const sc = o.scale ?? 1;
  const R = 17 * sc;
  const markers: MapMarker[] = places.map((a, i) => ({ a, x: (pts[i].x - x0) * k, y: (pts[i].y - y0) * k }));
  // grüne Marker zuletzt, damit sie oben liegen
  const order = markers.map((mk, i) => ({ mk, i })).sort((p, q) => (o.color(p.mk.a) === GREEN_DARK ? 1 : 0) - (o.color(q.mk.a) === GREEN_DARK ? 1 : 0));
  for (const { mk, i } of order) {
    const { x, y, a } = mk;
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.35)';
    g.shadowBlur = 6 * sc;
    g.beginPath();
    g.arc(x, y, R, 0, Math.PI * 2);
    g.fillStyle = o.color(a);
    g.fill();
    g.restore();
    g.lineWidth = 3 * sc;
    g.strokeStyle = '#fff';
    g.beginPath();
    g.arc(x, y, R, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 ${Math.round(18 * sc)}px system-ui, Roboto, sans-serif`;
    g.fillText(o.num ? String(i + 1) : a.kind === 'marina' ? 'M' : a.kind === 'buoy' ? '●' : '⚓', x, y + 1 * sc);
  }
  // Beschriftungen ohne Überlappung (gierig, wichtigste zuerst)
  if (o.label) {
    const boxes: { x: number; y: number; w: number; h: number }[] = markers.map((mk) => ({ x: mk.x - R, y: mk.y - R, w: 2 * R, h: 2 * R }));
    const hit = (b: { x: number; y: number; w: number; h: number }) =>
      b.x < 2 || b.y < 2 || b.x + b.w > w - 2 || b.y + b.h > h - 2 || boxes.some((q) => b.x < q.x + q.w && q.x < b.x + b.w && b.y < q.y + q.h && q.y < b.y + b.h);
    g.font = `600 ${Math.round(19 * sc)}px system-ui, Roboto, sans-serif`;
    const lh = 28 * sc;
    for (const mk of [...markers].sort((p, q) => (o.color(q.a) === GREEN_DARK ? 1 : 0) - (o.color(p.a) === GREEN_DARK ? 1 : 0))) {
      const text = o.label(mk.a);
      if (!text) continue;
      const tw = g.measureText(text).width + 12 * sc;
      const cands = [
        { x: mk.x + R + 6 * sc, y: mk.y - lh / 2 },
        { x: mk.x - R - 6 * sc - tw, y: mk.y - lh / 2 },
        { x: mk.x - tw / 2, y: mk.y + R + 4 * sc },
        { x: mk.x - tw / 2, y: mk.y - R - 4 * sc - lh },
      ];
      const pos = cands.map((c) => ({ ...c, w: tw, h: lh })).find((b) => !hit(b));
      if (!pos) continue;
      boxes.push(pos);
      g.fillStyle = 'rgba(11,37,69,0.8)';
      g.beginPath();
      g.roundRect(pos.x, pos.y, tw, lh, 8 * sc);
      g.fill();
      g.fillStyle = '#fff';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText(text, pos.x + 6 * sc, pos.y + lh / 2 + 1);
    }
  }
  return { canvas, markers };
}
