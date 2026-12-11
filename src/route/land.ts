/**
 * Offline-Landflächen (OpenStreetMap, ODbL) in 1°-Kacheln, siehe scripts/make-land.py.
 * Die Datei wird beim ersten Bedarf geladen und vom Service Worker für unterwegs gespeichert.
 */

interface TileRef {
  offset: number;
  length: number;
}

interface LandData {
  buf: Uint8Array;
  index: Map<string, TileRef>;
}

let cache: Promise<LandData> | null = null;

function load(): Promise<LandData> {
  cache ??= fetch(new URL('data/land-eu.bin', document.baseURI))
    .then((r) => {
      if (!r.ok) throw new Error(`Kartendaten nicht verfügbar (${r.status})`);
      return r.arrayBuffer();
    })
    .then((ab) => {
      const dv = new DataView(ab);
      const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
      if (magic !== 'LND1') throw new Error('Kartendaten haben ein unbekanntes Format.');
      const n = dv.getUint16(4, true);
      const index = new Map<string, TileRef>();
      for (let i = 0; i < n; i++) {
        const o = 6 + i * 12;
        const lon0 = dv.getInt16(o, true);
        const lat0 = dv.getInt16(o + 2, true);
        index.set(`${lon0},${lat0}`, { offset: dv.getUint32(o + 4, true), length: dv.getUint32(o + 8, true) });
      }
      return { buf: new Uint8Array(ab), index };
    })
    .catch((err) => {
      cache = null;
      throw err;
    });
  return cache;
}

/** Ring als flache Liste [lon0, lat0, lon1, lat1, …]. */
export type Ring = Float64Array;

function decodeTile(buf: Uint8Array, ref: TileRef, lon0: number, lat0: number): Ring[] {
  let pos = ref.offset;
  const end = ref.offset + ref.length;
  const varint = (): number => {
    let result = 0;
    let shift = 0;
    for (;;) {
      const b = buf[pos++];
      result += (b & 0x7f) * 2 ** shift;
      if (b < 0x80) return result;
      shift += 7;
    }
  };
  const unzz = (n: number): number => (n % 2 === 0 ? n / 2 : -(n + 1) / 2);
  const rings: Ring[] = [];
  const count = varint();
  for (let r = 0; r < count && pos < end; r++) {
    const n = varint();
    const ring = new Float64Array(n * 2);
    let x = lon0 * 10000;
    let y = lat0 * 10000;
    for (let i = 0; i < n; i++) {
      x += unzz(varint());
      y += unzz(varint());
      ring[i * 2] = x / 10000;
      ring[i * 2 + 1] = y / 10000;
    }
    rings.push(ring);
  }
  return rings;
}

export interface LandTile {
  lon0: number;
  lat0: number;
  rings: Ring[];
}

/** Alle Landkacheln, die den Bereich berühren. Leere Liste außerhalb des Datengebiets. */
export async function landTiles(minLon: number, minLat: number, maxLon: number, maxLat: number): Promise<LandTile[]> {
  const data = await load();
  const out: LandTile[] = [];
  for (let lat0 = Math.floor(minLat); lat0 <= Math.floor(maxLat); lat0++) {
    for (let lon0 = Math.floor(minLon); lon0 <= Math.floor(maxLon); lon0++) {
      const ref = data.index.get(`${lon0},${lat0}`);
      if (ref) out.push({ lon0, lat0, rings: decodeTile(data.buf, ref, lon0, lat0) });
    }
  }
  return out;
}
