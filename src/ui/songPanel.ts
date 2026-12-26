import { analyzeSong } from '../media/beats';
import { isToernSong, joinBefore, toernStart, type Song, type SongPlan } from '../render/daySong';
import { deleteSong, getSong, putSong, requestPersistence } from '../store/db';

/** Kürzester Rest des Lieds hinter der Startstelle */
const MIN_REST_SEC = 5;
const NEW_TOERN = 'toern:new';

function clock(sec: number): string {
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

type Scope = 'toern' | 'day';

export interface SongPanelDeps {
  onChange: () => void;
  /** Tag, an dessen Ende das Törn-Lied weitergeht (null: erster Tag mit diesem Lied) */
  continues: (song: Song) => { label: string; at: number } | null;
}

/**
 * Musik: ein Lied für den ganzen Törn, als Ausnahme ein anderes für einen einzelnen Tag. Die Schläge
 * werden einmal beim Wählen gesucht und mit dem Lied auf dem Gerät gespeichert.
 */
export class SongPanel {
  private toernSong: Song | null = null;
  private daySong: Song | null = null;
  private toernKey = '';
  private date = '';
  private disabled = false;
  private analyzing = false;
  private message = '';
  /** Tageslied gerade gewählt: wandert mit, wenn sich danach nur das Datum ändert (z. B. durch die GPX-Datei). */
  private fresh = false;
  private plan: SongPlan | null = null;
  private readonly audio = new Audio();
  private audioUrl = '';
  private audioSong = '';
  /** Nur der neueste Ladevorgang zählt, falls sich Törn oder Datum währenddessen ändern. */
  private toernTurn = 0;
  private dayTurn = 0;

  private readonly q: <T extends HTMLElement>(id: string) => T;

  constructor(
    root: HTMLElement,
    private readonly deps: SongPanelDeps,
  ) {
    root.innerHTML = `
      <p id="song-status" class="hint"></p>
      <div id="song-box" hidden>
        <div class="music-box"><span id="song-name"></span><button id="song-remove" class="icon-btn" type="button" aria-label="Lied entfernen">✕</button></div>
        <canvas id="song-wave" class="song-wave" width="640" height="112" aria-hidden="true"></canvas>
        <p id="song-start-text" class="hint"></p>
        <input id="song-start" class="song-start" type="range" min="0" step="0.1" aria-label="Start im Lied" />
        <button id="song-play" class="btn btn-secondary" type="button">▶ Ab hier anhören</button>
        <button id="song-auto" class="btn btn-secondary" type="button">✨ Startstelle vorschlagen</button>
      </div>
      <label class="btn btn-secondary" for="song-toern-input" id="song-toern-pick"></label>
      <input id="song-toern-input" type="file" accept="audio/*" hidden />
      <label class="btn btn-secondary" for="song-day-input" id="song-day-pick"></label>
      <input id="song-day-input" type="file" accept="audio/*" hidden />`;
    this.q = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
    for (const scope of ['toern', 'day'] as const) {
      const input = this.q<HTMLInputElement>(`song-${scope}-input`);
      input.addEventListener('change', () => {
        const f = input.files?.[0];
        input.value = '';
        if (f) void this.choose(f, scope);
      });
    }
    this.q('song-remove').addEventListener('click', () => void this.remove());
    const range = this.q<HTMLInputElement>('song-start');
    range.addEventListener('input', () => {
      this.stop();
      this.setStart(this.snap(Number(range.value)));
    });
    range.addEventListener('change', () => void this.save(this.current()));
    this.q('song-auto').addEventListener('click', () => {
      this.stop();
      this.setStart(null);
      void this.save(this.current());
    });
    this.q('song-play').addEventListener('click', () => this.togglePlay());
    this.audio.addEventListener('pause', () => this.render());
    this.audio.addEventListener('play', () => this.render());
    this.render();
  }

  /** Lied, das heute gilt */
  current(): Song | null {
    return this.daySong ?? this.toernSong;
  }

  /** Lied des Törns, auch wenn heute ein anderes gilt */
  toern(): Song | null {
    return this.toernSong;
  }

  /** Solange ein Lied untersucht wird, soll kein Film ohne dieses Lied entstehen. */
  get pending(): boolean {
    return this.analyzing;
  }

  setDisabled(b: boolean): void {
    this.disabled = b;
    if (b) this.stop();
    this.render();
  }

  /** Gewählter Törn (null: noch keiner angelegt). Auch nach jeder Änderung an seinen Tagen aufrufen. */
  async setToern(id: string | null): Promise<void> {
    const key = id ? `toern:${id}` : NEW_TOERN;
    if (key !== this.toernKey) {
      this.toernKey = key;
      const turn = ++this.toernTurn;
      const stored = await getSong(key).catch(() => null);
      if (turn !== this.toernTurn) return;
      this.toernSong = stored;
    }
    this.changed();
  }

  /** Tagesfilm wurde in diesem Törn gespeichert: ein Lied, das vor dem Anlegen des Törns gewählt wurde, gehört jetzt dazu. */
  async adopt(toernId: string): Promise<void> {
    const pending = this.toernKey === NEW_TOERN ? this.toernSong : null;
    if (!pending) return;
    const key = `toern:${toernId}`;
    if (!(await getSong(key))) await putSong({ ...pending, key });
    await deleteSong(NEW_TOERN);
  }

  /** Tageslied des Datums laden. newDay: Tag beginnt leer, das bisherige Lied bleibt beim alten Tag. */
  async setDate(date: string, newDay = false): Promise<void> {
    if (date === this.date) return;
    this.date = date;
    const turn = ++this.dayTurn;
    const carry = this.fresh && !newDay ? this.daySong : null;
    const stored = await getSong(`day:${date}`).catch(() => null);
    if (turn !== this.dayTurn) return;
    if (!stored && carry) {
      this.daySong = { ...carry, key: `day:${date}` };
      await this.save(this.daySong);
      await deleteSong(carry.key).catch(() => {});
    } else {
      this.fresh = false;
      this.daySong = stored;
    }
    this.changed();
  }

  /** Startstelle und Filmlänge aus dem aktuellen Schnittplan anzeigen. */
  showPlan(plan: SongPlan | null): void {
    this.plan = plan;
    this.renderStart();
  }

  private changed(): void {
    const s = this.current();
    if ((s?.id ?? '') !== this.audioSong) {
      this.stop();
      this.audioSong = s?.id ?? '';
      if (this.audioUrl) URL.revokeObjectURL(this.audioUrl);
      this.audioUrl = s ? URL.createObjectURL(s.file) : '';
      if (s) this.audio.src = this.audioUrl;
      else this.audio.removeAttribute('src');
    }
    this.render();
    this.deps.onChange();
  }

  private async choose(file: File, scope: Scope): Promise<void> {
    if (this.analyzing) return;
    this.stop();
    this.analyzing = true;
    this.message = 'Das Lied wird untersucht …';
    this.changed();
    try {
      const analysis = await analyzeSong(file);
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      // Törn und Datum können sich während der Untersuchung geändert haben: es gilt der jetzige Stand
      const song: Song = { key: scope === 'day' ? `day:${this.date}` : this.toernKey, id, name: file.name, file, analysis, start: null, updatedAt: Date.now() };
      if (scope === 'day') {
        this.daySong = song;
        this.fresh = true;
      } else {
        this.toernSong = song;
      }
      this.message = '';
      await requestPersistence();
      await this.save(song);
    } catch (err) {
      this.message = err instanceof Error ? err.message : String(err);
    } finally {
      this.analyzing = false;
      this.changed();
    }
  }

  private async remove(): Promise<void> {
    const s = this.current();
    if (!s) return;
    if (s === this.daySong) {
      this.daySong = null;
      this.fresh = false;
    } else this.toernSong = null;
    this.message = '';
    this.changed();
    await deleteSong(s.key).catch(() => {});
  }

  private async save(song: Song | null): Promise<void> {
    if (!song) return;
    try {
      await putSong({ ...song, updatedAt: Date.now() });
    } catch {
      this.message = 'Das Lied konnte nicht gespeichert werden (Speicher voll?). Es gilt bis zum Schließen der App.';
      this.render();
    }
  }

  private setStart(start: number | null): void {
    if (this.daySong) this.daySong = { ...this.daySong, start };
    else if (this.toernSong) this.toernSong = { ...this.toernSong, start };
    this.changed();
  }

  /** Auf den nächsten Schlag rücken; beim Törn-Lied so, dass der Tageswechsel auf einer Takt-Eins liegt. */
  private snap(sec: number): number {
    const s = this.current();
    if (!s) return sec;
    const toern = isToernSong(s);
    let best = sec;
    let dist = 3;
    for (const b of s.analysis.beats) {
      if (toern && s.analysis.rhythmic && !b.bar) continue;
      const t = toern ? joinBefore(b.t) : b.t;
      if (Math.abs(t - sec) < dist) {
        dist = Math.abs(t - sec);
        best = t;
      }
    }
    return best;
  }

  private startSec(): number {
    const s = this.current();
    if (!s) return 0;
    // ohne Aufnahmen gibt es noch keinen Schnittplan
    if (this.plan) return this.plan.start;
    return isToernSong(s) ? (this.deps.continues(s)?.at ?? s.start ?? toernStart(s.analysis)) : (s.start ?? 0);
  }

  private togglePlay(): void {
    if (!this.audio.paused) {
      this.stop();
      return;
    }
    this.audio.currentTime = this.startSec();
    void this.audio.play().catch(() => {
      this.message = 'Das Lied lässt sich hier nicht abspielen.';
      this.render();
    });
  }

  private stop(): void {
    if (!this.audio.paused) this.audio.pause();
  }

  private render(): void {
    const s = this.current();
    const off = this.disabled || this.analyzing;
    const text = (id: string, t: string) => (this.q(id).textContent = t);
    text('song-toern-pick', this.toernSong ? '🎵 Anderes Lied für den Törn' : '🎵 Lied für den Törn wählen');
    text('song-day-pick', this.daySong ? 'Anderes Lied nur für heute' : 'Nur heute ein anderes Lied');
    for (const id of ['song-toern-pick', 'song-day-pick']) this.q(id).classList.toggle('disabled', off);
    // die Ausnahme erst anbieten, wenn es ein Törn-Lied gibt; ein Tageslied muss man immer ändern können
    this.q('song-day-pick').hidden = !this.toernSong && !this.daySong;
    // solange das Tageslied gilt, ist der Törn nicht dran
    this.q('song-toern-pick').hidden = !!this.daySong;
    for (const id of ['song-toern-input', 'song-day-input', 'song-start', 'song-play', 'song-auto', 'song-remove']) {
      this.q<HTMLInputElement | HTMLButtonElement>(id).disabled = off;
    }
    this.q('song-box').hidden = !s;
    text('song-name', s ? `🎵 ${s.name} · ${isToernSong(s) ? 'für den ganzen Törn' : 'nur heute'}` : '');
    this.q('song-remove').setAttribute('aria-label', s === this.daySong && this.toernSong ? 'Tageslied entfernen, wieder das Lied des Törns nehmen' : 'Lied entfernen');
    text('song-play', this.audio.paused ? '▶ Ab hier anhören' : '⏹ Anhalten');
    text(
      'song-status',
      this.message ||
        (!s
          ? 'Optional: ein Lied für alle Tage. Die Bildwechsel kommen auf den betonten Schlägen, Fotos stehen 3 bis 5 s. Ohne Lied bleibt der Film stumm.'
          : s.analysis.rhythmic
            ? `Rhythmus gefunden: ${Math.round(s.analysis.bpm)} Schläge pro Minute.`
            : 'Kein klarer Rhythmus gefunden. Die Bildwechsel kommen an den kräftigeren Stellen.'),
    );
    this.renderStart();
  }

  private renderStart(): void {
    const s = this.current();
    if (!s) return;
    const start = this.startSec();
    const film = this.plan?.filmSec ?? 0;
    const follows = isToernSong(s) ? this.deps.continues(s) : null;
    const range = this.q<HTMLInputElement>('song-start');
    range.hidden = !!follows;
    range.max = String(Math.max(0, s.analysis.duration - MIN_REST_SEC));
    range.value = String(start);
    this.q('song-auto').hidden = !!follows || s.start === null;
    this.q('song-start-text').textContent = follows
      ? `Geht bei ${clock(start)} weiter, wo der Film vom ${follows.label} aufhört.`
      : `Start im Lied: ${clock(start)} von ${clock(s.analysis.duration)}${s.start === null ? ' (Vorschlag)' : ''}`;
    this.drawWave(s, start, film);
  }

  /** Lautstärke des Lieds, der Teil im Film hervorgehoben */
  private drawWave(s: Song, start: number, film: number): void {
    const c = this.q<HTMLCanvasElement>('song-wave');
    const g = c.getContext('2d')!;
    const total = s.analysis.duration || 1;
    const n = 80;
    const w = c.width / n;
    g.clearRect(0, 0, c.width, c.height);
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) / n) * total;
      const e = s.analysis.energy[Math.min(s.analysis.energy.length - 1, Math.floor(t * 2))] ?? 0;
      const h = Math.max(6, e * c.height);
      g.fillStyle = t >= start && t < start + film ? '#ffb547' : '#3a6a94';
      g.fillRect(i * w + 1, (c.height - h) / 2, w - 2, h);
    }
  }
}
