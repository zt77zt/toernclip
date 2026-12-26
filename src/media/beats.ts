/**
 * Findet die Schläge eines Lieds, komplett auf dem Gerät (keine KI, kein Netz).
 *
 * 1. Anschlagkurve: Wie stark kommt in jedem Moment neuer Klang dazu (Spektralfluss über Frequenzbänder)?
 * 2. Tempo: Welcher Abstand wiederholt sich in dieser Kurve am deutlichsten?
 * 3. Schläge: der Weg durch das Lied, der starke Anschläge trifft und dabei das Tempo hält.
 * 4. Betonung je Schlag: Anschlag, Bass, Takt-Eins und Stellen, an denen das Lied kräftiger wird.
 *
 * Ohne klaren Rhythmus (z. B. ruhiges Klavier) zählen stattdessen die deutlichsten Anschläge.
 */
export interface Beat {
  /** Sekunden im Lied */
  t: number;
  /** Betonung 0..1 */
  strength: number;
  /** Takt-Eins (nur bei klarem Rhythmus) */
  bar?: boolean;
}

export interface SongAnalysis {
  /** Liedlänge in Sekunden */
  duration: number;
  bpm: number;
  /** false: kein klarer Rhythmus, beats enthält dann einzelne kräftige Anschläge */
  rhythmic: boolean;
  beats: Beat[];
  /** Lautstärke 0..1, ein Wert pro halber Sekunde */
  energy: number[];
}

const RATE = 22050;
const WIN = 1024;
const HOP = 256;
const FPS = RATE / HOP;
const BANDS = 26;
const MIN_BPM = 60;
const MAX_BPM = 190;
/** So deutlich muss sich die Anschlagkurve im Schlagabstand wiederholen (0..1), damit das Lied als rhythmisch gilt. */
const RHYTHM_MIN = 0.15;

export async function analyzeSong(file: Blob): Promise<SongAnalysis> {
  const ctx = new OfflineAudioContext(1, 1, RATE);
  let buf: AudioBuffer;
  try {
    buf = await ctx.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error('Die Musikdatei kann nicht gelesen werden. MP3, M4A/AAC oder OGG gehen am besten.');
  }
  const mono = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) mono[i] += d[i] / buf.numberOfChannels;
  }
  const worker = new Worker(new URL('./beats.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<SongAnalysis>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<SongAnalysis>) => resolve(e.data);
      worker.onerror = () => reject(new Error('Das Lied konnte nicht untersucht werden.'));
      worker.postMessage(mono, [mono.buffer]);
    });
  } finally {
    worker.terminate();
  }
}

/** samples: mono, 22050 Hz */
export function analyzeSamples(samples: Float32Array): SongAnalysis {
  const duration = samples.length / RATE;
  const energy = loudness(samples);
  const { full, low } = onsetCurves(samples);
  if (full.length < FPS * 4) return { duration, bpm: 0, rhythmic: false, beats: [], energy };

  const { period, clarity } = findPeriod(full);
  const rhythmic = clarity >= RHYTHM_MIN;
  const picked = rhythmic ? trackBeats(full, period) : onsetPeaks(full);
  const step = rhythmic && picked.length > 1 ? (picked[picked.length - 1] - picked[0]) / (picked.length - 1) : period;
  return { duration, bpm: (60 * FPS) / step, rhythmic, beats: rate(picked, full, low, energy, rhythmic), energy };
}

/** Kräftige Stelle als Liedanfang für einen Film von filmSec Sekunden. */
export function suggestStart(song: SongAnalysis, filmSec: number): number {
  const latest = song.duration - filmSec;
  if (latest <= 0) return 0;
  let best = 0;
  let bestScore = -Infinity;
  for (const b of song.beats) {
    if (b.t > latest) break;
    // laut über die Filmlänge, und der Einstieg selbst liegt auf einem betonten Schlag
    const score = energyBetween(song.energy, b.t, b.t + filmSec) + 0.25 * b.strength;
    if (score > bestScore) {
      bestScore = score;
      best = b.t;
    }
  }
  return best;
}

/** mittlere Lautstärke zwischen zwei Stellen im Lied */
export function energyBetween(energy: number[], from: number, to: number): number {
  const a = Math.max(0, Math.floor(from * 2));
  const b = Math.min(energy.length, Math.max(a + 1, Math.ceil(to * 2)));
  return average(energy.slice(a, b));
}

function loudness(x: Float32Array): number[] {
  const n = RATE / 2;
  const out: number[] = [];
  for (let i = 0; i < x.length; i += n) {
    const end = Math.min(x.length, i + n);
    let s = 0;
    for (let k = i; k < end; k++) s += x[k] * x[k];
    out.push(Math.sqrt(s / (end - i)));
  }
  const max = quantile(out, 0.98) || 1;
  return out.map((v) => Math.min(1, v / max));
}

/** Anschlagkurve gesamt und nur Bass, ein Wert pro HOP. */
function onsetCurves(x: Float32Array): { full: Float32Array; low: Float32Array } {
  const n = Math.max(0, Math.floor((x.length - WIN) / HOP) + 1);
  const full = new Float32Array(n);
  const low = new Float32Array(n);
  const window = Float32Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN));
  // logarithmisch verteilte Bänder von 40 Hz bis 10 kHz, unten mindestens ein FFT-Wert pro Band
  const edges = [2];
  for (let b = 1; b <= BANDS; b++) {
    const hz = 40 * Math.pow(250, b / BANDS);
    edges.push(Math.max(edges[b - 1] + 1, Math.round((hz * WIN) / RATE)));
  }
  const lowBands = edges.filter((e) => (e * RATE) / WIN < 160).length;
  const fft = makeFft(WIN);
  const re = new Float32Array(WIN);
  const im = new Float32Array(WIN);
  let prev = new Float32Array(BANDS);
  let cur = new Float32Array(BANDS);
  for (let f = 0; f < n; f++) {
    for (let i = 0; i < WIN; i++) re[i] = x[f * HOP + i] * window[i];
    im.fill(0);
    fft(re, im);
    let sum = 0;
    let bass = 0;
    for (let b = 0; b < BANDS; b++) {
      let e = 0;
      for (let k = edges[b]; k < edges[b + 1]; k++) e += Math.hypot(re[k], im[k]);
      cur[b] = Math.log1p(10 * e);
      const up = f > 0 ? Math.max(0, cur[b] - prev[b]) : 0;
      sum += up;
      if (b < lowBands) bass += up;
    }
    full[f] = sum;
    low[f] = bass;
    [prev, cur] = [cur, prev];
  }
  return { full, low };
}

/** Schlagabstand in Bildern der Anschlagkurve (Autokorrelation, mittlere Tempi bevorzugt) und wie klar er ist. */
function findPeriod(on: Float32Array): { period: number; clarity: number } {
  const m = average(on);
  const x = on.map((v) => v - m);
  const minLag = Math.floor((60 * FPS) / MAX_BPM);
  const maxLag = Math.ceil((60 * FPS) / MIN_BPM);
  const corr = (lag: number) => {
    let s = 0;
    for (let i = lag; i < x.length; i++) s += x[i] * x[i - lag];
    return s / (x.length - lag);
  };
  let best = minLag;
  let bestV = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const oct = Math.log2((60 * FPS) / lag / 115);
    // ein echter Schlagabstand wiederholt sich auch nach zwei Schlägen
    const v = (corr(lag) + 0.5 * corr(2 * lag)) * Math.exp(-0.5 * oct * oct);
    if (v > bestV) {
      bestV = v;
      best = lag;
    }
  }
  // Feinwert zwischen den Rasterpunkten
  const [a, b, c] = [corr(best - 1), corr(best), corr(best + 1)];
  const d = a - 2 * b + c;
  const period = d < 0 ? best + Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : best;
  const own = corr(0);
  return { period, clarity: own > 0 ? Math.max(b, corr(Math.round(2 * period))) / own : 0 };
}

/** Dynamische Programmierung: beste Schlagfolge aus Anschlagstärke und gleichmäßigem Abstand. */
function trackBeats(on: Float32Array, period: number): number[] {
  const n = on.length;
  const sd = Math.sqrt(average(on.map((v) => v * v))) || 1;
  const score = new Float32Array(n);
  const from = new Int32Array(n).fill(-1);
  const lo = Math.round(period * 0.6);
  const hi = Math.round(period * 1.6);
  const cost = new Float32Array(hi + 1);
  for (let d = lo; d <= hi; d++) cost[d] = -100 * Math.log(d / period) ** 2;
  for (let i = 0; i < n; i++) {
    let best = 0;
    for (let d = lo; d <= hi && d <= i; d++) {
      const v = score[i - d] + cost[d];
      if (v > best) {
        best = v;
        from[i] = i - d;
      }
    }
    score[i] = best + on[i] / sd;
  }
  let end = n - 1;
  for (let i = Math.max(0, n - Math.round(period * 1.5)); i < n; i++) if (score[i] > score[end]) end = i;
  const out: number[] = [];
  for (let i = end; i >= 0; i = from[i]) out.push(i);
  return out.reverse();
}

/** Einzelne deutliche Anschläge, mindestens eine Drittelsekunde auseinander. */
function onsetPeaks(on: Float32Array): number[] {
  const floor = average(on) * 1.5;
  const gap = Math.round(FPS / 3);
  const out: number[] = [];
  for (let i = 1; i < on.length - 1; i++) {
    if (on[i] < floor || on[i] < on[i - 1] || on[i] < on[i + 1]) continue;
    const last = out[out.length - 1];
    if (last !== undefined && i - last < gap) {
      if (on[i] > on[last]) out[out.length - 1] = i;
    } else out.push(i);
  }
  return out;
}

function rate(frames: number[], full: Float32Array, low: Float32Array, energy: number[], rhythmic: boolean): Beat[] {
  const norm = (c: Float32Array) => {
    const v = frames.map((f) => peakAt(c, f));
    const top = quantile(v, 0.95) || 1;
    return v.map((q) => Math.min(1, q / top));
  };
  const hit = norm(full);
  const bass = norm(low);
  const raw = hit.map((h, i) => 0.6 * h + 0.4 * bass[i]);
  const bar = rhythmic ? barPositions(raw) : [];
  return frames.map((f, i) => {
    // ein Anschlag zeigt sich in der Kurve ein HOP, bevor er die Fenstermitte erreicht
    const t = ((f + 1) * HOP + WIN / 2) / RATE;
    // Takt-Eins und Steigerungen heben einen hörbaren Schlag an, ersetzen ihn aber nicht
    const lift = Math.max(0, energyBetween(energy, t, t + 2) - energyBetween(energy, t - 2, t));
    return { t, strength: Math.min(1, raw[i] * (0.75 + (bar[i] ? 0.15 : 0) + Math.min(0.35, lift))), ...(bar[i] && { bar: true }) };
  });
}

/** Takt-Eins im 4/4-Takt, abschnittsweise bestimmt, damit eine Unterbrechung nicht das ganze Lied verschiebt. */
function barPositions(raw: number[]): boolean[] {
  return raw.map((_, i) => {
    const sums = [0, 0, 0, 0];
    const counts = [0, 0, 0, 0];
    for (let k = Math.max(0, i - 16); k <= Math.min(raw.length - 1, i + 16); k++) {
      sums[k % 4] += raw[k];
      counts[k % 4]++;
    }
    const means = sums.map((s, q) => s / Math.max(1, counts[q]));
    return means.indexOf(Math.max(...means)) === i % 4;
  });
}

function peakAt(c: Float32Array, f: number): number {
  let m = 0;
  for (let i = Math.max(0, f - 2); i <= Math.min(c.length - 1, f + 2); i++) m = Math.max(m, c[i]);
  return m;
}

function average(v: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i];
  return v.length ? s / v.length : 0;
}

function quantile(v: number[], q: number): number {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
}

/** FFT an Ort und Stelle, n = Zweierpotenz. */
function makeFft(n: number): (re: Float32Array, im: Float32Array) => void {
  const cos = Float32Array.from({ length: n / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / n));
  const sin = Float32Array.from({ length: n / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / n));
  const bits = Math.log2(n);
  const rev = Uint16Array.from({ length: n }, (_, i) => {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    return r;
  });
  return (re, im) => {
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
    }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2;
      const step = n / size;
      for (let s = 0; s < n; s += size) {
        for (let k = 0; k < half; k++) {
          const wr = cos[k * step];
          const wi = sin[k * step];
          const p = s + k;
          const q = p + half;
          const tr = re[q] * wr - im[q] * wi;
          const ti = re[q] * wi + im[q] * wr;
          re[q] = re[p] - tr;
          im[q] = im[p] - ti;
          re[p] += tr;
          im[p] += ti;
        }
      }
    }
  };
}
