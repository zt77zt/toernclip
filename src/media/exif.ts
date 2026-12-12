/**
 * Liest aus einem JPEG die Aufnahmezeit und – falls vorhanden – die GPS-Position (EXIF).
 * Klein und ohne Abhängigkeiten. Liest nur die ersten 256 KB der Datei.
 *
 * Hinweis: Die Android-Fotoauswahl entfernt die GPS-Daten meist (Datenschutz). Die Aufnahmezeit
 * bleibt erhalten, darum wird das Foto dann über die Uhrzeit auf die GPX-Spur gelegt.
 */
export interface PhotoMeta {
  /** Aufnahmezeit in ms (UTC) oder null */
  timeMs: number | null;
  /** true, wenn die Zeitzone in der Datei stand (OffsetTimeOriginal) */
  timeHasZone: boolean;
  lat: number | null;
  lon: number | null;
}

export async function readPhotoMeta(file: Blob): Promise<PhotoMeta> {
  const none: PhotoMeta = { timeMs: null, timeHasZone: false, lat: null, lon: null };
  try {
    const buf = await file.slice(0, 256 * 1024).arrayBuffer();
    return parseJpegExif(new DataView(buf)) ?? none;
  } catch {
    return none;
  }
}

export function parseJpegExif(v: DataView): PhotoMeta | null {
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null;
  let off = 2;
  while (off + 4 <= v.byteLength) {
    const marker = v.getUint16(off);
    if ((marker & 0xff00) !== 0xff00) return null;
    const len = v.getUint16(off + 2);
    if (marker === 0xffe1 && off + 10 <= v.byteLength && v.getUint32(off + 4) === 0x45786966) {
      return parseTiff(v, off + 10, Math.min(v.byteLength, off + 2 + len));
    }
    if (marker === 0xffda) return null; // Bilddaten beginnen, kein EXIF gefunden
    off += 2 + len;
  }
  return null;
}

function parseTiff(v: DataView, tiff: number, end: number): PhotoMeta | null {
  const le = v.getUint16(tiff) === 0x4949;
  const u16 = (o: number) => v.getUint16(o, le);
  const u32 = (o: number) => v.getUint32(o, le);
  const inRange = (o: number, n: number) => o >= tiff && o + n <= end;

  type Entry = { tag: number; type: number; count: number; valOff: number };
  const readIfd = (rel: number): Entry[] => {
    const o = tiff + rel;
    if (!inRange(o, 2)) return [];
    const n = u16(o);
    const out: Entry[] = [];
    for (let i = 0; i < n; i++) {
      const e = o + 2 + i * 12;
      if (!inRange(e, 12)) break;
      const type = u16(e + 2);
      const count = u32(e + 4);
      const size = ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 } as Record<number, number>)[type] ?? 1;
      const valOff = size * count <= 4 ? e + 8 : tiff + u32(e + 8);
      out.push({ tag: u16(e), type, count, valOff });
    }
    return out;
  };
  const ascii = (e: Entry | undefined): string => {
    if (!e || !inRange(e.valOff, e.count)) return '';
    let s = '';
    for (let i = 0; i < e.count; i++) {
      const c = v.getUint8(e.valOff + i);
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s.trim();
  };
  const rationals = (e: Entry | undefined): number[] => {
    if (!e || e.type !== 5 || !inRange(e.valOff, e.count * 8)) return [];
    const r: number[] = [];
    for (let i = 0; i < e.count; i++) {
      const d = u32(e.valOff + i * 8 + 4);
      r.push(d ? u32(e.valOff + i * 8) / d : 0);
    }
    return r;
  };

  if (u16(tiff + 2) !== 42) return null;
  const ifd0 = readIfd(u32(tiff + 4));
  const find = (list: Entry[], tag: number) => list.find((e) => e.tag === tag);
  const exifPtr = find(ifd0, 0x8769);
  const gpsPtr = find(ifd0, 0x8825);
  const exif = exifPtr ? readIfd(u32(exifPtr.valOff)) : [];
  const gps = gpsPtr ? readIfd(u32(gpsPtr.valOff)) : [];

  const dt = ascii(find(exif, 0x9003)) || ascii(find(exif, 0x9004)) || ascii(find(ifd0, 0x0132));
  const zone = ascii(find(exif, 0x9011)) || ascii(find(exif, 0x9010));
  const time = parseExifTime(dt, zone);

  let lat: number | null = null;
  let lon: number | null = null;
  const la = rationals(find(gps, 0x0002));
  const lo = rationals(find(gps, 0x0004));
  if (la.length === 3 && lo.length === 3) {
    lat = la[0] + la[1] / 60 + la[2] / 3600;
    lon = lo[0] + lo[1] / 60 + lo[2] / 3600;
    if (ascii(find(gps, 0x0001)).toUpperCase() === 'S') lat = -lat;
    if (ascii(find(gps, 0x0003)).toUpperCase() === 'W') lon = -lon;
    // entfernte Positionen stehen als 0/0 da
    if ((lat === 0 && lon === 0) || Math.abs(lat) > 90 || Math.abs(lon) > 180) lat = lon = null;
  }
  return { timeMs: time?.ms ?? null, timeHasZone: !!time?.zone, lat, lon };
}

/** „2026:10:09 14:23:05“ (+ „+02:00“) → ms. Ohne Zone gilt die Zeitzone des Handys. */
export function parseExifTime(dt: string, zone: string): { ms: number; zone: boolean } | null {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(dt);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  if (!y || y < 2000) return null;
  const z = /^([+-])(\d{2}):?(\d{2})$/.exec(zone);
  if (z) {
    const offMin = (z[1] === '-' ? -1 : 1) * (Number(z[2]) * 60 + Number(z[3]));
    return { ms: Date.UTC(y, mo - 1, d, h, mi, s) - offMin * 60000, zone: true };
  }
  return { ms: new Date(y, mo - 1, d, h, mi, s).getTime(), zone: false };
}
