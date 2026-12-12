import { formatDateDe } from '../render/cards';
import { langsLabel, loadDefaultLangs } from '../i18n';
import { createToern, deleteDay, deleteToern, listDays, listToerns, storageInfo, type DayFilm, type Toern } from '../store/db';

const CURRENT_KEY = 'toernclip.currentToern';
const NEW = '__neu__';

function fmtDuration(sec: number): string {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Füllt eine Törn-Auswahl (mit Eintrag „Neuer Törn …“). */
function fillSelect(sel: HTMLSelectElement, toerns: Toern[], current: string | null): void {
  sel.replaceChildren(
    ...toerns.map((t) => Object.assign(document.createElement('option'), { value: t.id, textContent: t.name })),
    Object.assign(document.createElement('option'), { value: NEW, textContent: '➕ Neuer Törn …' }),
  );
  sel.value = current && toerns.some((t) => t.id === current) ? current : toerns[0]?.id ?? NEW;
}

export interface ToernPanelEls {
  select: HTMLSelectElement;
  newBox: HTMLElement;
  newName: HTMLInputElement;
  newBtn: HTMLButtonElement;
  days: HTMLOListElement;
  info: HTMLElement;
  musicInput: HTMLInputElement;
  musicBox: HTMLElement;
  musicName: HTMLElement;
  musicRemove: HTMLButtonElement;
  thanks: HTMLInputElement;
  renderBtn: HTMLButtonElement;
  deleteBtn: HTMLButtonElement;
  // Speichern eines Tagesfilms (im Ergebnis-Bereich)
  saveSelect: HTMLSelectElement;
  saveNewName: HTMLInputElement;
}

/** Törns verwalten, Tage auflisten, Musik und Abspann für den Gesamtfilm. */
export class ToernPanel {
  private toerns: Toern[] = [];
  private current: string | null = localStorage.getItem(CURRENT_KEY);
  private dayList: DayFilm[] = [];
  private music: File | null = null;
  private disabled = false;
  /** Nur das Ergebnis des jüngsten refresh() anzeigen (mehrere können sich überholen). */
  private refreshSeq = 0;
  /** Wird aufgerufen, wenn sich der gewählte Törn (oder die Liste) geändert hat. */
  onCurrent: (t: Toern | null) => void = () => {};

  constructor(
    private readonly els: ToernPanelEls,
    private readonly onPlay: (d: DayFilm) => void,
    private readonly onThanksToggle: (on: boolean) => void,
  ) {
    els.select.addEventListener('change', () => {
      if (els.select.value === NEW) {
        els.newBox.hidden = false;
        els.newName.focus();
      } else {
        this.setCurrent(els.select.value);
      }
    });
    els.newBtn.addEventListener('click', async () => {
      const t = await createToern(els.newName.value, loadDefaultLangs());
      els.newName.value = '';
      this.setCurrent(t.id);
    });
    els.saveSelect.addEventListener('change', () => {
      els.saveNewName.hidden = els.saveSelect.value !== NEW;
    });
    els.musicInput.addEventListener('change', () => {
      this.music = els.musicInput.files?.[0] ?? null;
      els.musicInput.value = '';
      this.renderMusic();
    });
    els.musicRemove.addEventListener('click', () => {
      this.music = null;
      this.renderMusic();
    });
    els.thanks.addEventListener("change", () => this.onThanksToggle(els.thanks.checked));
    els.deleteBtn.addEventListener('click', async () => {
      const t = this.toerns.find((x) => x.id === this.current);
      if (!t) return;
      if (!window.confirm(`Törn „${t.name}“ mit ${this.dayList.length} Tagesfilmen löschen?`)) return;
      await deleteToern(t.id);
      this.current = null;
      await this.refresh();
    });
    this.renderMusic();
  }

  setThanks(on: boolean): void {
    this.els.thanks.checked = on;
  }

  get thanksOn(): boolean {
    return this.els.thanks.checked;
  }

  get musicFile(): File | null {
    return this.music;
  }

  currentToern(): Toern | null {
    return this.toerns.find((t) => t.id === this.current) ?? null;
  }

  days(): DayFilm[] {
    return this.dayList;
  }

  /** Törn für das Speichern eines Tagesfilms: gewählter oder neu angelegter. */
  async toernForSaving(): Promise<Toern> {
    const sel = this.els.saveSelect;
    if (sel.value === NEW || !sel.value) {
      const name = this.els.saveNewName.value.trim();
      if (!name) throw new Error('Bitte einen Namen für den neuen Törn eingeben.');
      const t = await createToern(name, loadDefaultLangs());
      this.els.saveNewName.value = '';
      this.current = t.id;
      return t;
    }
    const t = this.toerns.find((x) => x.id === sel.value);
    if (!t) throw new Error('Törn nicht gefunden.');
    return t;
  }

  setDisabled(b: boolean): void {
    this.disabled = b;
    for (const el of [this.els.select, this.els.newBtn, this.els.musicInput, this.els.musicRemove, this.els.thanks, this.els.deleteBtn]) {
      el.disabled = b;
    }
    this.renderDays();
  }

  /** Törn auswählen (z. B. nach dem Laden einer Sicherung). */
  select(id: string): Promise<void> {
    this.current = id;
    localStorage.setItem(CURRENT_KEY, id);
    return this.refresh();
  }

  private setCurrent(id: string): void {
    this.current = id;
    localStorage.setItem(CURRENT_KEY, id);
    void this.refresh();
  }

  async refresh(): Promise<void> {
    const seq = ++this.refreshSeq;
    const toerns = await listToerns();
    if (seq !== this.refreshSeq) return;
    this.toerns = toerns;
    if (!this.toerns.some((t) => t.id === this.current)) this.current = this.toerns[0]?.id ?? null;
    if (this.current) localStorage.setItem(CURRENT_KEY, this.current);
    fillSelect(this.els.select, this.toerns, this.current);
    fillSelect(this.els.saveSelect, this.toerns, this.current);
    this.els.saveNewName.hidden = this.els.saveSelect.value !== NEW;
    this.els.newBox.hidden = this.els.select.value !== NEW;
    const dayList = this.current ? await listDays(this.current) : [];
    if (seq !== this.refreshSeq) return;
    this.dayList = dayList;
    this.renderDays();
    this.onCurrent(this.currentToern());
    const s = await storageInfo();
    if (seq !== this.refreshSeq) return;
    const total = this.dayList.reduce((n, d) => n + d.durationSec, 0);
    this.els.info.textContent =
      (this.dayList.length
        ? `${this.dayList.length} ${this.dayList.length === 1 ? 'Tagesfilm' : 'Tagesfilme'}, zusammen ${fmtDuration(total)} min.`
        : this.current
          ? 'Noch keine Tagesfilme in diesem Törn. Speichern geht nach dem Erstellen eines Tagesfilms.'
          : 'Noch kein Törn angelegt.') +
      (this.current ? ` Sprache im Film: ${langsLabel(this.currentToern()?.langs ?? loadDefaultLangs())}.` : '') +
      (s ? ` Speicher: ${Math.round(s.usedMB)} MB belegt, ${Math.round(s.freeMB / 1024)} GB frei.` : '');
  }

  private renderDays(): void {
    const { days, renderBtn, deleteBtn } = this.els;
    days.replaceChildren(
      ...this.dayList.map((d) => {
        const li = document.createElement('li');
        li.className = 'toern-day';
        const meta = document.createElement('div');
        meta.className = 'meta';
        const title = document.createElement('div');
        title.className = 'num';
        title.textContent = formatDateDe(d.date) || d.date;
        const sub = document.createElement('div');
        sub.className = 'name';
        const route = [d.start, d.dest].filter((x) => x.trim()).join(' → ');
        sub.textContent = `${route ? route + ' · ' : ''}${fmtDuration(d.durationSec)} · ${(d.sizeBytes / 1048576).toFixed(0)} MB`;
        meta.append(title, sub);
        const play = Object.assign(document.createElement('button'), { className: 'icon-btn', textContent: '▶' });
        play.setAttribute('aria-label', 'Ansehen');
        play.onclick = () => this.onPlay(d);
        const del = Object.assign(document.createElement('button'), { className: 'icon-btn', textContent: '✕' });
        del.setAttribute('aria-label', 'Löschen');
        del.disabled = this.disabled;
        del.onclick = async () => {
          if (!window.confirm(`Tagesfilm vom ${formatDateDe(d.date)} löschen?`)) return;
          await deleteDay(d.id);
          await this.refresh();
        };
        li.append(meta, play, del);
        return li;
      }),
    );
    renderBtn.disabled = this.disabled || this.dayList.length === 0;
    deleteBtn.hidden = !this.current;
  }

  private renderMusic(): void {
    this.els.musicBox.hidden = !this.music;
    this.els.musicName.textContent = this.music ? `🎵 ${this.music.name}` : '';
  }
}
