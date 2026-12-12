import type { RouteData } from '../route/gpx';
import type { FilmLangs } from '../i18n';
import type { Yacht } from '../certificate/certificate';
import type { BoatKind } from '../render/boat';
import type { Weather } from '../weather';
import type { MapStyle } from '../render/routeCard';
import type { CrewMember } from '../render/crewCard';

/** Gespeicherter Tagesfilm. Das Video liegt als Blob in IndexedDB (auf dem Gerät, nicht im Arbeitsspeicher). */
export interface DayFilm {
  id: string;
  toernId: string;
  /** JJJJ-MM-TT */
  date: string;
  start: string;
  dest: string;
  bay: string;
  route: RouteData | null;
  durationSec: number;
  sizeBytes: number;
  createdAt: number;
  video: Blob;
  /** Eigene Texte des Tages (für Törnbericht und Logbuch), fehlen bei älteren Tagen */
  dayText?: string;
  captions?: string[];
  keywords?: string;
  /** Wind und Wetter des Tages */
  weather?: Weather;
}

export interface Toern {
  id: string;
  name: string;
  createdAt: number;
  /** Sprache(n) der Texte im Film, gilt für Tagesfilme und Gesamtfilm des Törns. */
  langs?: FilmLangs;
  /** Yachtdaten für den Meilennachweis */
  yacht?: Yacht;
  /** Boot auf der Routenkarte */
  boat?: BoatKind;
  /** Kartenstil der Routenkarte */
  mapStyle?: MapStyle;
  /** Crew (ohne Skipper) für Abspann und Meilennachweise */
  crew?: CrewMember[];
}

const DB_NAME = 'toernclip';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('toerns')) d.createObjectStore('toerns', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('days')) {
        const s = d.createObjectStore('days', { keyPath: 'id' });
        s.createIndex('toernId', 'toernId');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(store, mode);
        const req = fn(t.objectStore(store));
        t.oncomplete = () => resolve(req.result);
        t.onerror = () => reject(t.error ?? req.error);
        t.onabort = () => reject(t.error ?? new Error('Speichern abgebrochen (Speicher voll?)'));
      }),
  );
}

const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export async function listToerns(): Promise<Toern[]> {
  const all = await tx<Toern[]>('toerns', 'readonly', (s) => s.getAll());
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function createToern(name: string, langs?: FilmLangs): Promise<Toern> {
  const t: Toern = { id: uid(), name: name.trim() || 'Mein Törn', createdAt: Date.now(), ...(langs ? { langs } : {}) };
  await tx('toerns', 'readwrite', (s) => s.put(t));
  return t;
}

export async function getToern(id: string): Promise<Toern | undefined> {
  return tx<Toern | undefined>('toerns', 'readonly', (s) => s.get(id));
}

/** Törn mit vorhandener Kennung speichern (Sicherung laden). */
export async function putToern(t: Toern): Promise<void> {
  await tx('toerns', 'readwrite', (s) => s.put(t));
}

export async function renameToern(t: Toern, name: string): Promise<void> {
  await tx('toerns', 'readwrite', (s) => s.put({ ...t, name: name.trim() || t.name }));
}

export async function deleteToern(id: string): Promise<void> {
  for (const d of await listDays(id)) await deleteDay(d.id);
  await tx('toerns', 'readwrite', (s) => s.delete(id));
}

/** Tage eines Törns, chronologisch. */
export async function listDays(toernId: string): Promise<DayFilm[]> {
  const all = await tx<DayFilm[]>('days', 'readonly', (s) => s.index('toernId').getAll(toernId));
  return all.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
}

/** Speichert einen Tagesfilm. Ein vorhandener Film mit demselben Datum im selben Törn wird ersetzt. */
export async function saveDay(day: Omit<DayFilm, 'id' | 'createdAt'>): Promise<{ replaced: boolean }> {
  const existing = (await listDays(day.toernId)).find((d) => d.date === day.date);
  const rec: DayFilm = { ...day, id: existing?.id ?? uid(), createdAt: Date.now() };
  await tx('days', 'readwrite', (s) => s.put(rec));
  return { replaced: Boolean(existing) };
}

export async function deleteDay(id: string): Promise<void> {
  await tx('days', 'readwrite', (s) => s.delete(id));
}

/** Bittet den Browser, die Daten nicht automatisch zu löschen, wenn der Speicher knapp wird. */
export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

export async function storageInfo(): Promise<{ usedMB: number; freeMB: number } | null> {
  try {
    const e = await navigator.storage.estimate();
    return { usedMB: (e.usage ?? 0) / 1048576, freeMB: ((e.quota ?? 0) - (e.usage ?? 0)) / 1048576 };
  } catch {
    return null;
  }
}
