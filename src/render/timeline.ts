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

/** Anzeigedauer pro Foto: höchstens VIDEO.maxPhotoSec, zusammen höchstens VIDEO.durationSec. */
export function photoSeconds(n: number): number {
  return n > 0 ? Math.min(VIDEO.maxPhotoSec, VIDEO.durationSec / n) : 0;
}

/** Gesamtlänge des Videos für n Fotos. */
export function totalSeconds(n: number): number {
  return n * photoSeconds(n);
}

/**
 * Jedes Foto bekommt photoSeconds(n). Ein Foto bleibt noch CROSSFADE_SEC länger stehen,
 * während das nächste darüber eingeblendet wird. Das letzte Foto endet mit dem Video.
 */
export function buildTimeline(n: number): Segment[] {
  const d = photoSeconds(n);
  const total = totalSeconds(n);
  const fade = Math.min(CROSSFADE_SEC, d / 2);
  const segs: Segment[] = [];
  for (let i = 0; i < n; i++) {
    const start = i * d;
    segs.push({ index: i, start, end: i < n - 1 ? start + d + fade : total });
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
