/**
 * Bringt ein Lied auf die Filmlänge:
 * - länger als der Film: wird gekürzt und am Ende ausgeblendet
 * - kürzer: wird wiederholt, bei klarem Rhythmus genau im Takt, sonst mit weicher Überblendung
 * Immer: kurzes Einblenden am Anfang, längeres Ausblenden am Ende.
 */
import { energyBetween, type Beat, type SongAnalysis } from './beats';

export const SAMPLE_RATE = 48000;
const FADE_IN = 1.0;
const FADE_OUT = 3.0;
/** Naht im Takt: kurz vor der Takt-Eins, damit deren Anschlag schon ganz vom neuen Stück kommt */
export const CUT_SEC = 0.04;
const LOOP_XFADE = 2.0;

/** Länge der Ausblendung am Filmende */
export function fadeOutSec(filmSec: number): number {
  return Math.min(FADE_OUT, filmSec / 3);
}

/** So wird das Lied wiederholt: bei `to` geht es bei `from` weiter. Die Überblendung endet genau an der Naht. */
export interface Loop {
  from: number;
  to: number;
  xfade: number;
}

export function loopOf(duration: number, song: SongAnalysis | null = null): Loop {
  if (song?.rhythmic) {
    // leises Vor- und Nachspiel nicht mitten im Film wiederholen
    const bars = song.beats.filter((b) => b.bar);
    const from = bars.find((b) => b.t >= CUT_SEC && energyBetween(song.energy, b.t, b.t + 2) >= 0.25);
    const to = bars.filter((b) => b.t <= duration - 0.5 && energyBetween(song.energy, b.t - 2, b.t) >= 0.4).pop();
    if (from && to && to.t - from.t >= 8) return { from: from.t, to: to.t, xfade: CUT_SEC };
  }
  const xfade = Math.min(LOOP_XFADE, duration / 4);
  return { from: xfade, to: duration, xfade };
}

/** Stelle im Lied nach sec Sekunden, wenn bei pos begonnen wird (über Wiederholungen hinweg). */
export function advance(loop: Loop, pos: number, sec: number): number {
  const p = pos + sec;
  return p < loop.to ? p : loop.from + ((p - loop.to) % (loop.to - loop.from));
}

/** Ausschnitt des Lieds: ab `at` im Film läuft `len` Sekunden lang das Lied ab `from`. */
export interface Piece {
  at: number;
  from: number;
  len: number;
  /** Einblendung, endet bei at */
  lead: number;
  /** Ausblendung, endet bei at + len */
  tail: number;
}

/** Lied ab pos in den Filmabschnitt [at, end) legen, wenn nötig mit Wiederholungen. */
export function layOut(loop: Loop, pos: number, at: number, end: number, lead = 0, tail = 0): Piece[] {
  const out: Piece[] = [];
  let from = advance(loop, pos, 0);
  for (let t = at; end - t > 1e-6; ) {
    const len = Math.min(loop.to - from, end - t);
    out.push({ at: t, from, len, lead: loop.xfade, tail: loop.xfade });
    t += len;
    from = loop.from;
  }
  if (out.length) {
    out[0].lead = lead;
    out[out.length - 1].tail = tail;
  }
  return out;
}

/** Schläge des Lieds in Filmzeit, wenn der Film bei startSec im Lied beginnt. */
export function beatsInFilm(song: SongAnalysis, startSec: number, filmSec: number): Beat[] {
  return layOut(loopOf(song.duration, song), startSec, 0, filmSec).flatMap((p) =>
    song.beats.filter((b) => b.t >= p.from - 1e-6 && b.t < p.from + p.len - 1e-6).map((b) => ({ ...b, t: b.t - p.from + p.at })),
  );
}

async function decode(file: Blob): Promise<AudioBuffer> {
  try {
    return await new OfflineAudioContext(2, 1, SAMPLE_RATE).decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error('Die Musikdatei kann nicht gelesen werden. MP3, M4A/AAC oder OGG gehen am besten.');
  }
}

/** Lied ab startSec auf Filmlänge bringen. song: gefundene Schläge, damit Wiederholungen im Takt bleiben. */
export async function fitMusic(file: Blob, durationSec: number, startSec = 0, song: SongAnalysis | null = null): Promise<AudioBuffer> {
  const src = await decode(file);
  return render(src, layOut(loopOf(src.duration, song), startSec, 0, durationSec), durationSec);
}

/** Einzelne Ausschnitte eines Lieds auf den Film verteilen. */
export async function renderPieces(file: Blob, pieces: Piece[], durationSec: number): Promise<AudioBuffer> {
  return render(await decode(file), pieces, durationSec);
}

function render(src: AudioBuffer, pieces: Piece[], durationSec: number): Promise<AudioBuffer> {
  const off = new OfflineAudioContext(2, Math.max(1, Math.round(durationSec * SAMPLE_RATE)), SAMPLE_RATE);
  const master = off.createGain();
  master.connect(off.destination);
  // Gesamthülle: Einblenden, Ausblenden
  master.gain.setValueAtTime(0, 0);
  master.gain.linearRampToValueAtTime(1, Math.min(FADE_IN, durationSec / 4));
  master.gain.setValueAtTime(1, Math.max(0, durationSec - fadeOutSec(durationSec)));
  master.gain.linearRampToValueAtTime(0, durationSec);

  for (const p of pieces) {
    const node = off.createBufferSource();
    node.buffer = src;
    const g = off.createGain();
    node.connect(g).connect(master);
    // nicht vor Film- oder Liedanfang beginnen
    const lead = Math.max(0, Math.min(p.lead, p.at, p.from));
    if (lead > 0) {
      g.gain.setValueAtTime(0, p.at - lead);
      g.gain.linearRampToValueAtTime(1, p.at);
    }
    const end = p.at + p.len;
    if (p.tail > 0) {
      g.gain.setValueAtTime(1, Math.max(p.at, end - p.tail));
      g.gain.linearRampToValueAtTime(0, end);
    }
    node.start(p.at - lead, p.from - lead, p.len + lead);
  }
  return off.startRendering();
}
