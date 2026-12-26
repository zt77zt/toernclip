import { ALL_FORMATS, AudioBufferSink, BlobSource, Input, type InputAudioTrack } from 'mediabunny';
import { joinBefore, JOIN, TOERN_FADE, toernStart, type Song, type SongUse } from '../render/daySong';
import type { SongAnalysis } from './beats';
import { advance, CUT_SEC, fadeOutSec, fitMusic, layOut, loopOf, renderPieces, SAMPLE_RATE, type Loop, type Piece } from './music';

export interface DaySound {
  /** fertiger Tagesfilm */
  video: Blob;
  /** Platz im Gesamtfilm in Sekunden */
  start: number;
  end: number;
  /** Lied, mit dem der Tag geschnitten ist */
  song?: SongUse;
}

/** Abschnitt des Gesamtfilms, in dem das Törn-Lied ab pos läuft. */
export interface Stretch {
  a: number;
  b: number;
  pos: number;
}

/** So genau muss eine Stelle auf der Takt-Eins liegen, um im Takt zu wechseln */
const ON_BAR = 0.045;
/** Kleinere Abweichungen sind nicht hörbar: das Lied läuft einfach durch. */
const SAME = 0.01;

/**
 * Ton des Gesamtfilms. null: der Film bleibt stumm.
 *
 * - Das Törn-Lied läuft durch, auch bei Titel, Route und Abspann und an stummen Tagen. Schließt ein Tag nicht an den
 *   vorigen an (z. B. nachträglich geändert), wechselt es am Tageswechsel von Takt-Eins zu Takt-Eins.
 * - Tage mit einem anderen Lied behalten den Ton ihres Tagesfilms, weich überblendet.
 * - Eine eigens gewählte Musik des Gesamtfilms ersetzt das Törn-Lied überall dort, wo kein Tag ein Lied hat.
 */
export async function toernSound(days: DaySound[], toernSong: Song | null, music: Blob | null, filmSec: number): Promise<AudioBuffer | null> {
  const own: (DaySound & { input: Input; track: InputAudioTrack })[] = [];
  const inputs: Input[] = [];
  try {
    const usesToernSong = (d: DaySound) => !!toernSong && d.song?.id === toernSong.id;
    for (const d of days) {
      if (usesToernSong(d)) continue;
      const input = new Input({ source: new BlobSource(d.video), formats: ALL_FORMATS });
      inputs.push(input);
      const track = await input.getPrimaryAudioTrack();
      if (track) own.push({ ...d, input, track });
    }
    const toernDays = days.filter(usesToernSong);

    const layers: AudioBuffer[] = [];
    if (toernSong && (toernDays.length || !music)) {
      const pieces = toernPieces(toernDays, own, toernSong.analysis, !music, filmSec);
      layers.push(await renderPieces(toernSong.file, pieces, filmSec));
    }
    if (music) {
      const m = await fitMusic(music, filmSec);
      duck([m.getChannelData(0), m.getChannelData(1)], [...toernDays, ...own]);
      layers.push(m);
    }
    if (!layers.length && !own.length) return null;

    const out = layers[0] ?? new AudioBuffer({ length: Math.max(1, Math.round(filmSec * SAMPLE_RATE)), numberOfChannels: 2, sampleRate: SAMPLE_RATE });
    const ch = [out.getChannelData(0), out.getChannelData(1)];
    for (const l of layers.slice(1)) {
      ch.forEach((c, k) => {
        const add = l.getChannelData(k);
        for (let i = 0; i < c.length; i++) c[i] += add[i];
      });
    }
    // stückweise lesen, damit nicht alle Lieder zugleich im Speicher liegen
    for (const d of own) {
      if (!(await d.track.canDecode())) throw new Error('Das Lied eines Tagesfilms kann auf diesem Gerät nicht gelesen werden.');
      for await (const { buffer, timestamp } of new AudioBufferSink(d.track).buffers()) {
        mixIn(ch, buffer, d.start, timestamp, d.end - d.start);
      }
    }
    for (const c of ch) for (let i = 0; i < c.length; i++) c[i] = Math.max(-1, Math.min(1, c[i]));
    return out;
  } finally {
    for (const i of inputs) i.dispose();
  }
}

/** Verteilt das Törn-Lied auf den Gesamtfilm. fill: auch die Teile ohne eigenes Lied (Titel, Route, Abspann, stumme Tage). */
export function toernPieces(songDays: DaySound[], ownDays: DaySound[], song: SongAnalysis, fill: boolean, filmSec: number): Piece[] {
  const loop = loopOf(song.duration, song);
  const fixed: Stretch[] = songDays.map((d) => ({ a: d.start, b: d.end, pos: d.song!.start }));
  const all = fill ? fillGaps(fixed, ownDays, song, loop, filmSec) : fixed;
  all.sort((x, y) => x.a - y.a);

  // Anschlüsse: gleiche Stelle → durchlaufen, sonst Wechsel im Takt oder weiche Überblendung
  const tailOf = (s: Stretch) => (s.b < filmSec - 1e-3 ? TOERN_FADE : 0);
  const parts: (Stretch & { lead: number; tail: number })[] = [];
  for (const s of all) {
    const prev = parts[parts.length - 1];
    const next = { ...s, lead: 0, tail: 0 };
    if (prev && prev.b > s.a + 1e-3) {
      const here = advance(loop, prev.pos, s.a - prev.a);
      if (Math.abs(here - s.pos) <= SAME) {
        prev.b = s.b;
        prev.tail = tailOf(s);
        continue;
      }
      const inTime = onBar(song, advance(loop, here, JOIN)) && onBar(song, advance(loop, s.pos, JOIN));
      const x = inTime ? CUT_SEC : TOERN_FADE;
      const shift = inTime ? JOIN : TOERN_FADE;
      prev.b = s.a + shift;
      prev.tail = x;
      Object.assign(next, { a: s.a + shift, pos: advance(loop, s.pos, shift), lead: x });
    } else if (s.a > 0) {
      Object.assign(next, { a: s.a + TOERN_FADE, pos: advance(loop, s.pos, TOERN_FADE), lead: TOERN_FADE });
    }
    next.tail = tailOf(s);
    parts.push(next);
  }
  return parts.flatMap((p) => layOut(loop, p.pos, p.a, p.b, p.lead, p.tail));
}

/** Abschnitte ohne eigenes Lied: das Törn-Lied spielt weiter bzw. führt zum nächsten Tag hin. */
function fillGaps(fixed: Stretch[], ownDays: DaySound[], song: SongAnalysis, loop: Loop, filmSec: number): Stretch[] {
  const busy = [...fixed, ...ownDays.map((d) => ({ a: d.start, b: d.end, pos: null }))].sort((x, y) => x.a - y.a);
  const out: Stretch[] = [];
  let last: Stretch | null = null;
  let from = 0;
  for (const next of [...busy, null]) {
    const end = next ? next.a + TOERN_FADE : filmSec;
    // mehr als die Überblendung zwischen zwei Tagen
    if (end - from > TOERN_FADE + 0.05) {
      const gap: Stretch = { a: from, b: end, pos: 0 };
      if (last) {
        gap.pos = advance(loop, last.pos, from - last.a);
        // nach einem Tag mit anderem Lied auf der nächsten Takt-Eins wieder einsteigen
        if (from > last.b - TOERN_FADE + 0.05) gap.pos = joinBefore(barAfter(song, gap.pos + JOIN));
      } else if (next && next.pos !== null) {
        gap.pos = next.pos - (next.a - from);
        // Tag beginnt zu früh im Lied: so einsteigen, dass der Wechsel trotzdem auf eine Takt-Eins fällt
        const need = next.a + JOIN - from;
        if (gap.pos < 0) gap.pos = Math.max(0, barAfter(song, need) - need);
      } else if (from > 0) gap.pos = toernStart(song);
      out.push(gap);
      last = gap;
    }
    if (!next) break;
    if (next.pos !== null) last = next as Stretch;
    from = next.b - TOERN_FADE;
  }
  return [...fixed, ...out];
}

function barAfter(song: SongAnalysis, t: number): number {
  return song.beats.find((b) => b.bar && b.t >= t - 1e-3)?.t ?? t;
}

function onBar(song: SongAnalysis, t: number): boolean {
  return song.beats.some((b) => b.bar && Math.abs(b.t - t) <= ON_BAR);
}

/** Musik des Gesamtfilms ausblenden, solange ein Tag ein Lied hat. */
function duck(ch: Float32Array[], songs: DaySound[]): void {
  for (let i = 0; i < ch[0].length; i++) {
    const t = i / SAMPLE_RATE;
    let covered = 0;
    for (const s of songs) covered += Math.max(0, Math.min(1, (t - s.start) / TOERN_FADE, (s.end - t) / TOERN_FADE));
    const g = Math.max(0, 1 - covered);
    for (const c of ch) c[i] *= g;
  }
}

function mixIn(ch: Float32Array[], buf: AudioBuffer, start: number, at: number, len: number): void {
  const src = [buf.getChannelData(0), buf.getChannelData(Math.min(1, buf.numberOfChannels - 1))];
  const first = Math.max(0, Math.round((start + at) * SAMPLE_RATE));
  const last = Math.min(ch[0].length, Math.round((start + Math.min(len, at + buf.duration)) * SAMPLE_RATE));
  for (let i = first; i < last; i++) {
    const t = i / SAMPLE_RATE - start;
    const pos = (t - at) * buf.sampleRate;
    const k = Math.max(0, Math.min(buf.length - 1, Math.floor(pos)));
    const n = Math.min(buf.length - 1, k + 1);
    const f = Math.max(0, Math.min(1, pos - k));
    const g = lateFade(t, len);
    for (let c = 0; c < 2; c++) ch[c][i] += (src[c][k] * (1 - f) + src[c][n] * f) * g;
  }
}

/**
 * Der Tagesfilm blendet sein Lied über fadeOutSec aus. Im Gesamtfilm soll das nächste Lied weich anschließen,
 * ohne dass es dazwischen leise wird: hier bleibt es bis zur halben Ausblendung voll und klingt dann doppelt so schnell aus.
 */
function lateFade(t: number, len: number): number {
  const baked = Math.min(1, Math.max(0, (len - t) / fadeOutSec(len)));
  return baked > 0.5 ? 1 / baked : 2;
}
