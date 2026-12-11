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

export async function fitMusic(file: Blob, durationSec: number): Promise<AudioBuffer> {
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

  const songLen = src.duration;
  const xfade = Math.min(LOOP_XFADE, songLen / 4);
  const step = songLen - xfade; // Abstand der Wiederholungen
  for (let start = 0, k = 0; start < durationSec; start += step, k++) {
    const node = off.createBufferSource();
    node.buffer = src;
    const g = off.createGain();
    node.connect(g).connect(master);
    // weiche Naht: jede Wiederholung blendet ein, die vorige blendet aus
    if (k > 0) {
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(1, start + xfade);
    }
    const end = start + songLen;
    if (end < durationSec) {
      g.gain.setValueAtTime(1, end - xfade);
      g.gain.linearRampToValueAtTime(0, end);
    }
    node.start(start);
    if (step <= 0) break;
  }
  return off.startRendering();
}
