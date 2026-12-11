import { VIDEO } from '../config';

export interface Segment {
  index: number;
  /** Start in Sekunden (inklusive Überblendung am Anfang). */
  start: number;
  /** Ende in Sekunden (inklusive Überblendung am Ende). */
  end: number;
}

/** Dauer einer Überblendung in Sekunden. Platzhalter bis zur Übergangsbibliothek (Schritt 4). */
export const CROSSFADE_SEC = 0.8;

/**
 * Teilt die Gesamtdauer gleichmäßig auf n Bilder auf. Benachbarte Bilder überlappen
 * um CROSSFADE_SEC, die Summe ergibt genau VIDEO.durationSec.
 */
export function buildTimeline(n: number, total: number = VIDEO.durationSec): Segment[] {
  const fade = n > 1 ? CROSSFADE_SEC : 0;
  const len = (total + (n - 1) * fade) / n;
  const segs: Segment[] = [];
  for (let i = 0; i < n; i++) {
    const start = i * (len - fade);
    segs.push({ index: i, start, end: start + len });
  }
  return segs;
}

/** Welche Bilder sind zur Zeit t sichtbar, und mit welcher Deckkraft? */
export function activeAt(segs: Segment[], t: number): { index: number; alpha: number; local: number }[] {
  const out: { index: number; alpha: number; local: number }[] = [];
  for (const s of segs) {
    if (t < s.start || t >= s.end) continue;
    const local = (t - s.start) / (s.end - s.start); // 0..1 innerhalb des Segments
    let alpha = 1;
    if (s.index > 0 && t < s.start + CROSSFADE_SEC) alpha = (t - s.start) / CROSSFADE_SEC;
    out.push({ index: s.index, alpha: smooth(alpha), local });
  }
  // Letztes Bild bis zum Schluss stehen lassen (Rundungsreste).
  if (out.length === 0 && segs.length > 0) out.push({ index: segs.length - 1, alpha: 1, local: 1 });
  return out;
}

function smooth(x: number): number {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}
