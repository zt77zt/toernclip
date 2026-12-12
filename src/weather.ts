/**
 * Wind und Wetter eines Tages, von Hand eingetragen (offline, keine Wetterdienste).
 * Richtungen intern englisch (N, NE, E …), Anzeige je Sprache (deutsch mit O für Ost).
 */
import type { Lang } from './i18n';

export interface Weather {
  /** Windstärke in Beaufort, null = nicht angegeben */
  bft: number | null;
  /** Windrichtung N, NE, E, SE, S, SW, W, NW oder leer */
  dir: string;
  /** Himmel: sun, fair, cloud, rain, storm, haze oder leer */
  sky: string;
}

export const EMPTY_WEATHER: Weather = { bft: null, dir: '', sky: '' };

export const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export const SKIES: { id: string; emoji: string; de: string; pl: string; en: string }[] = [
  { id: 'sun', emoji: '☀️', de: 'sonnig', pl: 'słonecznie', en: 'sunny' },
  { id: 'fair', emoji: '🌤️', de: 'heiter', pl: 'pogodnie', en: 'fair' },
  { id: 'cloud', emoji: '☁️', de: 'bewölkt', pl: 'pochmurno', en: 'cloudy' },
  { id: 'rain', emoji: '🌧️', de: 'Regen', pl: 'deszcz', en: 'rain' },
  { id: 'storm', emoji: '⛈️', de: 'Gewitter', pl: 'burza', en: 'thunderstorm' },
  { id: 'haze', emoji: '🌫️', de: 'diesig', pl: 'mgła', en: 'hazy' },
];

/** Richtung in der Sprache: deutsch „NO“, „O“, „SO“; sonst wie gespeichert */
export function dirLabel(dir: string, lang: Lang): string {
  if (lang !== 'de') return dir;
  return dir.replace(/E/g, 'O');
}

export function hasWeather(w: Weather | null | undefined): w is Weather {
  return !!w && (w.bft !== null || !!w.dir || !!w.sky);
}

/** „4 Bft NW“, „4°B NW“, „F4 NW“ – leer ohne Wind */
export function windText(w: Weather, lang: Lang): string {
  const dir = w.dir ? dirLabel(w.dir, lang) : '';
  if (w.bft === null) return dir;
  const b = lang === 'pl' ? `${w.bft}°B` : lang === 'en' ? `F${w.bft}` : `${w.bft} Bft`;
  return dir ? `${b} ${dir}` : b;
}

/** „☀️ 4 Bft NW“ für Film und PDF */
export function weatherLine(w: Weather | null | undefined, lang: Lang): string {
  if (!hasWeather(w)) return '';
  const sky = SKIES.find((s) => s.id === w.sky);
  const wind = windText(w, lang);
  // ohne Windangabe das Wetter in Worten, sonst steht nur ein Symbol da
  return [sky?.emoji ?? '', wind || (sky ? sky[lang] : '')].filter(Boolean).join(' ');
}

/** Für die KI: „Wind 4 Bft aus NW, sonnig“ */
export function weatherForAi(w: Weather | null | undefined): string {
  if (!hasWeather(w)) return '';
  const parts: string[] = [];
  if (w.bft !== null) parts.push(`Wind ${w.bft} Bft${w.dir ? ` aus ${dirLabel(w.dir, 'de')}` : ''}`);
  else if (w.dir) parts.push(`Wind aus ${dirLabel(w.dir, 'de')}`);
  const sky = SKIES.find((s) => s.id === w.sky);
  if (sky) parts.push(sky.de);
  return parts.join(', ');
}
