import { CREW_FUNCTIONS, EMPTY_YACHT, makeCertificate, type CrewFunction, type Yacht } from '../certificate/certificate';
import type { Lang } from '../i18n';
import { mergeRoutes, type RouteData } from '../route/gpx';
import { putToern, type DayFilm, type Toern } from '../store/db';
import type { SkipperSettings } from '../skipper';
import { canShareFile, downloadFile, shareFile } from '../share';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Meilennachweis: Yachtdaten pro Törn, Name, Funktion und Tage, dann PDF erstellen. */
export class CertPanel {
  private toern: Toern | null = null;
  private days: DayFilm[] = [];
  private file: File | null = null;
  private saveTimer = 0;
  private readonly yachtEls: Record<keyof Yacht, HTMLInputElement> = {
    name: $('y-name'),
    type: $('y-type'),
    length: $('y-length'),
    flag: $('y-flag'),
    port: $('y-port'),
  };
  private readonly name = $<HTMLInputElement>('c-name');
  private readonly fn = $<HTMLSelectElement>('c-fn');
  private readonly lang = $<HTMLSelectElement>('c-lang');
  private readonly place = $<HTMLInputElement>('c-place');
  private readonly dayBox = $<HTMLDivElement>('c-days');
  private readonly btn = $<HTMLButtonElement>('c-btn');
  private readonly status = $<HTMLParagraphElement>('c-status');
  private readonly result = $<HTMLDivElement>('c-result');
  private readonly shareBtn = $<HTMLButtonElement>('c-share');

  constructor(
    private readonly getSkipper: () => SkipperSettings,
    private readonly setBusy: (b: boolean) => void,
    private readonly isBusy: () => boolean,
  ) {
    for (const el of Object.values(this.yachtEls)) el.addEventListener('input', () => this.saveYachtSoon());
    this.btn.addEventListener('click', () => void this.create());
    this.shareBtn.addEventListener('click', async () => {
      if (!this.file) return;
      try {
        await shareFile(this.file);
      } catch (err) {
        this.status.textContent = `Teilen fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`;
      }
    });
    $('c-download').addEventListener('click', () => this.file && downloadFile(this.file));
    for (const el of [this.name, this.fn, this.lang, this.place]) el.addEventListener('input', () => this.clearResult());
  }

  /** Neuer Törn gewählt oder Tage geändert. */
  set(toern: Toern | null, days: DayFilm[], filmLang: Lang): void {
    const changed = toern?.id !== this.toern?.id;
    this.toern = toern;
    this.days = days;
    if (changed) {
      const y = { ...EMPTY_YACHT, ...(toern?.yacht ?? {}) };
      for (const k of Object.keys(this.yachtEls) as (keyof Yacht)[]) this.yachtEls[k].value = y[k];
      this.lang.value = filmLang;
      this.clearResult();
    }
    const lastDest = [...days].reverse().find((d) => d.dest.trim())?.dest.trim() ?? '';
    this.place.placeholder = lastDest || 'z. B. Hafen der Rückgabe';
    this.renderDays();
    this.btn.disabled = !toern || days.length === 0;
  }

  private renderDays(): void {
    const fmt = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
    this.dayBox.replaceChildren(
      ...this.days.map((d) => {
        const lab = document.createElement('label');
        const cb = Object.assign(document.createElement('input'), { type: 'checkbox', checked: true, value: d.id });
        cb.addEventListener('change', () => this.clearResult());
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d.date);
        const date = m ? fmt.format(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : d.date;
        const route = [d.start, d.dest].filter((x) => x.trim()).join(' → ');
        const nm = d.route ? ` · ${d.route.distanceNm.toLocaleString('de-DE', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} sm` : '';
        lab.append(cb, document.createTextNode(`${date}${route ? ' ' + route : ''}${nm}`));
        return lab;
      }),
    );
    if (this.days.length === 0) this.dayBox.textContent = 'Noch keine Tagesfilme in diesem Törn.';
  }

  private saveYachtSoon(): void {
    this.clearResult();
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.saveYacht(), 400);
  }

  private async saveYacht(): Promise<void> {
    if (!this.toern) return;
    const y = {} as Yacht;
    for (const k of Object.keys(this.yachtEls) as (keyof Yacht)[]) y[k] = this.yachtEls[k].value;
    this.toern.yacht = y;
    await putToern(this.toern);
  }

  private clearResult(): void {
    this.file = null;
    this.result.hidden = true;
  }

  private async create(): Promise<void> {
    if (!this.toern || this.isBusy()) return;
    const crewName = this.name.value.trim();
    if (!crewName) {
      this.status.textContent = 'Bitte den Namen eintragen, für den der Nachweis ist.';
      this.name.focus();
      return;
    }
    const chosen = new Set(Array.from(this.dayBox.querySelectorAll<HTMLInputElement>('input:checked')).map((c) => c.value));
    const days = this.days.filter((d) => chosen.has(d.id));
    if (days.length === 0) {
      this.status.textContent = 'Bitte mindestens einen Tag auswählen.';
      return;
    }
    clearTimeout(this.saveTimer);
    await this.saveYacht();
    this.setBusy(true);
    this.status.textContent = 'PDF wird erstellt …';
    try {
      const routes = days.map((d) => d.route).filter((r): r is RouteData => !!r && r.points.length >= 2);
      const merged = routes.length ? mergeRoutes(routes) : null;
      const fn = (CREW_FUNCTIONS as string[]).includes(this.fn.value) ? (this.fn.value as CrewFunction) : 'crew';
      this.file = await makeCertificate({
        lang: this.lang.value as Lang,
        crewName,
        fn,
        toernName: this.toern.name,
        days: days.map((d) => ({
          date: d.date,
          from: d.start.trim(),
          to: d.dest.trim(),
          nm: d.route ? d.route.distanceNm : null,
          underwaySec: d.route?.durationSec ?? null,
          nightSec: d.route?.nightSec ?? null,
          route: d.route,
        })),
        yacht: this.toern.yacht ?? EMPTY_YACHT,
        skipper: this.getSkipper(),
        place: this.place.value.trim() || this.place.placeholder.replace(/^z\. B\. .*/, ''),
        issued: new Date(),
        route: merged?.route ?? null,
        dayEnds: merged?.dayEnds ?? [],
        boat: this.toern.boat ?? (localStorage.getItem('toernclip.boat') === 'cat' ? 'cat' : 'mono'),
      });
      const sk = this.getSkipper();
      const missing = [!sk.signature && 'Unterschrift', !this.toern.yacht?.name.trim() && 'Yachtname'].filter(Boolean);
      this.status.textContent =
        `✅ ${this.file.name} (${Math.max(1, Math.round(this.file.size / 1024))} KB) ist fertig.` +
        (missing.length ? ` Hinweis: ${missing.join(' und ')} fehlt noch (Einstellungen bzw. Yacht oben).` : '');
      this.shareBtn.hidden = !canShareFile(this.file);
      this.result.hidden = false;
    } catch (err) {
      console.error(err);
      this.status.textContent = `Fehler: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      this.setBusy(false);
    }
  }

  setDisabled(b: boolean): void {
    this.btn.disabled = b || !this.toern || this.days.length === 0;
  }
}
