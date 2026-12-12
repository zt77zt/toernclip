import { ALL_FORMATS, BlobSource, CanvasSink, Input, VideoSampleSink, type InputVideoTrack, type VideoSample } from 'mediabunny';
import { FILL_MAX_ASPECT } from '../config';

export interface ClipInfo {
  /** Länge in Sekunden. */
  duration: number;
  /** Anzeigegröße nach Drehung. */
  width: number;
  height: number;
  /** Vorschaubild als data-URL. */
  thumbUrl: string;
}

const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv|3gp)$/i;

export function isVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || (file.type === '' && VIDEO_EXT.test(file.name));
}

async function openTrack(file: Blob, name = file instanceof File ? file.name : 'Video'): Promise<{ input: Input; track: InputVideoTrack }> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) {
    input.dispose();
    throw new Error(`„${name}“ enthält keine Videospur.`);
  }
  if (!(await track.canDecode())) {
    input.dispose();
    throw new Error(`„${name}“ kann auf diesem Gerät nicht dekodiert werden (${track.codec ?? 'unbekannter Codec'}).`);
  }
  return { input, track };
}

/** Liest Länge, Größe und ein Vorschaubild. */
export async function probeClip(file: File): Promise<ClipInfo> {
  const { input, track } = await openTrack(file);
  try {
    const first = await track.getFirstTimestamp();
    const end = await track.computeDuration();
    const duration = Math.max(0, end - first);
    const width = await track.getDisplayWidth();
    const height = await track.getDisplayHeight();

    const sink = new CanvasSink(track, { width: 144, height: 144, fit: 'cover' });
    const wrapped = await sink.getCanvas(first + Math.min(1, duration / 2));
    let thumbUrl = '';
    if (wrapped) {
      const c = Object.assign(document.createElement('canvas'), { width: 144, height: 144 });
      c.getContext('2d')!.drawImage(wrapped.canvas, 0, 0);
      thumbUrl = c.toDataURL('image/jpeg', 0.8);
    }
    return { duration, width, height, thumbUrl };
  } finally {
    input.dispose();
  }
}

/**
 * Liefert Bild für Bild in aufsteigender Zeit. Für den Export reicht das: die Zeit läuft nur vorwärts,
 * es wird nie zurückgesprungen. Bei 60-fps-Clips wird jedes zweite Bild übersprungen.
 */
export interface ClipTrim {
  start: number;
  end: number;
}

export class ClipReader {
  readonly fillsFrame: boolean;
  private iter: AsyncGenerator<VideoSample, void, unknown> | null = null;
  private current: VideoSample | null = null;
  private next: VideoSample | null = null;
  private ended = false;

  private constructor(
    private readonly input: Input,
    private readonly sink: VideoSampleSink,
    private readonly t0: number,
    readonly width: number,
    readonly height: number,
    readonly duration: number,
  ) {
    this.fillsFrame = width / height <= FILL_MAX_ASPECT;
  }

  /** trim: optional von Hand gekürzt, Sekunden ab Clipbeginn (nie automatisch). */
  static async open(file: Blob, trim?: ClipTrim | null): Promise<ClipReader> {
    const { input, track } = await openTrack(file);
    const first = await track.getFirstTimestamp();
    const full = Math.max(0, (await track.computeDuration()) - first);
    const start = trim ? Math.min(Math.max(0, trim.start), full) : 0;
    const end = trim ? Math.min(full, Math.max(start, trim.end)) : full;
    return new ClipReader(
      input,
      new VideoSampleSink(track),
      first + start,
      await track.getDisplayWidth(),
      await track.getDisplayHeight(),
      Math.max(0, end - start),
    );
  }

  /** Bild, das zur Clip-Zeit tau (Sekunden ab Clipbeginn) zu sehen ist. */
  async frameAt(tau: number): Promise<VideoSample | null> {
    const target = this.t0 + tau + 1e-4;
    if (!this.iter) {
      this.iter = this.sink.samples(this.t0);
      this.current = await this.pull();
      this.next = await this.pull();
    }
    while (this.next && this.next.timestamp <= target) {
      this.current?.close();
      this.current = this.next;
      this.next = await this.pull();
    }
    return this.current;
  }

  private async pull(): Promise<VideoSample | null> {
    if (this.ended || !this.iter) return null;
    const r = await this.iter.next();
    if (r.done) {
      this.ended = true;
      return null;
    }
    return r.value;
  }

  async close(): Promise<void> {
    this.current?.close();
    this.next?.close();
    this.current = this.next = null;
    await this.iter?.return(undefined).catch(() => {});
    this.input.dispose();
  }
}
