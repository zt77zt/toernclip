/**
 * Aufnahmen für den Buchtenfilm: Fotos und Clips, die Tomek beim Tagesfilm mit „⚓ Auch in den
 * Buchtenfilm“ freigibt (Fotos mit Crew bleiben so draußen) oder im Steckbrief aus der Galerie
 * hinzufügt. Die App bewahrt die Originale nach dem Tagesfilm nicht auf, darum werden die
 * freigegebenen Aufnahmen beim Speichern des Tages hier abgelegt: Fotos verkleinert (2400 px),
 * Clips ohne Ton und mit ca. 8 Mbit/s (1 MB pro Sekunde statt 4 MB bei der Drohne).
 *
 * Zugeordnet wird über den Tag: „end“ = Bucht am Ende der GPX-Route, „start“ = Ablegeplatz.
 * Sobald „Meine Ankerplätze“ den Platz kennt, wird er fest eingetragen (anchorageId), damit die
 * Aufnahmen auch bleiben, wenn der Tag später gelöscht oder ausgelagert wird.
 */
import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } from 'mediabunny';
import { pickCodec } from '../render/exportMp4';
import type { ClipTrim } from '../media/clip';
import { mediaThumb } from '../media/thumb';
import type { DayFilm } from '../store/db';
import { dayEnd, dayStart, nearest, type Anchorage } from './anchorage';

export type BayRole = 'end' | 'start';

export interface BayShot {
  id: string;
  /** fest zugeordneter Platz (aus dem Steckbrief hinzugefügt oder schon aufgelöst) */
  anchorageId?: string;
  /** Tag, beim dem die Aufnahme freigegeben wurde */
  dayId?: string;
  role?: BayRole;
  kind: 'photo' | 'clip';
  /** Foto als JPEG, Clip als MP4 ohne Ton */
  blob: Blob;
  /** Nur wenn das Verkleinern nicht ging und das Original abgelegt wurde: gewünschter Ausschnitt */
  trim?: ClipTrim;
  /** Clips: Länge in Sekunden (nach dem Kürzen) */
  duration?: number;
  /** Dateiname der Aufnahme (zum Wiedererkennen) */
  name: string;
  caption: string;
  /** kleines Vorschaubild (JPEG-data-URL) */
  thumb: string;
  /** Reihenfolge im Buchtenfilm (aufsteigend) */
  order: number;
  createdAt: number;
}

const PHOTO_EDGE = 2400;
const CLIP_EDGE = 1920;
const CLIP_BITRATE = 8_000_000;
const uid = () => `b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Foto verkleinern (Ausrichtung aus EXIF), als JPEG */
async function compactPhoto(file: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const s = Math.min(1, PHOTO_EDGE / Math.max(bmp.width, bmp.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * s), height: Math.round(bmp.height * s) });
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Foto ließ sich nicht verkleinern'))), 'image/jpeg', 0.9));
  } finally {
    bmp.close();
  }
}

/** Clip ohne Ton, höchstens 1920 px lang, ca. 8 Mbit/s; der von Hand gekürzte Teil wird übernommen. */
export async function compactClip(file: Blob, trim: ClipTrim | undefined, onProgress?: (f: number) => void): Promise<{ blob: Blob; duration: number }> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const vt = await input.getPrimaryVideoTrack();
    if (!vt) throw new Error('Keine Videospur');
    const full = await input.computeDuration();
    const start = trim ? Math.max(0, Math.min(trim.start, full)) : 0;
    const end = trim ? Math.max(start, Math.min(trim.end, full)) : full;
    const w = vt.displayWidth;
    const h = vt.displayHeight;
    const scale = Math.min(1, CLIP_EDGE / Math.max(w, h));
    const bitrateIn = full > 0 ? (file.size * 8) / full : 0;
    const size = scale < 1 ? (w >= h ? { width: Math.round((w * scale) / 2) * 2 } : { height: Math.round((h * scale) / 2) * 2 }) : {};
    const codec = (await pickCodec()) ?? undefined;
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const conv = await Conversion.init({
      input,
      output,
      video: {
        ...size,
        codec,
        bitrate: CLIP_BITRATE,
        allowTransformationMetadata: false,
        forceTranscode: scale < 1 || bitrateIn > CLIP_BITRATE * 1.3,
      },
      audio: { discard: true },
      trim: trim ? { start, end } : undefined,
      showWarnings: false,
    });
    if (!conv.isValid) throw new Error('Clip lässt sich auf diesem Gerät nicht umwandeln');
    if (onProgress) conv.onProgress = (p) => onProgress(p);
    await conv.execute();
    if (!target.buffer) throw new Error('Leerer Clip');
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), duration: end - start };
  } finally {
    input.dispose();
  }
}

/**
 * Eine freigegebene Aufnahme ablegen. Geht das Verkleinern eines Clips nicht, wird das Original
 * mit dem gewünschten Ausschnitt abgelegt (größer, aber nichts geht verloren).
 */
export async function makeBayShot(
  m: { kind: 'photo' | 'clip'; file: File; trim?: ClipTrim; caption: string; duration?: number },
  where: { dayId?: string; role?: BayRole; anchorageId?: string },
  order: number,
  onProgress?: (f: number) => void,
): Promise<BayShot> {
  const base = { id: uid(), ...where, kind: m.kind, name: m.file.name, caption: m.caption.trim(), order, createdAt: Date.now() };
  if (m.kind === 'photo') {
    const blob = await compactPhoto(m.file);
    const thumb = await mediaThumb({ kind: 'photo', file: new File([blob], m.file.name, { type: 'image/jpeg' }) }, 360);
    return { ...base, blob, thumb };
  }
  try {
    const { blob, duration } = await compactClip(m.file, m.trim, onProgress);
    const thumb = await mediaThumb({ kind: 'clip', file: new File([blob], m.file.name, { type: 'video/mp4' }) }, 360);
    return { ...base, blob, duration, thumb };
  } catch (err) {
    console.warn('Clip wird unverändert abgelegt:', err);
    const thumb = await mediaThumb({ kind: 'clip', file: m.file, trim: m.trim }, 360).catch(() => '');
    const full = m.duration ?? 0;
    const duration = m.trim ? Math.max(0, Math.min(full, m.trim.end) - m.trim.start) : full;
    return { ...base, blob: m.file, trim: m.trim, duration, thumb };
  }
}

/** Platz einer Aufnahme: fest eingetragen, sonst über Tag und Rolle (Ende/Anfang der GPX-Route) */
export function placeOfShot(b: BayShot, days: Map<string, DayFilm>, live: Anchorage[]): Anchorage | null {
  if (b.anchorageId) return live.find((a) => a.id === b.anchorageId) ?? null;
  const d = b.dayId ? days.get(b.dayId) : undefined;
  if (!d) return null;
  const p = b.role === 'start' ? dayStart(d) : dayEnd(d);
  return p ? nearest(live, p.lat, p.lon) : null;
}

/** Aufnahmen eines Platzes in Film-Reihenfolge */
export function shotsOf(anchorageId: string, shots: BayShot[]): BayShot[] {
  return shots.filter((b) => b.anchorageId === anchorageId).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

export function shotsSizeMB(list: BayShot[]): number {
  return list.reduce((s, b) => s + b.blob.size, 0) / 1e6;
}
