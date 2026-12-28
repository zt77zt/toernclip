/**
 * Aufnahmezeit eines Clips, damit sich Fotos und Clips gemeinsam nach Uhrzeit sortieren lassen.
 * Das Änderungsdatum der Datei zählt bewusst nicht: Beim Kopieren von der Drohne ist es oft die Kopierzeit.
 */

/** Sekunden zwischen 1904 (Zeitrechnung in MP4/MOV) und 1970 */
const MP4_EPOCH = 2082844800;
/** Der mvhd-Eintrag steht ganz vorn im moov-Block. */
const MOOV_HEAD = 4096;

/** Aufnahmezeit in ms (UTC) oder null, wenn die Datei keine enthält */
export async function clipTakenMs(file: File): Promise<number | null> {
  return (await mp4CreationMs(file).catch(() => null)) ?? timeFromName(file.name);
}

/** Zeit aus dem Dateikopf (mvhd, laut Norm UTC; DJI und Android halten sich daran) */
export async function mp4CreationMs(file: Blob): Promise<number | null> {
  let off = 0;
  // Blöcke der obersten Ebene überspringen, ohne die Videodaten zu lesen
  for (let i = 0; i < 64 && off + 8 <= file.size; i++) {
    const v = new DataView(await file.slice(off, off + 16).arrayBuffer());
    let size = v.getUint32(0);
    let head = 8;
    if (size === 1 && v.byteLength >= 16) {
      size = Number(v.getBigUint64(8));
      head = 16;
    } else if (size === 0) size = file.size - off;
    if (size < head) return null;
    if (v.getUint32(4) === 0x6d6f6f76) {
      const end = Math.min(off + size, off + head + MOOV_HEAD);
      return mvhdMs(new DataView(await file.slice(off + head, end).arrayBuffer()));
    }
    off += size;
  }
  return null;
}

function mvhdMs(v: DataView): number | null {
  let o = 0;
  while (o + 20 <= v.byteLength) {
    const size = v.getUint32(o);
    if (v.getUint32(o + 4) === 0x6d766864) {
      const sec = v.getUint8(o + 8) === 1 ? Number(v.getBigUint64(o + 12)) : v.getUint32(o + 12);
      const ms = (sec - MP4_EPOCH) * 1000;
      // nicht gesetzt (0) oder eine Kamera ohne gestellte Uhr
      return ms > Date.UTC(2000, 0, 1) ? ms : null;
    }
    if (size < 8) return null;
    o += size;
  }
  return null;
}

/** „DJI_20261009142305_0420_D.MP4“, „VID_20261009_142305.mp4“ (Ortszeit) oder „PXL_20261009_122305123.mp4“ (UTC) */
export function timeFromName(name: string): number | null {
  const m = /(20\d{2})(\d{2})(\d{2})[_-]?([01]\d|2[0-3])([0-5]\d)([0-5]\d)/.exec(name);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return /^PXL_/i.test(name) ? Date.UTC(y, mo - 1, d, h, mi, s) : new Date(y, mo - 1, d, h, mi, s).getTime();
}
