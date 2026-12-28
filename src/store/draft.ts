/**
 * Aufnahmen des laufenden Tages, damit sie ein Neuladen der App überstehen. Die Dateien liegen in
 * IndexedDB, Reihenfolge, Bildunterschriften und Einstellungen in localStorage (ändern sich oft, sind klein).
 * Gilt bis „Neuer Tag“ oder bis die Aufnahme entfernt wird.
 */
import type { BayRole } from '../anchor/bayShots';
import type { ClipTrim } from '../media/clip';
import type { ClipFit } from '../render/drawClip';
import { clearDraftFiles, deleteDraftFile, draftFileKeys, getDraftFile } from './db';

const KEY = 'toernclip.draft';

export interface DraftItem {
  key: string;
  caption: string;
  fit?: ClipFit;
  mapTime?: string;
  trim?: ClipTrim;
  bay?: BayRole;
  /** Aus der Galerie geteilt: Schlüssel im Eingangskorb, damit nichts doppelt kommt */
  shareKey?: string;
}

export function saveDraft(items: DraftItem[]): void {
  const json = JSON.stringify(items);
  if (json === (localStorage.getItem(KEY) ?? '[]')) return;
  try {
    localStorage.setItem(KEY, json);
  } catch {
    /* Speicher voll: gilt dann nur bis zum Schließen */
  }
}

function readDraft(): DraftItem[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? (raw as DraftItem[]).filter((d) => d && typeof d.key === 'string') : [];
  } catch {
    return [];
  }
}

/** Gemerkte Aufnahmen in ihrer Reihenfolge. missing: Dateien, deren Kopie beim Schließen noch nicht fertig war. */
export async function loadDraft(): Promise<{ items: { draft: DraftItem; file: File }[]; missing: number }> {
  const drafts = readDraft();
  const files = await Promise.all(drafts.map((d) => getDraftFile(d.key)));
  const items = drafts.flatMap((draft, i) => {
    const file = files[i];
    return file ? [{ draft, file }] : [];
  });
  return { items, missing: drafts.length - items.length };
}

/** Dateien löschen, zu denen keine Aufnahme mehr gehört. */
export async function pruneDraft(): Promise<void> {
  const used = new Set(readDraft().map((d) => d.key));
  for (const key of await draftFileKeys()) if (!used.has(key)) await deleteDraftFile(key);
}

export async function clearDraft(): Promise<void> {
  localStorage.removeItem(KEY);
  await clearDraftFiles();
}
