import { suggestStart, type Beat, type SongAnalysis } from '../media/beats';
import { advance, beatsInFilm, loopOf } from '../media/music';
import { VIDEO } from '../config';
import { planToBeats, type BeatPlan } from './beatPlan';
import type { TimelineItem } from './timeline';

/** Lied auf dem Gerät: für einen ganzen Törn oder als Ausnahme für einen Tag. */
export interface Song {
  /** „toern:<Kennung>“, „toern:new“ (Törn noch nicht angelegt) oder „day:<JJJJ-MM-TT>“ */
  key: string;
  id: string;
  name: string;
  file: Blob;
  analysis: SongAnalysis;
  /** Startstelle im Lied in Sekunden (beim Törn: für den ersten Tag), null: die App schlägt eine vor */
  start: number | null;
  updatedAt: number;
}

/** Welche Stelle des Lieds in einem Tagesfilm läuft, gespeichert mit dem Tag. */
export interface SongUse {
  id: string;
  start: number;
}

/** Überblendung zwischen zwei Teilen des Gesamtfilms */
export const TOERN_FADE = 0.8;
/** Mitte dieser Überblendung: dort wechselt das Törn-Lied von einem Tag zum nächsten. */
export const JOIN = TOERN_FADE / 2;
/** So viel länger darf das Schlussbild höchstens stehen, damit der Tag auf einer Takt-Eins endet. */
const MAX_HOLD = 3;

export interface SongPlan extends BeatPlan {
  /** Startstelle im Lied */
  start: number;
  /** ungefähre Filmlänge */
  filmSec: number;
}

/** Legt die Schnitte des Tagesfilms auf die Schläge des Lieds. continueAt: hier hat der vorige Tag des Törns aufgehört. */
export function planSong(song: Pick<Song, 'key' | 'analysis' | 'start'>, items: TimelineItem[], wanted: number[], continueAt: number | null): SongPlan {
  const a = song.analysis;
  const filmSec = items.reduce((s, it) => s + (it.range ? (it.range.min + it.range.max) / 2 : it.duration), 0);
  const longest = items.reduce((s, it) => s + (it.range?.max ?? it.duration), 0);
  const forToern = isToernSong(song);
  const start = forToern ? (continueAt ?? song.start ?? toernStart(a)) : (song.start ?? suggestStart(a, filmSec));
  const beats = beatsInFilm(a, start, longest + 2 * MAX_HOLD);
  const plan = planToBeats(items, wanted, beats);
  // ein Clip am Schluss wird nicht verlängert
  if (forToern && items[items.length - 1]?.kind === 'still') holdToBar(plan, beats);
  return { ...plan, start, filmSec };
}

export function isToernSong(song: Pick<Song, 'key'>): boolean {
  return song.key.startsWith('toern:');
}

/** Hier geht das Törn-Lied am nächsten Tag weiter. */
export function continueAfter(a: SongAnalysis, use: SongUse, filmSec: number): number {
  return advance(loopOf(a.duration, a), use.start, filmSec - TOERN_FADE);
}

/**
 * Anfang des ersten Tages: etwas ins Lied hinein, damit im Gesamtfilm davor noch Titel und Route
 * mit dem Liedanfang laufen können.
 */
export function toernStart(a: SongAnalysis): number {
  const earliest = Math.min(24, a.duration * 0.15);
  return joinBefore(a.beats.find((b) => b.bar && b.t >= earliest)?.t ?? JOIN);
}

/** Startstelle, bei der die Takt-Eins bar genau auf den Tageswechsel fällt */
export function joinBefore(bar: number): number {
  return Math.max(0, bar - JOIN);
}

/** Schlussbild so lange stehen lassen, dass der Tageswechsel auf eine Takt-Eins fällt. Dann passt jeder Tag im Takt an jeden anderen. */
function holdToBar(plan: BeatPlan, beats: Beat[]): void {
  const last = plan.durations.length - 1;
  const lastCut = plan.cuts[last - 1];
  const lead = lastCut ? lastCut.t - plan.cutSeconds[last - 1] / 2 : 0;
  const total = lead + plan.durations[last];
  const after = beats.filter((b) => b.t >= total - JOIN && b.t <= total - JOIN + MAX_HOLD);
  const goal = after.find((b) => b.bar) ?? after[0];
  // auf ganze Bilder runden, damit Film und Lied gleich lang sind
  if (goal) plan.durations[last] = Math.round((goal.t + JOIN) * VIDEO.fps) / VIDEO.fps - lead;
}
