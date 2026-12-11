import { VIDEO } from '../config';

export interface Segment {
  index: number;
  /** Start in Sekunden (Beginn der Einblendung). */
  start: number;
  /** Ende in Sekunden (Ende der Ausblendung unter dem nächsten Bild). */
  end: number;
  /** Dauer der Einblendung über das vorige Bild. */
  fadeIn: number;
}

/** Dauer einer Überblendung in Sekunden. Platzhalter bis zur Übergangsbibliothek (Schritt 4). */
export const CROSSFADE_SEC = 0.8;

export interface TimelineItem {
  kind: 'photo' | 'clip';
  /** Bei Clips die Cliplänge, bei Fotos ignoriert. */
  duration?: number;
}

/** Sichtbare Dauer eines Elements. Fotos: VIDEO.photoSec. Clips: volle Länge. */
export function itemSeconds(it: TimelineItem): number {
  return it.kind === 'clip' ? Math.max(0.1, it.duration ?? 0) : VIDEO.photoSec;
}

/**
 * Fotos: 3 s eigene Zeit, danach blendet das nächste Element darüber ein.
 * Clips: laufen vollständig; das nächste Element blendet über die letzten Sekundenbruchteile ein,
 * damit nichts vom Clip abgeschnitten wird.
 */
export function buildTimeline(items: TimelineItem[]): Segment[] {
  const segs: Segment[] = [];
  let start = 0;
  let prevFadeOut = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const last = i === items.length - 1;
    const own = itemSeconds(it);
    const fadeIn = prevFadeOut;
    // Überblendung nie länger als ein Drittel des kürzeren Elements.
    const nextOwn = last ? 0 : itemSeconds(items[i + 1]);
    const fadeOut = last ? 0 : Math.min(CROSSFADE_SEC, own / 3, nextOwn / 3);
    // Ein Foto steht für die Ausblendung länger, ein Clip endet mit seiner letzten Aufnahme.
    const len = it.kind === 'photo' ? own + fadeOut : own;
    segs.push({ index: i, start, end: start + len, fadeIn });
    start = start + len - fadeOut;
    prevFadeOut = fadeOut;
  }
  return segs;
}

export function totalSeconds(segs: Segment[]): number {
  return segs.length ? segs[segs.length - 1].end : 0;
}

export interface Active {
  index: number;
  alpha: number;
  /** Fortschritt 0..1 innerhalb des Segments. */
  progress: number;
  /** Sekunden seit Segmentbeginn. */
  local: number;
}

/** Welche Elemente sind zur Zeit t sichtbar, und mit welcher Deckkraft? */
export function activeAt(segs: Segment[], t: number): Active[] {
  const out: Active[] = [];
  for (const s of segs) {
    if (t < s.start || t >= s.end) continue;
    const local = t - s.start;
    const alpha = s.fadeIn > 0 && local < s.fadeIn ? local / s.fadeIn : 1;
    out.push({ index: s.index, alpha: smooth(alpha), progress: local / (s.end - s.start), local });
  }
  // Letztes Element bis zum Schluss stehen lassen (Rundungsreste).
  if (out.length === 0 && segs.length > 0) {
    const s = segs[segs.length - 1];
    out.push({ index: s.index, alpha: 1, progress: 1, local: s.end - s.start });
  }
  return out;
}

function smooth(x: number): number {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}
