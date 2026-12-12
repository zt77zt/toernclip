import type { Lang } from '../i18n';
import { shortNames } from '../render/crewCard';
import { canShareFile, downloadFile, shareFile } from '../share';
import { safeName } from '../store/backup';
import type { Toern } from '../store/db';
import { fairShare } from '../certificate/galley';

export interface GalleyHost {
  toern(): Toern | null;
  /** volle Namen der Crew ohne Skipper */
  crew(): string[];
  skipperName(): string;
  defaultLang(): Lang;
  /** erster gespeicherter Tag des Törns, falls vorhanden */
  firstDate(): string | null;
}

interface GalleySettings {
  days: number;
  breakfast: boolean;
  cook: number;
  wash: number;
  breakfastN: number;
  spare: boolean;
}

const KEY = 'toernclip.galley';
const DEFAULTS: GalleySettings = { days: 7, breakfast: true, cook: 2, wash: 1, breakfastN: 1, spare: true };
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function load(): GalleySettings {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<GalleySettings>) };
  } catch {
    return { ...DEFAULTS };
  }
}

const range = (s: { min: number; max: number }) => (s.min === s.max ? `${s.min}` : `${s.min}–${s.max}`);

/** Kombüsenplan zum Ausdrucken: Einstellungen, Vorschau der fairen Verteilung, PDF. */
export class GalleyPanel {
  private readonly start = $<HTMLInputElement>('gal-start');
  private readonly days = $<HTMLInputElement>('gal-days');
  private readonly breakfast = $<HTMLInputElement>('gal-breakfast');
  private readonly bN = $<HTMLInputElement>('gal-bn');
  private readonly cook = $<HTMLInputElement>('gal-cook');
  private readonly wash = $<HTMLInputElement>('gal-wash');
  private readonly spare = $<HTMLInputElement>('gal-spare');
  private readonly lang = $<HTMLSelectElement>('gal-lang');
  private readonly btn = $<HTMLButtonElement>('gal-btn');
  private readonly info = $<HTMLElement>('gal-info');
  private readonly row = $<HTMLElement>('gal-pdf');
  private file: File | null = null;
  private lastToern: string | null = null;
  private langTouched = false;

  constructor(private readonly host: GalleyHost) {
    const s = load();
    this.days.value = String(s.days);
    this.breakfast.checked = s.breakfast;
    this.bN.value = String(s.breakfastN);
    this.cook.value = String(s.cook);
    this.wash.value = String(s.wash);
    this.spare.checked = s.spare;
    for (const el of [this.days, this.bN, this.cook, this.wash, this.breakfast, this.spare, this.start]) {
      el.addEventListener('input', () => this.changed());
      el.addEventListener('change', () => this.changed());
    }
    this.lang.onchange = () => {
      this.langTouched = true;
      this.changed();
    };
    this.btn.onclick = () => void this.make();
    $<HTMLButtonElement>('gal-share').onclick = () => void this.share();
    $<HTMLButtonElement>('gal-download').onclick = () => this.file && downloadFile(this.file);
    this.refresh();
  }

  private num(el: HTMLInputElement, min: number, max: number, def: number): number {
    const n = Math.round(Number(el.value));
    return Number.isFinite(n) && n >= min ? Math.min(max, n) : def;
  }

  private settings(): GalleySettings {
    return {
      days: this.num(this.days, 1, 21, 7),
      breakfast: this.breakfast.checked,
      breakfastN: this.num(this.bN, 1, 4, 1),
      cook: this.num(this.cook, 1, 4, 2),
      wash: this.num(this.wash, 1, 4, 1),
      spare: this.spare.checked,
    };
  }

  private changed(): void {
    localStorage.setItem(KEY, JSON.stringify(this.settings()));
    this.file = null;
    this.row.hidden = true;
    this.refresh();
  }

  private names(): string[] {
    const crew = this.host.crew();
    return shortNames(crew, [this.host.skipperName()]);
  }

  /** Neu bei Törn- oder Crewwechsel: Startdatum, Sprache, Vorschau. */
  refresh(): void {
    const t = this.host.toern();
    if ((t?.id ?? null) !== this.lastToern) {
      this.lastToern = t?.id ?? null;
      this.start.value = this.host.firstDate() ?? new Date().toISOString().slice(0, 10);
      this.file = null;
      this.row.hidden = true;
    }
    if (!this.langTouched) this.lang.value = this.host.defaultLang();
    this.bN.disabled = !this.breakfast.checked;
    const s = this.settings();
    const n = this.names().length;
    this.btn.disabled = !t || n === 0;
    if (!t) this.info.textContent = 'Wähle zuerst einen Törn.';
    else if (n === 0) this.info.textContent = 'Trag zuerst die Crew ein (ohne dich als Skipper).';
    else {
      const parts = [
        ...(s.breakfast ? [`${range(fairShare(s.days * s.breakfastN, n))}× Frühstück`] : []),
        `${range(fairShare(s.days * s.cook, n))}× Kochen`,
        `${range(fairShare(s.days * s.wash, n))}× Spülen`,
      ];
      const total = fairShare(s.days * ((s.breakfast ? s.breakfastN : 0) + s.cook + s.wash), n);
      this.info.textContent = `Bei ${s.days} Tagen und ${n} Leuten übernimmt jeder ${parts.join(', ')} (${range(total)} Dienste).`;
    }
  }

  private async make(): Promise<void> {
    const t = this.host.toern();
    if (!t) return;
    this.btn.disabled = true;
    try {
      const s = this.settings();
      const lang = this.lang.value as Lang;
      const { makeGalley } = await import('../certificate/galley');
      const y = t.yacht;
      const base = { de: 'Kombuesenplan', pl: 'Grafik-kambuza', en: 'Galley-rota' }[lang];
      this.file = await makeGalley({
        lang,
        toernName: t.name,
        yacht: [y?.name, y?.type].filter(Boolean).join(' · '),
        names: this.names(),
        start: /^\d{4}-\d{2}-\d{2}$/.test(this.start.value) ? this.start.value : new Date().toISOString().slice(0, 10),
        days: s.days,
        breakfast: s.breakfast,
        spare: s.spare ? 1 : 0,
        perDay: { breakfast: s.breakfastN, cook: s.cook, wash: s.wash },
        fileBase: `${base}-${safeName(t.name.replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/ß/g, 'ss'))}`,
      });
      this.row.hidden = false;
    } catch (err) {
      console.error(err);
      this.info.textContent = `Fehler: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      this.refresh();
    }
  }

  private async share(): Promise<void> {
    if (!this.file) return;
    if (!canShareFile(this.file)) return downloadFile(this.file);
    try {
      await shareFile(this.file);
    } catch {
      downloadFile(this.file);
    }
  }
}
