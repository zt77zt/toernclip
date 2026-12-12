import { CREW_FUNCTIONS, EMPTY_YACHT, makeCertificate, type CrewFunction, type Yacht } from '../certificate/certificate';
import type { Lang } from '../i18n';
import { mergeRoutes, type RouteData } from '../route/gpx';
import { putToern, type DayFilm, type Toern } from '../store/db';
import type { SkipperSettings } from '../skipper';
import { canShareFile, downloadFile } from '../share';
import type { CrewMember } from '../render/crewCard';
import { mapStyleOf } from '../render/routeCard';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Meilennachweis: Yachtdaten pro Törn, Name, Funktion und Tage, dann PDF erstellen. */
export class CertPanel {
  private toern: Toern | null = null;
  private days: DayFilm[] = [];
  private files: File[] = [];
  private crew: CrewMember[] = [];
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
  private readonly pick = $<HTMLSelectElement>('c-pick');
  private readonly pickBox = $('c-pick-box');
  private readonly allBtn = $<HTMLButtonElement>('c-all');

  constructor(
    private readonly getSkipper: () => SkipperSettings,
    private readonly setBusy: (b: boolean) => void,
    private readonly isBusy: () => boolean,
  ) {
    for (const el of Object.values(this.yachtEls)) el.addEventListener('input', () => this.saveYachtSoon());
    this.btn.addEventListener('click', () => void this.create(false));
    this.allBtn.addEventListener('click', () => void this.create(true));
    this.pick.addEventListener('change', () => {
      const m = this.crew[Number(this.pick.value)];
      if (m) {
        this.name.value = m.name;
        this.fn.value = m.fn;
      }
      this.clearResult();
    });
    this.shareBtn.addEventListener('click', async () => {
      if (!this.files.length) return;
      try {
        await navigator.share({ files: this.files, title: this.files.length === 1 ? this.files[0].name : 'Meilennachweise' });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        this.status.textContent = `Teilen fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`;
      }
    });
    $('c-download').addEventListener('click', () => {
      // mehrere Dateien nacheinander, sonst blockiert Chrome manche Downloads
      this.files.forEach((f, i) => setTimeout(() => downloadFile(f), i * 700));
    });
    for (const el of [this.name, this.fn, this.lang, this.place]) el.addEventListener('input', () => this.clearResult());
  }

  /** Crew-Liste geändert (Auswahl „Aus der Crew“ und Knopf „Für die ganze Crew“). */
  setCrew(crew: CrewMember[]): void {
    this.crew = crew;
    this.pick.replaceChildren(
      Object.assign(document.createElement('option'), { value: '', textContent: '– Name selbst eingeben –' }),
      ...crew.map((m, i) => Object.assign(document.createElement('option'), { value: String(i), textContent: m.name })),
    );
    this.pickBox.hidden = crew.length === 0;
    this.allBtn.hidden = crew.length < 2;
    this.allBtn.textContent = `📄 Für die ganze Crew erstellen (${crew.length})`;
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
    this.files = [];
    this.result.hidden = true;
  }

  private async create(all: boolean): Promise<void> {
    if (!this.toern || this.isBusy()) return;
    const crewName = this.name.value.trim();
    if (!all && !crewName) {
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
      const people = all ? this.crew : [{ name: crewName, fn }];
      this.files = [];
      for (const [i, person] of people.entries()) {
        if (all) this.status.textContent = `PDF ${i + 1} von ${people.length} wird erstellt …`;
        this.files.push(await this.makeOne(person.name, person.fn, days, merged));
      }
      const sk = this.getSkipper();
      const missing = [!sk.signature && 'Unterschrift', !this.toern.yacht?.name.trim() && 'Yachtname'].filter(Boolean);
      const what = this.files.length === 1 ? `${this.files[0].name} ist fertig.` : `${this.files.length} Meilennachweise sind fertig.`;
      this.status.textContent = `✅ ${what}` + (missing.length ? ` Hinweis: ${missing.join(' und ')} ${missing.length > 1 ? 'fehlen' : 'fehlt'} noch (Einstellungen bzw. Yacht oben).` : '');
      this.shareBtn.hidden = !this.files.every((f) => canShareFile(f)) || !(navigator.canShare?.({ files: this.files }) ?? false);
      $('c-download').textContent = this.files.length > 1 ? `⬇️ Alle speichern (${this.files.length})` : '⬇️ Speichern';
      this.result.hidden = false;
    } catch (err) {
      console.error(err);
      this.status.textContent = `Fehler: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      this.setBusy(false);
    }
  }

  private makeOne(crewName: string, fn: CrewFunction, days: DayFilm[], merged: { route: RouteData; dayEnds: number[] } | null): Promise<File> {
    const toern = this.toern!;
    return makeCertificate({
        lang: this.lang.value as Lang,
        crewName,
        fn,
        toernName: toern.name,
        days: days.map((d) => ({
          date: d.date,
          from: d.start.trim(),
          to: d.dest.trim(),
          nm: d.route ? d.route.distanceNm : null,
          underwaySec: d.route?.durationSec ?? null,
          nightSec: d.route?.nightSec ?? null,
          route: d.route,
        })),
        yacht: toern.yacht ?? EMPTY_YACHT,
        skipper: this.getSkipper(),
        place: this.place.value.trim() || this.place.placeholder.replace(/^z\. B\. .*/, ''),
        issued: new Date(),
        route: merged?.route ?? null,
        dayEnds: merged?.dayEnds ?? [],
        boat: toern.boat ?? (localStorage.getItem('toernclip.boat') === 'cat' ? 'cat' : 'mono'),
        mapStyle: mapStyleOf(toern),
      });
  }

  setDisabled(b: boolean): void {
    this.btn.disabled = b || !this.toern || this.days.length === 0;
    this.allBtn.disabled = this.btn.disabled;
  }
}
