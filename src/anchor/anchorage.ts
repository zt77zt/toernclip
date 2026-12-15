/**
 * Meine Ankerplätze: alle Buchten, Bojenfelder und Häfen aus allen Törns, mit eigenen Notizen.
 * Plätze entstehen automatisch aus gespeicherten Tagen (Ende der GPX-Route, Name aus Bucht/Ziel,
 * Liegeplatz aus dem Logbuch). Liegt ein Tagesende näher als 300 m an einem Platz, ist es ein
 * weiterer Besuch desselben Platzes. Alles bleibt auf dem Handy.
 */
import type { DayFilm, Toern } from '../store/db';

export type Dir = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';
export const DIRS: Dir[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
/** deutsche Beschriftung: O statt E */
export const DIR_DE: Record<Dir, string> = { N: 'N', NE: 'NO', E: 'O', SE: 'SO', S: 'S', SW: 'SW', W: 'W', NW: 'NW' };

export type BerthKind = '' | 'anchor' | 'buoy' | 'marina';
export const KINDS: { id: BerthKind; label: string; icon: string }[] = [
  { id: 'anchor', label: 'Anker', icon: '⚓' },
  { id: 'buoy', label: 'Boje', icon: '●' },
  { id: 'marina', label: 'Marina', icon: 'M' },
];
export const GROUNDS = ['Sand', 'Seegras', 'Schlamm', 'Kies', 'Fels'];
export const HOLDS: { id: string; label: string }[] = [
  { id: 'good', label: 'gut' },
  { id: 'medium', label: 'mittel' },
  { id: 'poor', label: 'schlecht' },
];
export const SWELLS: { id: string; label: string }[] = [
  { id: 'calm', label: 'ruhig' },
  { id: 'some', label: 'etwas Schwell' },
  { id: 'rolly', label: 'unruhig' },
];

export interface Anchorage {
  id: string;
  name: string;
  lat: number;
  lon: number;
  kind: BerthKind;
  ground: string[];
  depthMin: number | null;
  depthMax: number | null;
  hold: string;
  swell: string;
  /** Richtungen, aus denen der Wind kommen darf, ohne dass es ungemütlich wird */
  shield: Dir[];
  resto: string;
  notes: string;
  /** 0 = keine Bewertung */
  stars: number;
  /** verkleinertes Foto als JPEG-data-URL (aus dem Tagesfilm oder selbst gewählt) */
  photo: string;
  /** von Hand gelöscht: wird nicht wieder automatisch angelegt */
  removed?: boolean;
  /** Textvorschläge des KI-Helfers für den Buchtenfilm (optional) */
  ai?: BayAi;
  /** „Wusstest du?“ zur Bucht vom KI-Helfer, im Film nur nach Prüfung angehakt */
  fact?: BayFact;
  createdAt: number;
  updatedAt: number;
}

/** Vom KI-Helfer vorgeschlagene und vom Skipper bearbeitbare Texte für den Buchtenfilm */
export interface BayAi {
  /** Einleitungssatz unter dem Namen im Titelbild („Haupt / Zweit“) */
  intro: string;
  useIntro: boolean;
  /** kurze Einblendungen „Gut zu wissen“ statt der eigenen Notizen, je „Haupt / Zweit“ */
  notes: string[];
  resto: string;
  useCards: boolean;
  /** Text für Instagram oder YouTube */
  share: string;
  useShare: boolean;
  /** Filmsprache(n), für die die Texte geschrieben sind, z. B. „de/pl“ */
  langs: string;
  /** Notizen und Restaurant, aus denen die Einblendungen entstanden sind */
  src: string;
  tone: string;
  costUsd: number;
  at: number;
  /** Bildunterschriften oben im Bild je Aufnahme (Kennung der Buchten-Aufnahme), nur mit „Bilder mitschicken“ */
  captions?: Record<string, string>;
  useCaptions?: boolean;
  /** Aufnahmen, auf denen Personen zu sehen sein könnten, mit kurzem Hinweis */
  people?: Record<string, string>;
  /** vorgeschlagene Reihenfolge der Aufnahmen */
  order?: string[];
}

export interface BayFact {
  text: string;
  /** false: die KI kennt den Ort nicht sicher, Satz ist allgemein zur Region */
  sure: boolean;
  /** im Buchtenfilm als eigene Tafel zeigen (Standard aus) */
  use: boolean;
  langs: string;
  costUsd: number;
  at: number;
}

/** Fakt für den Film: nur angehakt und in passender Sprache */
export function factForFilm(a: Anchorage, l: { primary: string; second: string | null }): string {
  const f = a.fact;
  return f && f.use && f.langs === aiLangsKey(l) ? f.text.trim() : '';
}

/** Vom KI-Helfer vorgeschlagene Texte für die Buchten-Runde eines Törns */
export interface RoundAi {
  /** Satz unter dem Törnnamen im Titelbild („Haupt / Zweit“) */
  intro: string;
  useIntro: boolean;
  /** eine kurze Zeile je Platz (Kennung des Platzes) */
  lines: Record<string, string>;
  useLines: boolean;
  share: string;
  useShare: boolean;
  langs: string;
  tone: string;
  costUsd: number;
  /** zuletzt geändert; die neueste Fassung gewinnt beim Speichern des Törns */
  at: number;
  /** vom Skipper abgeschaltet („Ohne KI-Texte“) */
  off?: boolean;
}

export function roundAiForFilm(ai: RoundAi | undefined, l: { primary: string; second: string | null }): { intro: string; lines: Record<string, string>; share: string } {
  if (!ai || ai.off || ai.langs !== aiLangsKey(l)) return { intro: '', lines: {}, share: '' };
  return { intro: ai.useIntro ? ai.intro.trim() : '', lines: ai.useLines ? ai.lines : {}, share: ai.useShare ? ai.share.trim() : '' };
}

export function aiLangsKey(l: { primary: string; second: string | null }): string {
  return l.second ? `${l.primary}/${l.second}` : l.primary;
}

export function aiSrcKey(a: Pick<Anchorage, 'notes' | 'resto'>): string {
  return `${a.notes.trim()}\n§\n${a.resto.trim()}`;
}

/** Was der Film von den KI-Texten nutzt: nur passende Sprache, Einblendungen nur bei unveränderten Notizen */
export function aiForFilm(
  a: Anchorage,
  l: { primary: string; second: string | null },
): { intro: string; cards: { notes: string[]; resto: string } | null; share: string; captions: Record<string, string> } {
  const x = a.ai;
  if (!x || x.langs !== aiLangsKey(l)) return { intro: '', cards: null, share: '', captions: {} };
  return {
    intro: x.useIntro ? x.intro.trim() : '',
    cards: x.useCards && x.src === aiSrcKey(a) ? { notes: x.notes.map((n) => n.trim()).filter(Boolean), resto: x.resto.trim() } : null,
    share: x.useShare ? x.share.trim() : '',
    captions: x.useCaptions !== false && x.captions ? x.captions : {},
  };
}

export interface Visit {
  date: string;
  toernId: string;
  toernName: string;
  /** Tag im Törn (1 = erster gespeicherter Tag) */
  dayNo: number;
  dayId: string;
  /** Start des Törns (erster Tag, Ablegen) statt Übernachtung */
  start?: boolean;
}

/** Abstand in Metern (Haversine) */
export function distM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export const SAME_PLACE_M = 300;

/** Liegeplatz am Ende eines Tages: letzter Punkt der GPX-Route */
export function dayEnd(d: Pick<DayFilm, 'route'>): { lat: number; lon: number } | null {
  const p = d.route?.points;
  if (!p || p.length === 0) return null;
  const [lon, lat] = p[p.length - 1];
  return { lat, lon };
}

/** Ablegeplatz eines Tages: erster Punkt der GPX-Route */
export function dayStart(d: Pick<DayFilm, 'route'>): { lat: number; lon: number } | null {
  const p = d.route?.points;
  if (!p || p.length === 0) return null;
  const [lon, lat] = p[0];
  return { lat, lon };
}

/** Erster Tag je Törn (Datum) */
function firstDates(days: DayFilm[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const d of days) if (!m.has(d.toernId) || d.date < m.get(d.toernId)!) m.set(d.toernId, d.date);
  return m;
}

export function nearest<T extends { lat: number; lon: number }>(list: T[], lat: number, lon: number, maxM = SAME_PLACE_M): T | null {
  let best: T | null = null;
  let bestD = maxM;
  for (const a of list) {
    const d = distM(lat, lon, a.lat, a.lon);
    if (d <= bestD) {
      best = a;
      bestD = d;
    }
  }
  return best;
}

const uid = () => `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function newAnchorage(p: { lat: number; lon: number; name: string; kind?: BerthKind }): Anchorage {
  const now = Date.now();
  return {
    id: uid(),
    name: p.name.trim() || 'Ohne Namen',
    lat: p.lat,
    lon: p.lon,
    kind: p.kind ?? '',
    ground: [],
    depthMin: null,
    depthMax: null,
    hold: '',
    swell: '',
    shield: [],
    resto: '',
    notes: '',
    stars: 0,
    photo: '',
    createdAt: now,
    updatedAt: now,
  };
}

export function kindOfBerth(berth: string | undefined): BerthKind {
  return berth === 'anchor' || berth === 'buoy' || berth === 'marina' ? berth : '';
}

/** Name eines Tagesendes: Bucht, sonst Ziel */
export function placeName(d: { bay?: string; dest?: string }): string {
  return (d.bay ?? '').trim() || (d.dest ?? '').trim();
}

/**
 * Neue Plätze aus gespeicherten Tagen: Ende jeder Route (Übernachtung) und Anfang jeder Route
 * (so kommt auch die Start-Marina des ersten Tages hinein). Nachtfahrten (Liegeplatz „unterwegs“)
 * und Tage ohne GPX zählen beim Ende nicht. Gibt die neu angelegten Plätze zurück; dayOf nennt den
 * Tag, dessen Foto (letzte Aufnahme = Ankunft) zum Platz passt, nur für Übernachtungen.
 */
export function placesFromDays(days: DayFilm[], existing: Anchorage[]): { created: Anchorage[]; dayOf: Map<string, DayFilm> } {
  const all = [...existing];
  const created: Anchorage[] = [];
  const dayOf = new Map<string, DayFilm>();
  const first = firstDates(days);
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  for (const d of sorted) {
    const st = dayStart(d);
    if (st && !nearest(all, st.lat, st.lon)) {
      // am ersten Tag des Törns ist der Start meist die Charter-Marina
      const a = newAnchorage({ ...st, name: d.start.trim(), kind: first.get(d.toernId) === d.date ? 'marina' : '' });
      all.push(a);
      created.push(a);
    }
    if (d.log?.berth === 'underway') continue;
    const end = dayEnd(d);
    if (!end) continue;
    if (nearest(all, end.lat, end.lon)) continue;
    const a = newAnchorage({ ...end, name: placeName(d), kind: kindOfBerth(d.log?.berth) });
    all.push(a);
    created.push(a);
    dayOf.set(a.id, d);
  }
  return { created, dayOf };
}

/** Besuche je Platz (neueste zuerst) */
export function visitsOf(places: Anchorage[], days: DayFilm[], toerns: Toern[]): Map<string, Visit[]> {
  const names = new Map(toerns.map((t) => [t.id, t.name]));
  const dayNo = new Map<string, number>();
  const byToern = new Map<string, string[]>();
  for (const d of days) byToern.set(d.toernId, [...(byToern.get(d.toernId) ?? []), d.date]);
  for (const [tid, dates] of byToern) [...new Set(dates)].sort().forEach((dt, i) => dayNo.set(`${tid}|${dt}`, i + 1));
  const out = new Map<string, Visit[]>();
  const live = places.filter((p) => !p.removed);
  const first = firstDates(days);
  for (const d of days) {
    // Start des Törns als eigener Besuch (die Nacht davor liegt nicht in der App)
    const st = first.get(d.toernId) === d.date ? dayStart(d) : null;
    const sa = st ? nearest(live, st.lat, st.lon) : null;
    if (sa) {
      const v: Visit = { date: d.date, toernId: d.toernId, toernName: names.get(d.toernId) ?? '', dayNo: 1, dayId: d.id, start: true };
      out.set(sa.id, [...(out.get(sa.id) ?? []), v]);
    }
    if (d.log?.berth === 'underway') continue;
    const end = dayEnd(d);
    if (!end) continue;
    const a = nearest(live, end.lat, end.lon);
    if (!a) continue;
    const v: Visit = { date: d.date, toernId: d.toernId, toernName: names.get(d.toernId) ?? '', dayNo: dayNo.get(`${d.toernId}|${d.date}`) ?? 0, dayId: d.id };
    out.set(a.id, [...(out.get(a.id) ?? []), v]);
  }
  for (const l of out.values()) l.sort((a, b) => b.date.localeCompare(a.date));
  return out;
}

export function fmtDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${Number(m[3])}.${Number(m[2])}.${m[1]}` : iso;
}

export function stars(n: number): string {
  return n > 0 ? '★'.repeat(n) + '☆'.repeat(5 - n) : '';
}

export function kindLabel(k: BerthKind): string {
  const x = KINDS.find((q) => q.id === k);
  return x ? `${x.icon} ${x.label}` : '';
}

export function depthText(a: Anchorage): string {
  const f = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });
  if (a.depthMin != null && a.depthMax != null && a.depthMax !== a.depthMin) return `${f(a.depthMin)}–${f(a.depthMax)} m`;
  const v = a.depthMin ?? a.depthMax;
  return v != null ? `${f(v)} m` : '';
}

export function shieldText(a: Anchorage): string {
  return DIRS.filter((d) => a.shield.includes(d)).map((d) => DIR_DE[d]).join(', ');
}

/** „40° 34,6′ N · 14° 20,5′ O“ */
export function posText(lat: number, lon: number): string {
  const f = (v: number, pos: string, neg: string) => {
    const a = Math.abs(v);
    const d = Math.floor(a);
    const m = (a - d) * 60;
    return `${d}° ${m.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}′ ${v >= 0 ? pos : neg}`;
  };
  return `${f(lat, 'N', 'S')} · ${f(lon, 'O', 'W')}`;
}
