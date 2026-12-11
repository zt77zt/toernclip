/** Video über das Android-Teilen-Menü weitergeben (WhatsApp, Google Fotos, Drive …). */
export function canShareFile(file: File): boolean {
  return typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
}

export async function shareFile(file: File, text?: string): Promise<'shared' | 'dismissed'> {
  try {
    await navigator.share(text ? { files: [file], title: file.name, text } : { files: [file], title: file.name });
    return 'shared';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return 'dismissed';
    throw err;
  }
}

/** Speichert die Datei über einen Download (landet unter Android im Ordner "Download"). */
export function downloadFile(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Bildschirm während des Exports anlassen, sonst bremst Android den Tab aus. */
export async function keepAwake(): Promise<() => void> {
  try {
    const lock = await navigator.wakeLock?.request('screen');
    return () => void lock?.release().catch(() => {});
  } catch {
    return () => {};
  }
}
