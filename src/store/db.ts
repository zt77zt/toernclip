import type { RouteData } from '../route/gpx';
import type { FilmLangs } from '../i18n';
import type { Yacht } from '../certificate/certificate';
import type { BoatKind } from '../render/boat';
import type { Weather } from '../weather';
import type { DayLog, EngineToern } from '../logbook/dayLog';
import type { RoundAi } from '../anchor/anchorage';
import type { MapStyle } from '../render/routeCard';
import type { CrewMember } from '../render/crewCard';
import type { Signoff } from '../briefing/signoff';
import type { Anchorage } from '../anchor/anchorage';
import type { BayShot } from '../anchor/bayShots';
import type { Song, SongUse } from '../render/daySong';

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
  /** Logbuch-Pflichtangaben (Motor, Tanks, Batterie, Liegeplatz) */
  log?: DayLog;
  /** Vorschaubild der letzten Aufnahme des Tages (JPEG-data-URL), z. B. für Meine Ankerplätze */
  thumb?: string;
  /** Film ausgelagert: Video aus der App gelöscht (liegt nur noch in der Sicherung), alles andere bleibt */
  archived?: boolean;
  /** Lied, mit dem der Film geschnitten ist, und seine Startstelle */
  song?: SongUse;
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
  /** Texte des KI-Helfers für die Buchten-Runde (optional) */
  roundAi?: RoundAi;
  /** Crew (ohne Skipper) für Abspann und Meilennachweise */
  crew?: CrewMember[];
  /** Motorstunden-Zähler bei Übernahme und Rückgabe der Yacht */
  engine?: EngineToern;
  /** Bestätigung der Sicherheitseinweisung mit Unterschriften der Crew (nur auf dem Handy) */
  signoff?: Signoff;
}

const DB_NAME = 'toernclip';
const DB_VERSION = 6;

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
      // Version 2: Meine Ankerplätze (törnübergreifend)
      if (!d.objectStoreNames.contains('anchorages')) d.createObjectStore('anchorages', { keyPath: 'id' });
      // Version 3: eigene Titelbilder aus der Galerie (Schlüssel „day:<Datum>“ bzw. „toern:<Kennung>“)
      if (!d.objectStoreNames.contains('titleImages')) d.createObjectStore('titleImages');
      // Version 4: Aufnahmen für den Buchtenfilm (Fotos verkleinert, Clips ohne Ton)
      if (!d.objectStoreNames.contains('bayShots')) d.createObjectStore('bayShots', { keyPath: 'id' });
      // Version 5: Lieder mit gefundenen Schlägen, pro Törn oder Tag
      if (!d.objectStoreNames.contains('songs')) d.createObjectStore('songs', { keyPath: 'key' });
      // Version 6: Aufnahmen des laufenden Tages, bis „Neuer Tag“
      if (!d.objectStoreNames.contains('draftFiles')) d.createObjectStore('draftFiles');
    };
    req.onsuccess = () => {
      // eine neuere Version der App in einem anderen Fenster nicht blockieren
      req.result.onversionchange = () => {
        req.result.close();
        dbPromise = null;
      };
      resolve(req.result);
    };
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

/** Alle Tage aller Törns (ohne Videos zu laden, die bleiben Blobs auf dem Gerät). */
export async function listAllDays(): Promise<DayFilm[]> {
  return tx<DayFilm[]>('days', 'readonly', (s) => s.getAll());
}

/** Filme eines Törns auslagern: nur die Videos löschen, Tage mit Route, Logbuch usw. bleiben. Gibt die frei gewordenen Bytes zurück. */
export async function archiveToernVideos(toernId: string): Promise<number> {
  let freed = 0;
  const days = await listDays(toernId);
  // Buchten-Aufnahmen aus den Tagen dieses Törns (stecken in der Sicherung)
  const ids = new Set(days.map((d) => d.id));
  for (const b of await listBayShots()) {
    if (b.dayId && ids.has(b.dayId)) {
      freed += b.blob.size;
      await deleteBayShot(b.id);
    }
  }
  for (const d of days) {
    if (d.archived) continue;
    freed += d.video.size;
    await tx('days', 'readwrite', (s) => s.put({ ...d, video: new Blob([], { type: 'video/mp4' }), archived: true }));
  }
  return freed;
}

export async function listAnchorages(): Promise<Anchorage[]> {
  return tx<Anchorage[]>('anchorages', 'readonly', (s) => s.getAll());
}

export async function putAnchorage(a: Anchorage): Promise<void> {
  await tx('anchorages', 'readwrite', (s) => s.put(a));
}

/** Aufnahmen für den Buchtenfilm (alle Plätze). Die Medien bleiben Blobs auf dem Gerät. */
export async function listBayShots(): Promise<BayShot[]> {
  return tx<BayShot[]>('bayShots', 'readonly', (s) => s.getAll());
}

export async function putBayShot(b: BayShot): Promise<void> {
  await tx('bayShots', 'readwrite', (s) => s.put(b));
}

export async function deleteBayShot(id: string): Promise<void> {
  await tx('bayShots', 'readwrite', (s) => s.delete(id));
}

/**
 * Buchten-Aufnahmen, die zu einem Törn gehören: beim Speichern seiner Tage abgelegt oder
 * (z. B. aus der Galerie) bei einem Platz, den der Törn besucht hat.
 */
export async function bayShotsOfToern(days: DayFilm[], placeIds: Set<string>): Promise<BayShot[]> {
  const ids = new Set(days.map((d) => d.id));
  return (await listBayShots()).filter((b) => (b.dayId && ids.has(b.dayId)) || (b.anchorageId && placeIds.has(b.anchorageId)));
}

/** Beim erneuten Speichern eines Tages: seine bisherigen Buchten-Aufnahmen entfernen */
export async function deleteBayShotsOfDay(dayId: string): Promise<void> {
  for (const b of await listBayShots()) if (b.dayId === dayId) await deleteBayShot(b.id);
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

/**
 * Texte des KI-Helfers für die Buchten-Runde werden nur in „Meine Ankerplätze“ geändert. Andere Bereiche
 * halten eigene Kopien des Törns; damit deren Speichern sie nicht verliert, gilt immer die neueste Fassung.
 */
async function keepRoundAi(t: Toern): Promise<Toern> {
  const old = await getToern(t.id);
  const o = old?.roundAi;
  if (o && (!t.roundAi || (t.roundAi.at ?? 0) < (o.at ?? 0))) return { ...t, roundAi: o };
  return t;
}

/** Törn mit vorhandener Kennung speichern (Sicherung laden). */
export async function putToern(t: Toern): Promise<void> {
  const keep = await keepRoundAi(t);
  if (keep !== t) t.roundAi = keep.roundAi;
  await tx('toerns', 'readwrite', (s) => s.put(keep));
}

export async function renameToern(t: Toern, name: string): Promise<void> {
  const keep = await keepRoundAi(t);
  await tx('toerns', 'readwrite', (s) => s.put({ ...keep, name: name.trim() || t.name }));
}

/** Eigenes Titelbild (nur im Titel, nicht in der Aufnahmenliste) */
export async function getTitleImage(key: string): Promise<Blob | null> {
  return (await tx<Blob | undefined>('titleImages', 'readonly', (s) => s.get(key))) ?? null;
}
export async function putTitleImage(key: string, blob: Blob): Promise<void> {
  await tx('titleImages', 'readwrite', (s) => s.put(blob, key));
}
export async function deleteTitleImage(key: string): Promise<void> {
  await tx('titleImages', 'readwrite', (s) => s.delete(key));
}

/** Aufnahmen des laufenden Tages (siehe store/draft.ts) */
export async function getDraftFile(key: string): Promise<File | null> {
  return (await tx<File | undefined>('draftFiles', 'readonly', (s) => s.get(key))) ?? null;
}
export async function putDraftFile(key: string, file: File): Promise<void> {
  await tx('draftFiles', 'readwrite', (s) => s.put(file, key));
}
export async function deleteDraftFile(key: string): Promise<void> {
  await tx('draftFiles', 'readwrite', (s) => s.delete(key));
}
export async function clearDraftFiles(): Promise<void> {
  await tx('draftFiles', 'readwrite', (s) => s.clear());
}
export async function draftFileKeys(): Promise<string[]> {
  return (await tx<IDBValidKey[]>('draftFiles', 'readonly', (s) => s.getAllKeys())).map(String);
}

/** So viele Tageslieder bleiben gespeichert. Fertige Tagesfilme enthalten ihr Lied, ältere werden hier nicht mehr gebraucht. */
const MAX_DAY_SONGS = 20;

export async function getSong(key: string): Promise<Song | null> {
  return (await tx<Song | undefined>('songs', 'readonly', (s) => s.get(key))) ?? null;
}
export async function putSong(song: Song): Promise<void> {
  await tx('songs', 'readwrite', (s) => s.put(song));
  const days = (await tx<Song[]>('songs', 'readonly', (s) => s.getAll())).filter((x) => x.key.startsWith('day:'));
  days.sort((a, b) => b.updatedAt - a.updatedAt);
  for (const old of days.slice(MAX_DAY_SONGS)) await deleteSong(old.key);
}
export async function deleteSong(key: string): Promise<void> {
  await tx('songs', 'readwrite', (s) => s.delete(key));
}

export async function deleteToern(id: string): Promise<void> {
  for (const d of await listDays(id)) await deleteDay(d.id);
  await deleteTitleImage(`toern:${id}`).catch(() => {});
  await deleteSong(`toern:${id}`).catch(() => {});
  await tx('toerns', 'readwrite', (s) => s.delete(id));
}

/** Tage eines Törns, chronologisch. */
export async function listDays(toernId: string): Promise<DayFilm[]> {
  const all = await tx<DayFilm[]>('days', 'readonly', (s) => s.index('toernId').getAll(toernId));
  return all.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
}

/** Speichert einen Tagesfilm. Ein vorhandener Film mit demselben Datum im selben Törn wird ersetzt. */
export async function saveDay(day: Omit<DayFilm, 'id' | 'createdAt'>): Promise<{ replaced: boolean; id: string }> {
  const existing = (await listDays(day.toernId)).find((d) => d.date === day.date);
  const rec: DayFilm = { ...day, id: existing?.id ?? uid(), createdAt: Date.now() };
  await tx('days', 'readwrite', (s) => s.put(rec));
  return { replaced: Boolean(existing), id: rec.id };
}

/** Gespeicherten Tag ändern (z. B. Logbuch-Angaben nachgetragen), Film bleibt. */
export async function updateDay(day: DayFilm): Promise<void> {
  await tx('days', 'readwrite', (s) => s.put(day));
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
