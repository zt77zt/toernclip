export interface Segment {
  index: number;
  /** Start in Sekunden (Beginn der Einblendung). */
  start: number;
  /** Ende in Sekunden (Ende der Ausblendung unter dem nächsten Element). */
  end: number;
  /** Dauer der Einblendung über das vorige Element. */
  fadeIn: number;
  /** Dauer, in der das nächste Element schon darüber eingeblendet wird. */
  fadeOut: number;
}

/** Übergangsdauer, wenn für einen Schnitt nichts angegeben ist. */
export const CROSSFADE_SEC = 0.8;

export interface TimelineItem {
  /** still: Foto, Titel, Schlussbild (bleibt für die Ausblendung länger stehen). clip: endet mit seiner letzten Aufnahme. */
  kind: 'still' | 'clip';
  /** Eigene Anzeigedauer in Sekunden. */
  duration: number;
  /** Spielraum für Standbilder, wenn die Schnitte auf ein Lied gelegt werden (von Schnittmitte zu Schnittmitte). */
  range?: { min: number; max: number };
}

/**
 * Standbilder bekommen ihre eigene Zeit, danach blendet das nächste Element darüber ein.
 * Clips laufen vollständig; das nächste Element blendet über die letzten Sekundenbruchteile ein,
 * damit nichts vom Clip abgeschnitten wird.
 */
export function buildTimeline(items: TimelineItem[], cutSeconds: number[] = []): Segment[] {
  const segs: Segment[] = [];
  let start = 0;
  let prevFadeOut = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const last = i === items.length - 1;
    const own = Math.max(0.1, it.duration);
    const fadeIn = prevFadeOut;
    // Übergang nie länger als ein Drittel des kürzeren Elements.
    const want = cutSeconds[i] ?? CROSSFADE_SEC;
    const fadeOut = last ? 0 : Math.min(want, own / 3, Math.max(0.1, items[i + 1].duration) / 3);
    const len = it.kind === 'still' ? own + fadeOut : own;
    segs.push({ index: i, start, end: start + len, fadeIn, fadeOut });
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
  segment: Segment;
}

/** Welche Elemente sind zur Zeit t sichtbar, und mit welcher Deckkraft? */
export function activeAt(segs: Segment[], t: number): Active[] {
  const out: Active[] = [];
  for (const s of segs) {
    if (t < s.start || t >= s.end) continue;
    const local = t - s.start;
    const alpha = s.fadeIn > 0 && local < s.fadeIn ? local / s.fadeIn : 1;
    out.push({ index: s.index, alpha: smooth(alpha), progress: local / (s.end - s.start), local, segment: s });
  }
  // Letztes Element bis zum Schluss stehen lassen (Rundungsreste).
  if (out.length === 0 && segs.length > 0) {
    const s = segs[segs.length - 1];
    out.push({ index: s.index, alpha: 1, progress: 1, local: s.end - s.start, segment: s });
  }
  return out;
}

/**
 * Deckkraft einer Texteinblendung innerhalb eines Segments: erscheint kurz nach der Einblendung,
 * verschwindet, bevor das nächste Element kommt.
 */
export function textAlpha(a: Active, delay = 0.35, ramp = 0.4): number {
  const s = a.segment;
  const visibleEnd = s.end - s.start - s.fadeOut;
  const inA = (a.local - s.fadeIn - delay) / ramp;
  const outA = (visibleEnd - a.local) / ramp;
  return smooth(Math.min(inA, outA, 1));
}

export function smooth(x: number): number {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}
