/**
 * Eingangskorb für Dateien, die aus der Galerie (oder Navionics) an Törnclip geteilt wurden.
 * Der Service Worker (public/share-target.js) legt sie in den Cache "toernclip-share".
 */
const CACHE = 'toernclip-share';

export interface SharedFile {
  key: string;
  file: File;
}

export async function readInbox(): Promise<SharedFile[]> {
  if (!('caches' in self)) return [];
  const cache = await caches.open(CACHE);
  const keys = (await cache.keys()).map((r) => r.url).sort();
  const out: SharedFile[] = [];
  for (const key of keys) {
    const res = await cache.match(key);
    if (!res) continue;
    const blob = await res.blob();
    const name = decodeURIComponent(res.headers.get('x-file-name') ?? 'datei');
    const lastModified = Number(res.headers.get('x-last-modified')) || Date.now();
    out.push({ key, file: new File([blob], name, { type: res.headers.get('content-type') ?? blob.type, lastModified }) });
  }
  return out;
}

export async function dropFromInbox(key: string): Promise<void> {
  if (!('caches' in self)) return;
  await (await caches.open(CACHE)).delete(key);
}

export async function clearInbox(): Promise<void> {
  if ('caches' in self) await caches.delete(CACHE);
}

export function isGpxFile(f: File): boolean {
  return /\.gpx$/i.test(f.name) || /gpx/i.test(f.type);
}
