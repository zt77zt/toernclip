import type { Beat, SongAnalysis } from './beats';

/**
 * Bringt ein Musikstück auf die Filmlänge:
 * - länger als der Film: wird gekürzt und am Ende ausgeblendet
 * - kürzer: wird wiederholt, mit weicher Überblendung an den Nahtstellen
 * Immer: kurzes Einblenden am Anfang, längeres Ausblenden am Ende.
 */
const SAMPLE_RATE = 48000;
const FADE_IN = 1.0;
const FADE_OUT = 3.0;
const LOOP_XFADE = 2.0;

/** Ein Durchlauf des Lieds: beginnt im Film bei `at` und im Lied bei `from`. */
interface Pass {
  at: number;
  from: number;
}

function passes(songLen: number, startSec: number, filmSec: number): { list: Pass[]; xfade: number } {
  const xfade = Math.min(LOOP_XFADE, songLen / 4);
  const list: Pass[] = [{ at: 0, from: Math.min(Math.max(0, startSec), songLen - xfade) }];
  // jede Wiederholung beginnt wieder am Liedanfang
  for (let at = songLen - list[0].from - xfade; at < filmSec && songLen > xfade; at += songLen - xfade) list.push({ at, from: 0 });
  return { list, xfade };
}

/** Schläge des Lieds in Filmzeit, passend zu fitMusic mit demselben Start (auch über Wiederholungen hinweg). */
export function beatsInFilm(song: SongAnalysis, startSec: number, filmSec: number): Beat[] {
  const { list, xfade } = passes(song.duration, startSec, filmSec);
  return list.flatMap((p, k) => {
    // in der Überblendung gilt ab der Mitte das neue Stück
    const from = k > 0 ? p.at + xfade / 2 : 0;
    const to = k < list.length - 1 ? list[k + 1].at + xfade / 2 : filmSec;
    return song.beats.map((b) => ({ ...b, t: b.t - p.from + p.at })).filter((b) => b.t >= from && b.t < to);
  });
}

/** startSec: ab dieser Stelle im Lied beginnt die Musik. */
export async function fitMusic(file: Blob, durationSec: number, startSec = 0): Promise<AudioBuffer> {
  const data = await file.arrayBuffer();
  const ctx = new OfflineAudioContext(2, 1, SAMPLE_RATE);
  let src: AudioBuffer;
  try {
    src = await ctx.decodeAudioData(data);
  } catch {
    throw new Error('Die Musikdatei kann nicht gelesen werden. MP3, M4A/AAC oder OGG gehen am besten.');
  }

  const len = Math.max(1, Math.round(durationSec * SAMPLE_RATE));
  const off = new OfflineAudioContext(2, len, SAMPLE_RATE);
  const master = off.createGain();
  master.connect(off.destination);
  // Gesamthülle: Einblenden, Ausblenden
  const fo = Math.min(FADE_OUT, durationSec / 3);
  master.gain.setValueAtTime(0, 0);
  master.gain.linearRampToValueAtTime(1, Math.min(FADE_IN, durationSec / 4));
  master.gain.setValueAtTime(1, Math.max(0, durationSec - fo));
  master.gain.linearRampToValueAtTime(0, durationSec);

  const { list, xfade } = passes(src.duration, startSec, durationSec);
  list.forEach((p, k) => {
    const node = off.createBufferSource();
    node.buffer = src;
    const g = off.createGain();
    node.connect(g).connect(master);
    // weiche Naht: jede Wiederholung blendet ein, die vorige blendet aus
    if (k > 0) {
      g.gain.setValueAtTime(0, p.at);
      g.gain.linearRampToValueAtTime(1, p.at + xfade);
    }
    const end = p.at + src.duration - p.from;
    if (end < durationSec) {
      g.gain.setValueAtTime(1, end - xfade);
      g.gain.linearRampToValueAtTime(0, end);
    }
    node.start(p.at, p.from);
  });
  return off.startRendering();
}
