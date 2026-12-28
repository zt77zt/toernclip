/**
 * Karte „🎬 Titelbild“: Foto für den Titel (Aufnahme, ohne Foto oder eigenes Bild aus der Galerie),
 * Farbstimmung, Effekt mit Stärke, Vorschau und optional der KI-Knopf.
 * Gleiche Karte für den Tagesfilm (pro Datum) und den Gesamtfilm (pro Törn).
 */
import { aiAvailable, AiError, formatCost, imagePart, type ImagePart } from '../ai/haiku';
import { suggestTitle } from '../ai/titleAi';
import { VIDEO } from '../config';
import { TITLE_SEC } from '../render/cards';
import {
  DEFAULT_TITLE_STYLE,
  drawCinemaText,
  isEffect,
  isLevel,
  isMood,
  seedOf,
  TITLE_EFFECTS,
  TITLE_LEVELS,
  TITLE_MOODS,
  TitleLook,
  type TitleSource,
  type TitleStyle,
} from '../render/titleLook';
import { deleteTitleImage, getTitleImage, putTitleImage } from '../store/db';

export interface TitleCandidate {
  /** bleibt für dieselbe Aufnahme gleich */
  key: string;
  /** z. B. „Clip 2“ oder „Tag 3“ */
  label: string;
  /** kleines Schild auf der Kachel, z. B. „Clip“ */
  badge?: string;
  /** Vorschaubild der Kachel; leer = wird mit thumb() nachgeladen */
  thumbUrl: string;
  thumb?(): Promise<string>;
  /** Bild in voller Größe für den Titel */
  still(): Promise<TitleSource>;
}

export interface TitleText {
  top: string[];
  main: string;
  mainSub: string;
  logo: boolean;
}

export interface TitleHost {
  /** „day:<Datum>“ oder „toern:<Kennung>“; null = noch nichts einstellbar */
  scope(): string | null;
  candidates(): TitleCandidate[];
  text(): TitleText;
  /** kurze Angaben für den KI-Knopf (Datum, Orte) */
  aiInfo(): string;
  toernId(): string | null;
}

type Pick = { kind: 'auto' } | { kind: 'cand'; key: string } | { kind: 'none' } | { kind: 'gallery' };

interface Saved extends TitleStyle {
  pick: Pick;
}

const PREFIX = 'toernclip.title.';
/** Stimmung und Effekt als Vorgabe für den nächsten Tag */
const STYLE_KEY = 'toernclip.titleStyle';
/** Längste Kante des eigenen Galeriebilds */
const GALLERY_EDGE = 2160;
/** Größe der Vorschau (Pixel der Zeichenfläche) */
const PREVIEW_W = 360;

function loadStyle(raw: unknown): TitleStyle {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<TitleStyle>;
  return {
    mood: isMood(o.mood) ? o.mood : DEFAULT_TITLE_STYLE.mood,
    effect: isEffect(o.effect) ? o.effect : DEFAULT_TITLE_STYLE.effect,
    level: isLevel(o.level) ? o.level : DEFAULT_TITLE_STYLE.level,
  };
}

function readJson(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

export class TitlePanel {
  private readonly canvas = el('canvas', 'tl-canvas');
  private readonly playBtn = el('button', 'btn btn-primary tl-play', '▶ Titel ansehen');
  private readonly fold = el('details', 'sub-card tl-fold');
  private readonly foldTitle = el('summary');
  private readonly row = el('div', 'tl-row');
  private readonly delBtn = el('button', 'btn tl-del', '✕ Eigenes Titelbild löschen');
  private readonly fileInput = el('input');
  private readonly moodBox = el('div', 'tl-chips');
  private readonly effectBox = el('div', 'tl-chips');
  private readonly levelLbl = el('div', 'tl-lbl', 'Stärke');
  private readonly levelBox = el('div', 'tl-chips tl-chips3');
  private readonly aiBtn = el('button', 'btn tl-ai', '✨ Titelbild von der KI einstellen');
  private readonly status = el('p', 'hint tl-status');
  private readonly undoBtn = el('button', 'btn btn-secondary', '↩️ Rückgängig');

  private scope: string | null = null;
  private saved: Saved = { pick: { kind: 'auto' }, ...DEFAULT_TITLE_STYLE };
  private galleryUrl = '';
  private galleryBlob: Blob | null = null;
  /** Bild der aktuellen Wahl (nur eins, spart Speicher) */
  private still: { key: string; img: Promise<TitleSource | null> } | null = null;
  private look: { key: string; look: Promise<TitleLook> } | null = null;
  private readonly thumbs = new Map<string, string>();
  private thumbLoading = false;
  private anim = 0;
  private undo: Saved | null = null;
  private aiBusy = false;
  private drawToken = 0;
  private galleryReady: Promise<void> = Promise.resolve();

  constructor(
    root: HTMLElement,
    private readonly host: TitleHost,
  ) {
    this.canvas.width = PREVIEW_W;
    this.canvas.height = Math.round((PREVIEW_W * VIDEO.height) / VIDEO.width);
    const prev = el('div', 'tl-prev');
    this.playBtn.type = 'button';
    prev.append(this.canvas, this.playBtn);

    this.fileInput.type = 'file';
    this.fileInput.accept = 'image/*';
    this.fileInput.hidden = true;
    this.delBtn.type = 'button';
    this.delBtn.hidden = true;
    this.aiBtn.type = 'button';
    this.aiBtn.hidden = true;
    this.status.hidden = true;
    this.undoBtn.type = 'button';
    this.undoBtn.hidden = true;

    for (const m of TITLE_MOODS) {
      const b = this.chip(`<span class="tl-sw tl-sw-${m.id}"></span>${m.label.replace('Sonnenuntergang', 'Sonnen&shy;untergang')}`, () => this.setStyle({ mood: m.id }));
      b.dataset.v = m.id;
      this.moodBox.append(b);
    }
    for (const f of TITLE_EFFECTS) {
      const b = this.chip(f.label, () => this.setStyle({ effect: f.id }));
      b.dataset.v = f.id;
      this.effectBox.append(b);
    }
    for (const l of TITLE_LEVELS) {
      const b = this.chip(l.label, () => this.setStyle({ level: l.id }));
      b.dataset.v = l.id;
      this.levelBox.append(b);
    }

    // Einstellungen eingeklappt: das Titelbild passt meist schon, wie es ist
    this.fold.append(
      this.foldTitle,
      el('div', 'tl-lbl', 'Foto für den Titel'),
      this.row,
      this.delBtn,
      this.fileInput,
      el('div', 'tl-lbl', 'Stimmung'),
      this.moodBox,
      el('div', 'tl-lbl', 'Effekt'),
      this.effectBox,
      this.levelLbl,
      this.levelBox,
    );
    root.append(prev, this.fold, this.aiBtn, this.status, this.undoBtn);

    this.playBtn.addEventListener('click', () => void this.play());
    this.fileInput.addEventListener('change', () => {
      const f = this.fileInput.files?.[0];
      this.fileInput.value = '';
      if (f) void this.setGallery(f);
    });
    this.delBtn.addEventListener('click', () => void this.removeGallery());
    this.aiBtn.addEventListener('click', () => void this.runAi());
    this.undoBtn.addEventListener('click', () => {
      if (!this.undo) return;
      this.saved = this.undo;
      this.undo = null;
      this.undoBtn.hidden = true;
      this.showStatus('');
      this.persist();
      this.refresh();
    });
    this.refresh();
  }

  private chip(html: string, onClick: () => void): HTMLButtonElement {
    const b = el('button', 'tl-chip');
    b.type = 'button';
    b.innerHTML = html;
    b.addEventListener('click', onClick);
    return b;
  }

  /** Neu aufbauen: nach geänderten Aufnahmen, Datum oder Törn. */
  refresh(): void {
    const scope = this.host.scope();
    if (scope !== this.scope) {
      this.scope = scope;
      this.undo = null;
      this.undoBtn.hidden = true;
      this.showStatus('');
      this.load();
      this.galleryReady = this.loadGallery();
    }
    this.renderRow();
    for (const b of this.moodBox.children) (b as HTMLElement).classList.toggle('on', (b as HTMLElement).dataset.v === this.saved.mood);
    for (const b of this.effectBox.children) (b as HTMLElement).classList.toggle('on', (b as HTMLElement).dataset.v === this.saved.effect);
    for (const b of this.levelBox.children) (b as HTMLElement).classList.toggle('on', (b as HTMLElement).dataset.v === this.saved.level);
    this.foldTitle.textContent = `Ändern: ${this.pickLabel()} · ${TITLE_MOODS.find((m) => m.id === this.saved.mood)?.label ?? ''}`;
    this.levelLbl.hidden = this.levelBox.hidden = this.saved.effect === 'none';
    this.aiBtn.hidden = !aiAvailable() || !this.scope;
    this.delBtn.hidden = !this.galleryBlob;
    void this.drawStatic();
  }

  /** Fertiges Titelbild für den Film (gleiches Ergebnis wie die Vorschau). */
  async titleLook(): Promise<TitleLook> {
    this.refresh();
    await this.galleryReady;
    return this.currentLook();
  }

  private load(): void {
    const raw = this.scope ? (readJson(PREFIX + this.scope) as Partial<Saved> | null) : null;
    const style = loadStyle(raw ?? readJson(STYLE_KEY));
    const p = raw?.pick;
    const pick: Pick =
      p && (p.kind === 'none' || p.kind === 'gallery' || p.kind === 'auto')
        ? { kind: p.kind }
        : p && p.kind === 'cand' && typeof p.key === 'string'
          ? { kind: 'cand', key: p.key }
          : { kind: 'auto' };
    this.saved = { pick, ...style };
  }

  private persist(): void {
    if (!this.scope) return;
    localStorage.setItem(PREFIX + this.scope, JSON.stringify(this.saved));
    const { mood, effect, level } = this.saved;
    localStorage.setItem(STYLE_KEY, JSON.stringify({ mood, effect, level }));
  }

  private setStyle(s: Partial<TitleStyle>): void {
    this.saved = { ...this.saved, ...s };
    this.persist();
    this.refresh();
  }

  private setPick(p: Pick): void {
    this.saved = { ...this.saved, pick: p };
    this.persist();
    this.refresh();
  }

  /** Welche Quelle gerade gilt (Schlüssel für die Zwischenspeicher). */
  private resolved(): { key: string; cand: TitleCandidate | null } {
    const cands = this.host.candidates();
    const p = this.saved.pick;
    if (p.kind === 'none') return { key: 'none', cand: null };
    if (p.kind === 'gallery' && this.galleryBlob) return { key: `gallery:${this.galleryBlob.size}`, cand: null };
    const c = (p.kind === 'cand' && cands.find((x) => x.key === p.key)) || cands[0] || null;
    return c ? { key: `cand:${c.key}`, cand: c } : { key: 'none', cand: null };
  }

  private pickLabel(): string {
    const { key, cand } = this.resolved();
    return cand?.label ?? (key === 'none' ? 'ohne Foto' : 'eigenes Bild');
  }

  private stillFor(key: string, cand: TitleCandidate | null): Promise<TitleSource | null> {
    if (this.still?.key === key) return this.still.img;
    const old = this.still;
    let img: Promise<TitleSource | null>;
    if (key === 'none') img = Promise.resolve(null);
    else if (key.startsWith('gallery:') && this.galleryBlob) img = createImageBitmap(this.galleryBlob);
    else if (cand) img = cand.still();
    else img = Promise.resolve(null);
    img = img.catch((err) => {
      console.warn('Titelbild nicht lesbar:', err);
      return null;
    });
    this.still = { key, img };
    // altes Bild freigeben, sobald es niemand mehr braucht
    void old?.img.then((s) => s instanceof ImageBitmap && s.close());
    return img;
  }

  private currentLook(): Promise<TitleLook> {
    const { key, cand } = this.resolved();
    const { mood, effect, level } = this.saved;
    const lookKey = `${key}|${mood}|${effect}|${level}`;
    if (this.look?.key === lookKey) return this.look.look;
    const seed = seedOf(this.scope ?? 'titel');
    const look = this.stillFor(key, cand).then((img) => new TitleLook(img, { mood, effect, level }, seed));
    this.look = { key: lookKey, look };
    return look;
  }

  private renderRow(): void {
    const cands = this.host.candidates();
    const { key } = this.resolved();
    const tiles: HTMLElement[] = [];
    for (const c of cands) {
      const b = el('button', 'tl-pic');
      b.type = 'button';
      b.setAttribute('aria-label', c.label);
      const url = c.thumbUrl || this.thumbs.get(c.key) || '';
      if (url) b.style.backgroundImage = `url("${url}")`;
      else b.append(el('span', 'tl-pic-wait', '…'));
      if (c.badge) b.append(el('span', 'tl-badge', c.badge));
      b.classList.toggle('on', key === `cand:${c.key}`);
      b.addEventListener('click', () => this.setPick({ kind: 'cand', key: c.key }));
      tiles.push(b);
    }
    if (this.galleryUrl) {
      const g = el('button', 'tl-pic');
      g.type = 'button';
      g.setAttribute('aria-label', 'Eigenes Titelbild');
      g.style.backgroundImage = `url("${this.galleryUrl}")`;
      g.append(el('span', 'tl-badge', 'Eigenes'));
      g.classList.toggle('on', key.startsWith('gallery:'));
      g.addEventListener('click', () => this.setPick({ kind: 'gallery' }));
      tiles.push(g);
    }
    const none = el('button', 'tl-pic tl-txt');
    none.type = 'button';
    none.innerHTML = 'Ohne<br>Foto';
    none.classList.toggle('on', key === 'none');
    none.addEventListener('click', () => this.setPick({ kind: 'none' }));
    const gal = el('button', 'tl-pic tl-txt');
    gal.type = 'button';
    gal.innerHTML = '📷<br>Aus<br>Galerie';
    gal.addEventListener('click', () => this.fileInput.click());
    tiles.push(none, gal);
    this.row.replaceChildren(...tiles);
    void this.loadThumbs(cands);
  }

  /** Fehlende Kachelbilder nacheinander nachladen (z. B. Standbilder der Tagesfilme). */
  private async loadThumbs(cands: TitleCandidate[]): Promise<void> {
    if (this.thumbLoading) return;
    const todo = cands.filter((c) => !c.thumbUrl && c.thumb && !this.thumbs.has(c.key));
    if (!todo.length) return;
    this.thumbLoading = true;
    try {
      for (const c of todo) {
        this.thumbs.set(c.key, await c.thumb!().catch(() => ''));
        this.renderRow();
      }
    } finally {
      this.thumbLoading = false;
    }
  }

  private async loadGallery(): Promise<void> {
    const scope = this.scope;
    const blob = scope ? await getTitleImage(scope).catch(() => null) : null;
    if (scope !== this.scope) return;
    this.setGalleryBlob(blob);
    this.refresh();
  }

  private setGalleryBlob(blob: Blob | null): void {
    if (this.galleryUrl) URL.revokeObjectURL(this.galleryUrl);
    this.galleryBlob = blob;
    this.galleryUrl = blob ? URL.createObjectURL(blob) : '';
    this.look = null;
    if (this.still?.key.startsWith('gallery:')) this.still = null;
  }

  private async setGallery(file: File): Promise<void> {
    const scope = this.scope;
    if (!scope) return;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const s = Math.min(1, GALLERY_EDGE / Math.max(bmp.width, bmp.height));
      const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * s), height: Math.round(bmp.height * s) });
      const g = c.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close();
      const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Bild ließ sich nicht speichern.'))), 'image/jpeg', 0.9));
      await putTitleImage(scope, blob);
      if (scope !== this.scope) return;
      this.setGalleryBlob(blob);
      this.showStatus('');
      this.setPick({ kind: 'gallery' });
    } catch (err) {
      this.showStatus(`Bild ging nicht: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async removeGallery(): Promise<void> {
    if (!this.scope) return;
    await deleteTitleImage(this.scope).catch(() => {});
    this.setGalleryBlob(null);
    this.setPick(this.saved.pick.kind === 'gallery' ? { kind: 'auto' } : this.saved.pick);
  }

  private showStatus(text: string): void {
    this.status.textContent = text;
    this.status.hidden = !text;
  }

  private drawFrame(look: TitleLook, t: number): void {
    const ctx = this.canvas.getContext('2d')!;
    const s = this.canvas.width / VIDEO.width;
    const tx = this.host.text();
    ctx.setTransform(s, 0, 0, s, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, VIDEO.width, VIDEO.height);
    look.draw(ctx, t);
    drawCinemaText(ctx, tx.top, tx.main, tx.mainSub, t, tx.logo);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  private async drawStatic(): Promise<void> {
    if (this.anim) return;
    const token = ++this.drawToken;
    const look = await this.currentLook();
    if (token !== this.drawToken || this.anim) return;
    this.drawFrame(look, TITLE_SEC - 0.3);
  }

  private async play(): Promise<void> {
    cancelAnimationFrame(this.anim);
    this.anim = 0;
    this.playBtn.disabled = true;
    const look = await this.currentLook();
    const t0 = performance.now();
    const step = () => {
      const t = Math.min(TITLE_SEC - 0.05, (performance.now() - t0) / 1000);
      this.drawFrame(look, t);
      if (t < TITLE_SEC - 0.05) this.anim = requestAnimationFrame(step);
      else {
        this.anim = 0;
        this.playBtn.disabled = false;
      }
    };
    this.anim = requestAnimationFrame(step);
  }

  private async runAi(): Promise<void> {
    if (this.aiBusy || !this.scope) return;
    this.aiBusy = true;
    this.aiBtn.disabled = true;
    const scope = this.scope;
    try {
      this.showStatus('Bilder werden vorbereitet …');
      const cands = this.host.candidates().slice(0, 10);
      const images: ImagePart[] = [];
      const order: Pick[] = [];
      for (const c of cands) {
        const src = await c.still().catch(() => null);
        if (!src) continue;
        images.push(await imagePart(toJpegUrl(src), 384));
        if (src instanceof ImageBitmap) src.close();
        order.push({ kind: 'cand', key: c.key });
      }
      if (this.galleryBlob) {
        images.push(await imagePart(this.galleryBlob, 384));
        order.push({ kind: 'gallery' });
      }
      this.showStatus('KI überlegt …');
      const { s, costUsd } = await suggestTitle({ images, info: this.host.aiInfo(), toernId: this.host.toernId() });
      if (scope !== this.scope) return;
      this.undo = { ...this.saved };
      this.saved = { pick: s.photo === 0 ? { kind: 'none' } : (order[s.photo - 1] ?? { kind: 'auto' }), ...s.style };
      this.persist();
      this.undoBtn.hidden = false;
      this.showStatus(`✨ ${s.reason || 'Eingestellt.'} (Kosten ${formatCost(costUsd)}) Alles bleibt änderbar.`);
      this.refresh();
      void this.play();
    } catch (err) {
      this.showStatus(err instanceof AiError || err instanceof Error ? err.message : String(err));
    } finally {
      this.aiBusy = false;
      this.aiBtn.disabled = false;
    }
  }
}

function toJpegUrl(src: TitleSource): string {
  const s = Math.min(1, 768 / Math.max(src.width, src.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(src.width * s), height: Math.round(src.height * s) });
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}
