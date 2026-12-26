import type { Beat } from '../media/beats';
import type { TimelineItem } from './timeline';

/** Mit Lied steht ein Foto zwischen 3 und 5 Sekunden (gemessen von Schnittmitte zu Schnittmitte). */
export const BEAT_PHOTO_SEC = { min: 3, max: 5 } as const;

export interface BeatItem extends TimelineItem {
  /** Spielraum für Standbilder; ohne Angabe gilt die feste Dauer. */
  range?: { min: number; max: number };
}

export interface BeatPlan {
  /** Eigene Dauer je Element, passend für buildTimeline */
  durations: number[];
  /** Übergangsdauer je Schnitt */
  cutSeconds: number[];
  /** Mitte jedes Schnitts und der getroffene Schlag (null: kein Schlag in Reichweite) */
  cuts: { t: number; beat: Beat | null }[];
}

/** Ein Übergang darf an einem Clip so weit gestaucht oder gedehnt werden, damit der Clip in voller Länge auf den Takt passt. */
const FADE_FACTORS = [1, 0.85, 1.15, 0.7, 1.3, 0.55, 1.45];
const FADE_MIN = 0.35;
/** Übergang höchstens dieser Anteil des kürzesten Nachbarn (buildTimeline kürzt sonst nach). */
const FADE_SHARE = 0.28;

interface State {
  t: number;
  fade: number;
  beat: Beat | null;
  score: number;
  prev: State | null;
}

/**
 * Verteilt die Schnitte so, dass die Mitte jedes Übergangs auf einem möglichst betonten Schlag liegt.
 * Standbilder sind in ihrem Spielraum dehnbar, Clips behalten ihre volle Länge: dort gleicht die
 * Übergangsdauer den Rest aus. Gesucht wird die insgesamt beste Folge, nicht der jeweils nächste Schlag.
 *
 * beats: Schläge in Filmzeit, aufsteigend.
 */
export function planToBeats(items: BeatItem[], wanted: number[], beats: Beat[]): BeatPlan {
  const shortest = (it: BeatItem) => it.range?.min ?? it.duration;
  let states: State[] = [{ t: 0, fade: 0, beat: null, score: 0, prev: null }];

  for (let i = 0; i < items.length - 1; i++) {
    const it = items[i];
    const next = items[i + 1];
    const cap = FADE_SHARE * Math.min(shortest(it), shortest(next));
    const base = Math.min(wanted[i], cap);
    const low = Math.min(base, FADE_MIN);
    // nur neben einem Clip an der Übergangsdauer drehen
    const flexible = it.kind === 'clip' || next.kind === 'clip';
    const fades = flexible ? [...new Set(FADE_FACTORS.map((f) => Math.min(cap, Math.max(low, base * f))))] : [base];

    // je Zeitpunkt und Übergangsdauer nur den besten Weg behalten
    const found = new Map<string, State>();
    const keep = (s: State) => {
      const key = `${s.t.toFixed(3)}|${s.fade.toFixed(3)}`;
      const old = found.get(key);
      if (!old || s.score > old.score) found.set(key, s);
    };
    const bend = (fade: number) => 0.3 * Math.abs(fade / base - 1);

    for (const s of states) {
      if (it.kind === 'clip') {
        // Schnittmitte = Clipende minus halbe Ausblendung
        const end = s.t - s.fade / 2 + it.duration;
        for (const b of between(beats, end - cap / 2, end - low / 2)) {
          const fade = 2 * (end - b.t);
          keep({ t: b.t, fade, beat: b, score: s.score + b.strength - bend(fade), prev: s });
        }
        keep({ t: end - base / 2, fade: base, beat: null, score: s.score - 1, prev: s });
      } else {
        const min = s.t + (it.range?.min ?? it.duration);
        const max = s.t + (it.range?.max ?? it.duration);
        const inReach = between(beats, min, max);
        for (const fade of fades) {
          for (const b of inReach) keep({ t: b.t, fade, beat: b, score: s.score + b.strength - bend(fade), prev: s });
          if (!inReach.length) keep({ t: min, fade, beat: null, score: s.score - 1 - bend(fade), prev: s });
        }
      }
    }
    states = [...found.values()];
  }

  const path: State[] = [];
  for (let s: State | null = states.reduce((a, b) => (b.score > a.score ? b : a)); s?.prev; s = s.prev) path.unshift(s);

  const durations = items.map((it, i) => {
    if (it.kind === 'clip' || i === items.length - 1) return it.duration;
    const from = i > 0 ? path[i - 1].t - path[i - 1].fade / 2 : 0;
    return path[i].t - path[i].fade / 2 - from;
  });
  return { durations, cutSeconds: path.map((s) => s.fade), cuts: path.map((s) => ({ t: s.t, beat: s.beat })) };
}

function between(beats: Beat[], from: number, to: number): Beat[] {
  return beats.filter((b) => b.t >= from - 1e-6 && b.t <= to + 1e-6);
}
