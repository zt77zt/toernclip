/** Ein Punkt der Route: Länge, Breite (Grad), Zeit in ms seit 1970 oder null. */
export interface GeoPoint {
  lon: number;
  lat: number;
  t: number | null;
}

/** Ein Tag aus der GPX-Datei (bei Archivdateien gibt es mehrere). */
export interface GpxDay {
  /** Lokales Datum JJJJ-MM-TT, oder '' wenn die Datei keine Zeiten hat. */
  date: string;
  points: GeoPoint[];
}

export interface RouteData {
  date: string;
  /** Ausgedünnte Punkte [lon, lat]. */
  points: [number, number][];
  /** Gesegelte Strecke in Seemeilen. */
  distanceNm: number;
  /** Dauer von erstem bis letztem Punkt in Sekunden, oder null ohne Zeiten. */
  durationSec: number | null;
  /** Davon zwischen Sonnenuntergang und Sonnenaufgang (Sekunden). Fehlt bei älteren Tagen. */
  nightSec?: number | null;
  /** Fahrzeit ohne Liegezeiten (Sekunden mit mehr als 1 kn). Fehlt bei älteren Tagen. */
  movingSec?: number | null;
  /** Höchstgeschwindigkeit in Knoten (über 15 s gemittelt, gegen GPS-Ausreißer). Fehlt bei älteren Tagen. */
  maxKn?: number | null;
  /** Zeit des ersten Punkts (ms) und Sekunden ab dort pro Punkt; fehlt ohne Zeiten und bei älteren Tagen. */
  startMs?: number;
  tSec?: number[];
}

/** Durchschnitt über die Fahrzeit (Liegezeiten nicht mitgezählt), in Knoten. */
export function avgKn(r: RouteData): number | null {
  return r.movingSec && r.movingSec > 60 ? r.distanceNm / (r.movingSec / 3600) : null;
}

/** Sonnenhöhe in Grad (vereinfachte Formel, auf etwa 1° genau). */
export function sunAltitude(ms: number, lat: number, lon: number): number {
  const rad = Math.PI / 180;
  const d = ms / 86400000 + 2440587.5 - 2451545.0;
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) * 15;
  const ha = (gmst + lon) * rad - ra;
  return Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha)) / rad;
}

/** Sekunden zwischen Sonnenuntergang und -aufgang (Sonne unter -0,833°), in Schritten von höchstens einer Minute. */
function nightSeconds(points: GeoPoint[]): number | null {
  const timed = points.filter((p) => p.t !== null);
  if (timed.length < 2) return null;
  let night = 0;
  let last = timed[0];
  for (let i = 1; i < timed.length; i++) {
    const p = timed[i];
    const dt = (p.t! - last.t!) / 1000;
    if (dt < 60 && i < timed.length - 1) continue;
    // Lücken über 30 min (Gerät aus, vor Anker) zählen nicht als Fahrt
    if (dt <= 1800) {
      const mid = last.t! + (p.t! - last.t!) / 2;
      if (sunAltitude(mid, (last.lat + p.lat) / 2, (last.lon + p.lon) / 2) < -0.833) night += dt;
    }
    last = p;
  }
  return night;
}

/**
 * Fahrzeit (Abschnitte ab 30 s, schneller als 1 kn) und Höchstgeschwindigkeit (Abschnitte ab 15 s),
 * damit GPS-Zittern im Hafen weder als Fahrt noch als Spitze zählt.
 */
function speedStats(points: GeoPoint[]): { movingSec: number | null; maxKn: number | null } {
  const timed = points.filter((p) => p.t !== null);
  if (timed.length < 2) return { movingSec: null, maxKn: null };
  /** Geht die Punkte in Abschnitten von mindestens minSec durch (Lücken über 30 min zählen nicht). */
  const walk = (minSec: number, f: (kn: number, dt: number) => void) => {
    let last = timed[0];
    for (let i = 1; i < timed.length; i++) {
      const p = timed[i];
      const dt = (p.t! - last.t!) / 1000;
      if (dt < minSec && i < timed.length - 1) continue;
      if (dt > 0 && dt <= 1800) f(distanceM(last, p) / NM / (dt / 3600), dt);
      last = p;
    }
  };
  let moving = 0;
  walk(30, (kn, dt) => {
    if (kn > 1) moving += dt;
  });
  let max = 0;
  // über 40 kn ist für ein Segelboot ein Messfehler
  walk(15, (kn, dt) => {
    if (kn < 40 && dt >= 10) max = Math.max(max, kn);
  });
  return { movingSec: moving, maxKn: max > 0 ? max : null };
}

function localDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Liest eine GPX-Datei (Tracks, ersatzweise Routen) und teilt die Punkte nach lokalem Datum auf.
 * Navionics-Archivexporte können mehrere Tage enthalten.
 */
export function parseGpx(xml: string): GpxDay[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Die Datei ist keine gültige GPX-Datei.');
  let nodes = Array.from(doc.getElementsByTagName('trkpt'));
  if (nodes.length === 0) nodes = Array.from(doc.getElementsByTagName('rtept'));
  if (nodes.length === 0) throw new Error('Die GPX-Datei enthält keine Trackpunkte.');

  const pts: GeoPoint[] = [];
  for (const n of nodes) {
    const lat = Number(n.getAttribute('lat'));
    const lon = Number(n.getAttribute('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
    const timeEl = n.getElementsByTagName('time')[0];
    const t = timeEl ? Date.parse(timeEl.textContent ?? '') : NaN;
    pts.push({ lat, lon, t: Number.isFinite(t) ? t : null });
  }
  if (pts.length === 0) throw new Error('Die GPX-Datei enthält keine gültigen Koordinaten.');

  const hasTimes = pts.some((p) => p.t !== null);
  if (!hasTimes) return [{ date: '', points: pts }];

  const byDay = new Map<string, GeoPoint[]>();
  for (const p of pts) {
    if (p.t === null) continue;
    const d = localDate(p.t);
    let arr = byDay.get(d);
    if (!arr) byDay.set(d, (arr = []));
    arr.push(p);
  }
  return [...byDay.entries()]
    .map(([date, points]) => ({ date, points: points.sort((a, b) => a.t! - b.t!) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

const EARTH_R = 6371008.8; // m
const NM = 1852; // m

export function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad;
  const dLon = (b.lon - a.lon) * toRad;
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Entfernt GPS-Zittern: nur Punkte, die mindestens minM vom letzten behaltenen entfernt sind. */
function thin(points: GeoPoint[], minM: number): GeoPoint[] {
  if (points.length < 3) return points.slice();
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    if (distanceM(out[out.length - 1], points[i]) >= minM) out.push(points[i]);
  }
  out.push(points[points.length - 1]);
  return out;
}

/** Douglas-Peucker in lokalen Metern. */
function simplify(points: GeoPoint[], tolM: number): GeoPoint[] {
  if (points.length < 3) return points.slice();
  const lat0 = (points[0].lat * Math.PI) / 180;
  const kx = ((Math.PI / 180) * EARTH_R) * Math.cos(lat0);
  const ky = (Math.PI / 180) * EARTH_R;
  const xy = points.map((p) => [p.lon * kx, p.lat * ky] as const);
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const [x1, y1] = xy[s];
    const [x2, y2] = xy[e];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy || 1e-9;
    let maxD = -1;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const [x, y] = xy[i];
      const u = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
      const d = Math.hypot(x - (x1 + u * dx), y - (y1 + u * dy));
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > tolM && idx > 0) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** Baut die Route eines Tages: Strecke, Dauer und ausgedünnte Punkte für die Darstellung. */
export function buildRoute(day: GpxDay): RouteData {
  // Strecke auf leicht ausgedünnten Punkten messen (sonst zählt das GPS-Zittern im Hafen mit).
  const measured = thin(day.points, 10);
  let dist = 0;
  for (let i = 1; i < measured.length; i++) dist += distanceM(measured[i - 1], measured[i]);

  // Darstellungspunkte: Toleranz relativ zur Ausdehnung, höchstens etwa 1500 Punkte.
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  for (const p of measured) {
    minLat = Math.min(minLat, p.lat);
    maxLat = Math.max(maxLat, p.lat);
    minLon = Math.min(minLon, p.lon);
    maxLon = Math.max(maxLon, p.lon);
  }
  const extent = Math.max(
    distanceM({ lat: minLat, lon: minLon }, { lat: maxLat, lon: minLon }),
    distanceM({ lat: minLat, lon: minLon }, { lat: minLat, lon: maxLon }),
    1,
  );
  let tol = extent / 1500;
  let shown = simplify(measured, tol);
  while (shown.length > 1500) {
    tol *= 1.6;
    shown = simplify(measured, tol);
  }

  const t0 = day.points[0].t;
  const t1 = day.points[day.points.length - 1].t;
  const timed = t0 !== null && shown.every((p) => p.t !== null);
  return {
    date: day.date,
    points: shown.map((p) => [Math.round(p.lon * 1e6) / 1e6, Math.round(p.lat * 1e6) / 1e6]),
    distanceNm: dist / NM,
    durationSec: t0 !== null && t1 !== null ? Math.max(0, (t1 - t0) / 1000) : null,
    nightSec: nightSeconds(day.points),
    ...speedStats(day.points),
    ...(timed ? { startMs: t0, tSec: shown.map((p) => Math.round(((p.t as number) - t0) / 1000)) } : {}),
  };
}

/** Fügt die Routen mehrerer Tage chronologisch zusammen (für die Gesamtroute). */
export function mergeRoutes(routes: RouteData[]): { route: RouteData; dayEnds: number[] } {
  const points: [number, number][] = [];
  const dayEnds: number[] = [];
  let dist = 0;
  let dur = 0;
  let hasDur = false;
  let moving = 0;
  let max = 0;
  let allSpeeds = true;
  for (const r of routes) {
    if (r.points.length < 2) continue;
    points.push(...r.points);
    dayEnds.push(points.length - 1);
    dist += r.distanceNm;
    if (r.durationSec !== null) {
      dur += r.durationSec;
      hasDur = true;
    }
    // Durchschnitt nur, wenn jeder Tag eine Fahrzeit hat, sonst wäre er verfälscht
    if (r.movingSec == null) allSpeeds = false;
    else moving += r.movingSec;
    if (r.maxKn != null) max = Math.max(max, r.maxKn);
  }
  return {
    route: {
      date: routes[0]?.date ?? '',
      points,
      distanceNm: dist,
      durationSec: hasDur ? dur : null,
      movingSec: allSpeeds ? moving : null,
      maxKn: max > 0 ? max : null,
    },
    dayEnds,
  };
}

export function formatNm(nm: number): string {
  return `${nm.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} sm`;
}

export function formatDurationHm(sec: number): string {
  const m = Math.round(sec / 60);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}
