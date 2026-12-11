import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  type AudioCodec,
  type VideoCodec,
} from 'mediabunny';
import { VIDEO } from '../config';
import type { Scene } from './scene';

export interface ExportProgress {
  /** 0..1 */
  fraction: number;
  frame: number;
  totalFrames: number;
}

export interface ExportResult {
  blob: Blob;
  codec: VideoCodec;
  audioCodec: AudioCodec | null;
  seconds: number;
}

export interface ExportOptions {
  signal?: AbortSignal;
  /** Tonspur (bereits auf Filmlänge gebracht). */
  audio?: AudioBuffer | null;
  /**
   * 'memory': Datei entsteht im Arbeitsspeicher (Tagesfilme).
   * 'disk': Datei wird direkt in den privaten Gerätespeicher der App geschrieben (Gesamtfilm, kann mehrere 100 MB groß werden).
   */
  target?: 'memory' | 'disk';
  bitrate?: number;
}

export class ExportCancelled extends Error {
  constructor() {
    super('Abgebrochen');
  }
}

/** Prüft, ob das Gerät ein passendes Video kodieren kann. H.264 bevorzugt (beste Galerie-Kompatibilität). */
export async function pickCodec(): Promise<VideoCodec | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  return getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], {
    width: VIDEO.width,
    height: VIDEO.height,
    bitrate: VIDEO.bitrate,
  });
}

const DISK_FILE = 'toernfilm-export.mp4';

export async function exportMp4(
  scene: Scene,
  onProgress: (p: ExportProgress) => void,
  opts: ExportOptions = {},
): Promise<ExportResult> {
  const { signal, audio = null, target = 'memory', bitrate = VIDEO.bitrate } = opts;
  const codec = await pickCodec();
  if (!codec) throw new Error('Dieses Gerät kann kein Video kodieren (WebCodecs fehlt).');

  const canvas = document.createElement('canvas');
  canvas.width = VIDEO.width;
  canvas.height = VIDEO.height;
  const ctx = canvas.getContext('2d', { alpha: false })!;

  let fileHandle: FileSystemFileHandle | null = null;
  let out: BufferTarget | StreamTarget;
  if (target === 'disk') {
    const root = await navigator.storage.getDirectory();
    fileHandle = await root.getFileHandle(DISK_FILE, { create: true });
    const writable = await fileHandle.createWritable();
    out = new StreamTarget(writable as unknown as WritableStream, { chunked: true });
  } else {
    out = new BufferTarget();
  }

  const output = new Output({
    // Arbeitsspeicher: moov-Box an den Anfang (sofort abspielbar).
    // Gerätespeicher: moov am Ende, weil die Datei nicht im Speicher umsortiert werden kann.
    format: new Mp4OutputFormat({ fastStart: target === 'disk' ? false : 'in-memory' }),
    target: out,
  });
  const source = new CanvasSource(canvas, {
    codec,
    bitrate,
    keyFrameInterval: VIDEO.keyFrameIntervalSec,
  });
  output.addVideoTrack(source, { frameRate: VIDEO.fps });

  let audioSource: AudioBufferSource | null = null;
  let audioCodec: AudioCodec | null = null;
  if (audio) {
    audioCodec = await getFirstEncodableAudioCodec(['aac', 'opus'], {
      numberOfChannels: audio.numberOfChannels,
      sampleRate: audio.sampleRate,
      bitrate: 192_000,
    });
    if (!audioCodec) throw new Error('Dieses Gerät kann keinen Ton kodieren. Bitte ohne Musik erstellen.');
    audioSource = new AudioBufferSource({ codec: audioCodec, bitrate: 192_000 });
    output.addAudioTrack(audioSource);
  }

  const t0 = performance.now();
  await output.start();

  const totalFrames = Math.round(scene.duration * VIDEO.fps);
  const dt = 1 / VIDEO.fps;
  // Ton in Stücken von 1 s zwischen die Bilder legen, damit der Muxer nicht alles puffern muss
  const audioChunkSec = 1;
  let audioDone = 0;
  const addAudioUntil = async (sec: number) => {
    if (!audio || !audioSource) return;
    while (audioDone < Math.min(sec, audio.duration)) {
      const from = Math.round(audioDone * audio.sampleRate);
      const to = Math.min(audio.length, Math.round((audioDone + audioChunkSec) * audio.sampleRate));
      if (to <= from) break;
      const chunk = new AudioBuffer({ length: to - from, numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate });
      for (let c = 0; c < audio.numberOfChannels; c++) chunk.copyToChannel(audio.getChannelData(c).subarray(from, to), c);
      await audioSource.add(chunk);
      audioDone = to / audio.sampleRate;
    }
  };

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) throw new ExportCancelled();
      const t = i * dt;
      await addAudioUntil(t + audioChunkSec);
      await scene.draw(ctx, t);
      await source.add(t, dt); // wartet bei Rückstau des Encoders
      if (i % 5 === 0 || i === totalFrames - 1) {
        onProgress({ fraction: (i + 1) / totalFrames, frame: i + 1, totalFrames });
        // dem UI-Thread kurz Luft lassen, damit der Fortschritt sichtbar wird
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    await addAudioUntil(Infinity);
    source.close();
    audioSource?.close();
    await output.finalize();
  } catch (err) {
    await output.cancel().catch(() => {});
    throw err;
  }

  let blob: Blob;
  if (fileHandle) {
    const f = await fileHandle.getFile();
    blob = f;
  } else {
    blob = new Blob([(out as BufferTarget).buffer!], { type: 'video/mp4' });
  }
  return { blob, codec, audioCodec, seconds: (performance.now() - t0) / 1000 };
}
