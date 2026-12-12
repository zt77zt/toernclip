import { distanceM } from './gpx';

/** Ortsnamen für Start und Ziel: eingebaute Liste (GeoNames, CC BY 4.0), läuft offline. */
interface Place {
  name: string;
  lat: number;
  lon: number;
  /** Größenklasse: log2(Einwohner / 1000), 0 bis 15 */
  size: number;
}

let cache: Promise<Place[]> | null = null;

function loadPlaces(): Promise<Place[]> {
  cache ??= fetch(new URL('data/places-eu.tsv', document.baseURI))
    .then((r) => {
      if (!r.ok) throw new Error(`Ortsliste nicht verfügbar (${r.status})`);
      return r.text();
    })
    .then((text) => {
      const out: Place[] = [];
      for (const line of text.split('\n')) {
        const [name, la, lo, sz] = line.split('\t');
        if (!name || !la || !lo) continue;
        out.push({ name, lat: Number(la) / 1e4, lon: Number(lo) / 1e4, size: Number(sz) || 0 });
      }
      return out;
    })
    .catch((err) => {
      cache = null; // später erneut versuchen
      throw err;
    });
  return cache;
}

/** Nächster Ort zum Punkt, oder null, wenn keiner näher als maxKm liegt. */
export async function nearestPlace(lat: number, lon: number, maxKm = 15): Promise<string | null> {
  const places = await loadPlaces();
  // Grobfilter über Gradabstand, dann genau rechnen
  const dLat = maxKm / 111;
  const dLon = maxKm / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  let best: Place | null = null;
  let bestD = Infinity;
  for (const p of places) {
    if (Math.abs(p.lat - lat) > dLat || Math.abs(p.lon - lon) > dLon) continue;
    const d = distanceM({ lat, lon }, p);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best && bestD <= maxKm * 1000 ? best.name : null;
}

/** Orte im Kartenausschnitt, größte zuerst (für Beschriftungen auf der Karte). */
export async function placesInBox(minLon: number, minLat: number, maxLon: number, maxLat: number): Promise<Place[]> {
  const places = await loadPlaces();
  return places
    .filter((p) => p.lon >= minLon && p.lon <= maxLon && p.lat >= minLat && p.lat <= maxLat)
    .sort((a, b) => b.size - a.size);
}
