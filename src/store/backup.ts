/**
 * Sicherung eines Törns als ZIP-Datei (ohne Kompression, MP4 lässt sich nicht weiter packen).
 * Inhalt: toernclip.json (Törn und Tage mit Route) und videos/<datum>.mp4.
 * Die ZIP-Datei lässt sich auch am PC öffnen, die Videos sind normale MP4s.
 *
 * Die Videos werden nie ganz in den Arbeitsspeicher geladen: die ZIP-Datei ist ein Blob aus Teilen,
 * die auf die gespeicherten Blobs verweisen, und beim Laden werden Ausschnitte (slice) der Datei gespeichert.
 */
import { bayShotsOfToern, getSong, putSong, listAnchorages, listBayShots, listDays, putAnchorage, putBayShot, putToern, saveDay, updateDay, getToern, type DayFilm, type Toern } from './db';
import { dayEnd, dayStart, nearest, type Anchorage } from '../anchor/anchorage';
import type { Song } from '../render/daySong';
import type { BayShot } from '../anchor/bayShots';

const MANIFEST = 'toernclip.json';
const FORMAT = 'toernclip-backup';
const VERSION = 1;
const ZIP32_MAX = 0xffffffff;

interface ManifestDay extends Omit<DayFilm, 'video' | 'id' | 'toernId'> {
  file: string;
}
interface Manifest {
  format: typeof FORMAT;
  version: number;
  createdAt: number;
  toern: Toern;
  days: ManifestDay[];
  /** Meine Ankerplätze (alle, törnübergreifend; beim Laden gewinnt der neuere Stand) */
  anchorages?: Anchorage[];
  /** Aufnahmen für den Buchtenfilm (Dateien unter buchten/) */
  bayShots?: ManifestShot[];
  /** Lied des Törns (Datei unter musik/) */
  song?: Omit<Song, 'file'> & { path: string };
}
interface ManifestShot extends Omit<BayShot, 'blob'> {
  file: string;
  /** Datum des Tages (die Kennung des Tages ändert sich beim Laden) */
  dayDate?: string;
}

/** Plätze, die ein Törn besucht hat (Anfang und Ende jeder Route) */
function visitedPlaces(days: DayFilm[], places: Anchorage[]): Set<string> {
  const live = places.filter((p) => !p.removed);
  const out = new Set<string>();
  for (const d of days) {
    for (const pt of [dayStart(d), dayEnd(d)]) {
      const a = pt ? nearest(live, pt.lat, pt.lon) : null;
      if (a) out.add(a.id);
    }
  }
  return out;
}

// ---- CRC-32 ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crcUpdate(crc: number, buf: Uint8Array): number {
  let c = crc;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return c;
}

async function crc32(blob: Blob, onBytes: (n: number) => void): Promise<number> {
  let c = 0xffffffff;
  const reader = blob.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    c = crcUpdate(c, value);
    onBytes(value.length);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(ms: number): { time: number; date: number } {
  const d = new Date(ms);
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export function safeName(s: string): string {
  return (
    s
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'toern'
  );
}

/** Erstellt die Sicherungsdatei eines Törns. onProgress bekommt 0..1. */
export async function exportToern(toern: Toern, onProgress: (f: number) => void): Promise<File> {
  const days = await listDays(toern.id);
  const manifest: Manifest = {
    format: FORMAT,
    version: VERSION,
    createdAt: Date.now(),
    toern,
    // ausgelagerte Filme haben kein Video mehr: nur ihre Angaben kommen in die Sicherung
    days: days.map(({ video: _v, id: _i, toernId: _t, ...rest }, i) => ({ ...rest, file: rest.archived ? '' : `videos/${rest.date || 'tag'}-${i + 1}.mp4` })),
    anchorages: await listAnchorages().catch(() => []),
  };
  const shots = await bayShotsOfToern(days, visitedPlaces(days, manifest.anchorages ?? [])).catch(() => [] as BayShot[]);
  manifest.bayShots = shots.map(({ blob: _b, ...rest }) => ({
    ...rest,
    file: `buchten/${rest.id}.${rest.kind === 'photo' ? 'jpg' : 'mp4'}`,
    dayDate: days.find((d) => d.id === rest.dayId)?.date,
  }));
  const song = await getSong(`toern:${toern.id}`).catch(() => null);
  if (song) {
    const { file: _s, ...rest } = song;
    manifest.song = { ...rest, path: `musik/${song.name.replace(/[\\/]/g, '-')}` };
  }
  const entries: { name: string; data: Blob; mtime: number }[] = [
    { name: MANIFEST, data: new Blob([JSON.stringify(manifest, null, 1)], { type: 'application/json' }), mtime: Date.now() },
    ...days.flatMap((d, i) => (manifest.days[i].file ? [{ name: manifest.days[i].file, data: d.video, mtime: d.createdAt }] : [])),
    ...shots.map((b, i) => ({ name: manifest.bayShots![i].file, data: b.blob, mtime: b.createdAt })),
    ...(song && manifest.song ? [{ name: manifest.song.path, data: song.file, mtime: song.updatedAt }] : []),
  ];
  const total = entries.reduce((n, e) => n + e.data.size, 0);
  if (total > ZIP32_MAX - 1e7) throw new Error('Der Törn ist größer als 4 GB und kann nicht in einer Datei gesichert werden.');

  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  let done = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const crc = await crc32(e.data, (n) => onProgress(((done += n) / Math.max(1, total)) * 0.99));
    const { time, date } = dosDateTime(e.mtime);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // Version zum Entpacken
    local.setUint16(6, 0x0800, true); // UTF-8-Namen
    local.setUint16(8, 0, true); // ohne Kompression
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, e.data.size, true);
    local.setUint32(22, e.data.size, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(local.buffer, name, e.data);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, e.data.size, true);
    cd.setUint32(24, e.data.size, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    const rec = new Uint8Array(46 + name.length);
    rec.set(new Uint8Array(cd.buffer), 0);
    rec.set(name, 46);
    central.push(rec);
    offset += 30 + name.length + e.data.size;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  parts.push(...central, end.buffer);
  onProgress(1);
  const stamp = new Date().toISOString().slice(0, 10);
  return new File(parts, `toernclip-sicherung-${safeName(toern.name)}-${stamp}.zip`, { type: 'application/zip' });
}

interface ZipEntry {
  name: string;
  start: number;
  size: number;
}

async function readZip(file: Blob): Promise<Map<string, ZipEntry>> {
  const tailLen = Math.min(file.size, 22 + 0xffff);
  const tail = new DataView(await file.slice(file.size - tailLen).arrayBuffer());
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Keine gültige Sicherungsdatei (kein ZIP).');
  const count = tail.getUint16(eocd + 10, true);
  const cdSize = tail.getUint32(eocd + 12, true);
  const cdOffset = tail.getUint32(eocd + 16, true);
  const cd = new DataView(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const out = new Map<string, ZipEntry>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (cd.getUint32(p, true) !== 0x02014b50) throw new Error('Sicherungsdatei ist beschädigt.');
    const method = cd.getUint16(p + 10, true);
    const size = cd.getUint32(p + 20, true);
    const nameLen = cd.getUint16(p + 28, true);
    const extraLen = cd.getUint16(p + 30, true);
    const commentLen = cd.getUint16(p + 32, true);
    const localOffset = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (method !== 0) continue; // nur unkomprimierte Einträge (so schreibt Törnclip)
    const lh = new DataView(await file.slice(localOffset, localOffset + 30).arrayBuffer());
    if (lh.getUint32(0, true) !== 0x04034b50) throw new Error('Sicherungsdatei ist beschädigt.');
    const start = localOffset + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    out.set(name, { name, start, size });
  }
  return out;
}

/**
 * Lädt eine Sicherung. Gibt es den Törn schon (gleiche Kennung), kommen die Tage dazu,
 * ein Tag mit gleichem Datum wird ersetzt. Sonst wird der Törn neu angelegt.
 */
export async function importToern(file: File, onProgress: (f: number) => void): Promise<{ toern: Toern; days: number; merged: boolean }> {
  const zip = await readZip(file);
  const m = zip.get(MANIFEST);
  if (!m) throw new Error('Das ist keine Törnclip-Sicherung.');
  const manifest = JSON.parse(await file.slice(m.start, m.start + m.size).text()) as Manifest;
  if (manifest.format !== FORMAT || !manifest.toern?.id) throw new Error('Das ist keine Törnclip-Sicherung.');
  if (manifest.version > VERSION) throw new Error('Die Sicherung stammt aus einer neueren App-Version. Bitte die App neu laden.');

  const existing = await getToern(manifest.toern.id);
  const toern = existing ?? manifest.toern;
  if (!existing) await putToern(toern);
  let n = 0;
  const have = existing ? await listDays(toern.id) : [];
  for (const d of manifest.days) {
    const { file: _f, createdAt: _c, archived: _a, ...rest } = d;
    const old = have.find((x) => x.date === d.date);
    const e = d.file ? zip.get(d.file) : undefined;
    if (d.file && !e) throw new Error(`Video fehlt in der Sicherung: ${d.file}`);
    if (!e) {
      // Tag ohne Video (war beim Sichern ausgelagert): vorhandenen Tag behalten, sonst nur die Angaben übernehmen
      if (!old) await saveDay({ ...rest, toernId: toern.id, video: new Blob([], { type: 'video/mp4' }), archived: true });
    } else {
      const video = file.slice(e.start, e.start + e.size, 'video/mp4');
      // Film war ausgelagert: nur das Video zurückholen, neuere Angaben (Logbuch usw.) in der App behalten
      if (old?.archived) await updateDay({ ...old, video, archived: false });
      else await saveDay({ ...rest, toernId: toern.id, video });
    }
    onProgress(++n / Math.max(1, manifest.days.length));
  }
  if (Array.isArray(manifest.anchorages)) {
    const have = new Map((await listAnchorages()).map((a) => [a.id, a]));
    for (const a of manifest.anchorages) {
      const h = have.get(a.id);
      if (!h || (a.updatedAt ?? 0) > (h.updatedAt ?? 0)) await putAnchorage(a);
    }
  }
  if (Array.isArray(manifest.bayShots) && manifest.bayShots.length) {
    const have = new Set((await listBayShots()).map((b) => b.id));
    const dayIds = new Map((await listDays(toern.id)).map((d) => [d.date, d.id]));
    for (const ms of manifest.bayShots) {
      if (have.has(ms.id)) continue;
      const e = zip.get(ms.file);
      if (!e) continue;
      const { file: _f, dayDate, ...rest } = ms;
      const blob = file.slice(e.start, e.start + e.size, ms.kind === 'photo' ? 'image/jpeg' : 'video/mp4');
      await putBayShot({ ...rest, dayId: (dayDate && dayIds.get(dayDate)) || rest.dayId, blob });
    }
  }
  // ein schon vorhandenes Lied des Törns bleibt
  const songEntry = manifest.song && zip.get(manifest.song.path);
  if (manifest.song && songEntry && !(await getSong(`toern:${toern.id}`))) {
    const { path: _p, ...rest } = manifest.song;
    await putSong({ ...rest, key: `toern:${toern.id}`, file: file.slice(songEntry.start, songEntry.start + songEntry.size) });
  }
  return { toern, days: n, merged: Boolean(existing) };
}
