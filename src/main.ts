import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { MAX_ITEMS, VIDEO } from './config';
import { ClipReader, isVideoFile, probeClip } from './media/clip';
import { preparePhoto } from './media/photo';
import { ExportCancelled, exportMp4, pickCodec } from './render/exportMp4';
import { Scene, type SceneItem } from './render/scene';
import { buildTimeline, totalSeconds } from './render/timeline';
import { canShareFile, downloadFile, keepAwake, shareFile } from './share';

declare const __BUILD_TIME__: string;

registerSW({ immediate: true });

interface Item {
  id: number;
  file: File;
  kind: 'photo' | 'clip';
  /** Vorschaubild; bei Clips erst nach dem Einlesen vorhanden. */
  thumbUrl: string;
  /** Cliplänge in Sekunden (nur Clips). */
  duration?: number;
  state: 'loading' | 'ready' | 'error';
  error?: string;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fileInput = $<HTMLInputElement>('file-input');
const list = $<HTMLOListElement>('photo-list');
const countHint = $<HTMLParagraphElement>('count-hint');
const lengthHint = $<HTMLParagraphElement>('length-hint');
const renderBtn = $<HTMLButtonElement>('render-btn');
const progressBox = $<HTMLDivElement>('progress-box');
const progressBar = $<HTMLDivElement>('progress-bar');
const progressText = $<HTMLParagraphElement>('progress-text');
const cancelBtn = $<HTMLButtonElement>('cancel-btn');
const errorText = $<HTMLParagraphElement>('error-text');
const resultCard = $<HTMLElement>('result-card');
const resultVideo = $<HTMLVideoElement>('result-video');
const resultInfo = $<HTMLParagraphElement>('result-info');
const shareBtn = $<HTMLButtonElement>('share-btn');
const downloadBtn = $<HTMLButtonElement>('download-btn');

let items: Item[] = [];
let nextId = 1;
let busy = false;
let resultFile: File | null = null;
let resultUrl: string | null = null;
let abort: AbortController | null = null;

$('foot').textContent = `Version ${__BUILD_TIME__} · läuft offline, Daten bleiben auf dem Gerät`;

fileInput.addEventListener('change', () => {
  const files = Array.from(fileInput.files ?? []).filter((f) => f.type.startsWith('image/') || isVideoFile(f) || f.type === '');
  fileInput.value = '';
  const room = MAX_ITEMS - items.length;
  if (files.length > room) showError(`Höchstens ${MAX_ITEMS} Fotos. ${files.length - room} wurden nicht übernommen.`);
  else hideError();
  for (const file of files.slice(0, room)) {
    if (isVideoFile(file)) {
      const it: Item = { id: nextId++, file, kind: 'clip', thumbUrl: '', state: 'loading' };
      items.push(it);
      void loadClipInfo(it);
    } else {
      items.push({ id: nextId++, file, kind: 'photo', thumbUrl: URL.createObjectURL(file), state: 'ready' });
    }
  }
  renderList();
});

async function loadClipInfo(it: Item): Promise<void> {
  try {
    const info = await probeClip(it.file);
    it.duration = info.duration;
    it.thumbUrl = info.thumbUrl;
    it.state = 'ready';
  } catch (err) {
    console.error(err);
    it.state = 'error';
    it.error = err instanceof Error ? err.message : String(err);
  }
  renderList();
}

function fmtDuration(sec: number): string {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function renderList(): void {
  list.replaceChildren(
    ...items.map((it, i) => {
      const li = document.createElement('li');
      li.className = 'photo-item';
      li.innerHTML = `
        <img alt="" loading="lazy" />
        <div class="meta"><div class="num"></div><div class="name"></div></div>
        <div class="tools">
          <button class="icon-btn" data-act="up" aria-label="Nach oben">▲</button>
          <button class="icon-btn" data-act="down" aria-label="Nach unten">▼</button>
          <button class="icon-btn" data-act="del" aria-label="Entfernen">✕</button>
        </div>`;
      const img = li.querySelector('img')!;
      if (it.thumbUrl) img.src = it.thumbUrl;
      li.querySelector('.num')!.textContent =
        it.kind === 'photo'
          ? `${i + 1} · Foto`
          : `${i + 1} · Clip ${it.state === 'ready' ? fmtDuration(it.duration ?? 0) : it.state === 'loading' ? '…' : '⚠️'}`;
      const name = li.querySelector<HTMLElement>('.name')!;
      name.textContent = it.state === 'error' ? (it.error ?? 'Fehler') : it.file.name;
      if (it.state === 'error') name.classList.add('error');
      const [up, down, del] = li.querySelectorAll<HTMLButtonElement>('button');
      up.disabled = i === 0 || busy;
      down.disabled = i === items.length - 1 || busy;
      del.disabled = busy;
      up.onclick = () => move(i, -1);
      down.onclick = () => move(i, 1);
      del.onclick = () => remove(i);
      return li;
    }),
  );
  const n = items.length;
  const loading = items.some((it) => it.state === 'loading');
  const broken = items.some((it) => it.state === 'error');
  countHint.textContent =
    n === 0
      ? 'Noch nichts gewählt. Empfohlen: 3 bis 10 Fotos oder Clips.'
      : `${n} von ${MAX_ITEMS}. Reihenfolge mit ▲ ▼ ändern.`;
  renderBtn.disabled = n === 0 || busy || loading || broken;
  if (n === 0) {
    lengthHint.textContent = `Fotos je ${VIDEO.photoSec} s, Clips in voller Länge. Hochformat 1080 × 1920, ohne Ton.`;
  } else if (loading) {
    lengthHint.textContent = 'Clips werden eingelesen …';
  } else if (broken) {
    lengthHint.textContent = 'Bitte die markierte Aufnahme entfernen.';
  } else {
    const total = totalSeconds(buildTimeline(items.map((it) => ({ kind: it.kind, duration: it.duration }))));
    lengthHint.textContent = `Länge: ${fmtDuration(total)} min (Fotos je ${VIDEO.photoSec} s, Clips voll). Hochformat 1080 × 1920, ohne Ton.`;
  }
}

function move(i: number, d: number): void {
  const j = i + d;
  if (j < 0 || j >= items.length) return;
  [items[i], items[j]] = [items[j], items[i]];
  renderList();
}

function remove(i: number): void {
  if (items[i].kind === 'photo') URL.revokeObjectURL(items[i].thumbUrl);
  items.splice(i, 1);
  renderList();
}

renderBtn.addEventListener('click', () => void render());
cancelBtn.addEventListener('click', () => abort?.abort());

async function render(): Promise<void> {
  if (busy || items.length === 0) return;
  hideError();
  setBusy(true);
  resultCard.hidden = true;
  progressBox.hidden = false;
  setProgress(0, 'Fotos werden vorbereitet …');
  abort = new AbortController();
  const release = await keepAwake();
  let sceneItems: SceneItem[] = [];
  try {
    if (!(await pickCodec())) {
      throw new Error('Dieses Gerät/dieser Browser kann kein Video kodieren. Bitte aktuelles Chrome verwenden.');
    }
    for (let i = 0; i < items.length; i++) {
      setProgress(0, `Aufnahme ${i + 1} von ${items.length} wird vorbereitet …`);
      const it = items[i];
      sceneItems.push(
        it.kind === 'photo'
          ? { kind: 'photo', photo: await preparePhoto(it.file) }
          : { kind: 'clip', clip: await ClipReader.open(it.file) },
      );
    }
    const scene = new Scene(sceneItems);
    const res = await exportMp4(
      scene,
      (p) =>
        setProgress(
          p.fraction,
          `Video wird erstellt … ${Math.round(p.fraction * 100)} % (${fmtDuration(p.frame / VIDEO.fps)} von ${fmtDuration(scene.duration)})`,
        ),
      abort.signal,
    );
    showResult(res.blob, res.codec, res.seconds);
  } catch (err) {
    if (err instanceof ExportCancelled) {
      showError('Abgebrochen.');
    } else {
      console.error(err);
      showError(`Fehler: ${err instanceof Error ? err.message : String(err)}`);
    }
  } finally {
    for (const it of sceneItems) {
      if (it.kind === 'photo') it.photo.image.close();
      else await it.clip.close();
    }
    sceneItems = [];
    release();
    abort = null;
    progressBox.hidden = true;
    setBusy(false);
  }
}

function showResult(blob: Blob, codec: string, seconds: number): void {
  const stamp = new Date().toISOString().slice(0, 10);
  resultFile = new File([blob], `toernclip-${stamp}.mp4`, { type: 'video/mp4' });
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultUrl = URL.createObjectURL(resultFile);
  resultVideo.src = resultUrl;
  const mb = (blob.size / 1024 / 1024).toFixed(1);
  resultInfo.textContent = `${resultFile.name} · ${mb} MB · ${codec.toUpperCase()} · erstellt in ${Math.round(seconds)} s`;
  shareBtn.hidden = !canShareFile(resultFile);
  resultCard.hidden = false;
  resultCard.scrollIntoView({ behavior: 'smooth' });
}

shareBtn.addEventListener('click', async () => {
  if (!resultFile) return;
  try {
    await shareFile(resultFile);
  } catch (err) {
    showError(`Teilen fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
  }
});
downloadBtn.addEventListener('click', () => resultFile && downloadFile(resultFile));

function setBusy(b: boolean): void {
  busy = b;
  renderList();
  fileInput.disabled = b;
}

function setProgress(fraction: number, text: string): void {
  progressBar.style.width = `${(fraction * 100).toFixed(1)}%`;
  progressText.textContent = text;
}

function showError(msg: string): void {
  errorText.textContent = msg;
  errorText.hidden = false;
}

function hideError(): void {
  errorText.hidden = true;
}

renderList();
