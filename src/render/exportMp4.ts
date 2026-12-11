import {
  BufferTarget,
  CanvasSource,
  getFirstEncodableVideoCodec,
  Mp4OutputFormat,
  Output,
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
  seconds: number;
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

export async function exportMp4(
  scene: Scene,
  onProgress: (p: ExportProgress) => void,
  signal?: AbortSignal,
): Promise<ExportResult> {
  const codec = await pickCodec();
  if (!codec) throw new Error('Dieses Gerät kann kein Video kodieren (WebCodecs fehlt).');

  const canvas = document.createElement('canvas');
  canvas.width = VIDEO.width;
  canvas.height = VIDEO.height;
  const ctx = canvas.getContext('2d', { alpha: false })!;

  const output = new Output({
    // 'in-memory': moov-Box am Anfang, damit Galerie und Messenger das Video sofort abspielen.
    format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target: new BufferTarget(),
  });
  const source = new CanvasSource(canvas, {
    codec,
    bitrate: VIDEO.bitrate,
    keyFrameInterval: VIDEO.keyFrameIntervalSec,
  });
  output.addVideoTrack(source, { frameRate: VIDEO.fps });

  const t0 = performance.now();
  await output.start();

  const totalFrames = Math.round(scene.duration * VIDEO.fps);
  const dt = 1 / VIDEO.fps;
  try {
    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) throw new ExportCancelled();
      const t = i * dt;
      await scene.draw(ctx, t);
      await source.add(t, dt); // wartet bei Rückstau des Encoders
      if (i % 5 === 0 || i === totalFrames - 1) {
        onProgress({ fraction: (i + 1) / totalFrames, frame: i + 1, totalFrames });
        // dem UI-Thread kurz Luft lassen, damit der Fortschritt sichtbar wird
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    source.close();
    await output.finalize();
  } catch (err) {
    await output.cancel().catch(() => {});
    throw err;
  }

  const buffer = (output.target as BufferTarget).buffer!;
  return {
    blob: new Blob([buffer], { type: 'video/mp4' }),
    codec,
    seconds: (performance.now() - t0) / 1000,
  };
}
