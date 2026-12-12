import type { Lang } from '../i18n';
import { CARRY_KEY, loadCarry, milesRows, milesTotals, milesYears } from '../miles/account';
import { canShareFile, downloadFile, shareFile } from '../share';
import type { SkipperSettings } from '../skipper';
import { listDays, listToerns, type DayFilm, type Toern } from '../store/db';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const PLACE_KEY = 'toernclip.milesPlace';

/** Meilenkonto: Summen über alle Törns, pro Jahr, mit PDF. */
export class MilesPanel {
  private readonly card = $<HTMLDetailsElement>('miles-card');
  private readonly sum = $('mi-sum');
  private readonly year = $<HTMLSelectElement>('mi-year');
  private readonly list = $<HTMLOListElement>('mi-list');
  private readonly carry = $<HTMLInputElement>('mi-carry');
  private readonly lang = $<HTMLSelectElement>('mi-lang');
  private readonly place = $<HTMLInputElement>('mi-place');
  private readonly btn = $<HTMLButtonElement>('mi-btn');
  private readonly pdfRow = $('mi-pdf');
  private data: { toern: Toern; days: DayFilm[] }[] = [];
  private file: File | null = null;

  constructor(private readonly host: { skipper: () => SkipperSettings; defaultLang: () => Lang }) {
    this.carry.value = loadCarry() ? String(loadCarry()) : '';
    this.place.value = localStorage.getItem(PLACE_KEY) ?? '';
    this.card.addEventListener('toggle', () => this.card.open && void this.refresh());
    this.year.onchange = () => this.show();
    this.carry.oninput = () => {
      const v = Math.max(0, Number(this.carry.value) || 0);
      if (v) localStorage.setItem(CARRY_KEY, String(v));
      else localStorage.removeItem(CARRY_KEY);
      this.show();
    };
    this.place.oninput = () => {
      localStorage.setItem(PLACE_KEY, this.place.value);
      this.clearPdf();
    };
    this.lang.onchange = () => {
      this.lang.dataset.touched = '1';
      this.clearPdf();
    };
    this.btn.onclick = () => void this.makePdf();
    $<HTMLButtonElement>('mi-share').onclick = () => void this.share();
    $<HTMLButtonElement>('mi-download').onclick = () => this.file && downloadFile(this.file);
  }

  /** Daten neu lesen (nach dem Speichern eines Tags oder beim Aufklappen). */
  async refresh(): Promise<void> {
    if (!this.card.open) return;
    const toerns = await listToerns();
    this.data = await Promise.all(toerns.map(async (toern) => ({ toern, days: await listDays(toern.id) })));
    const keep = this.year.value;
    const years = milesYears(this.data);
    this.year.replaceChildren(new Option('Alle Jahre', ''), ...years.map((y) => new Option(String(y), String(y))));
    this.year.value = years.map(String).includes(keep) ? keep : '';
    if (!this.lang.dataset.touched) this.lang.value = this.host.defaultLang();
    this.show();
  }

  private selectedYear(): number | null {
    return this.year.value ? Number(this.year.value) : null;
  }

  private carryNm(): number {
    return this.selectedYear() === null ? loadCarry() : 0;
  }

  private show(): void {
    this.clearPdf();
    const rows = milesRows(this.data, this.selectedYear());
    const tot = milesTotals(rows, this.carryNm());
    const n = (x: number) => x.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const box = (big: string, small: string) => {
      const d = document.createElement('div');
      const b = document.createElement('b');
      b.textContent = big;
      const s = document.createElement('span');
      s.textContent = small;
      d.append(b, s);
      return d;
    };
    this.sum.replaceChildren(
      box(`${n(tot.nm)} sm`, this.carryNm() ? `Seemeilen (inkl. ${n(this.carryNm())} sm Übertrag)` : 'Seemeilen'),
      box(String(tot.days), `${tot.days === 1 ? 'Tag' : 'Tage'} auf See · ${tot.toerns} ${tot.toerns === 1 ? 'Törn' : 'Törns'}`),
      box(`${Math.round(tot.hours)} h`, 'unterwegs'),
      box(`${Math.round(tot.nightHours)} h`, 'nachts'),
    );
    const fmt = (iso: string) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
      return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
    };
    this.list.replaceChildren(
      ...rows.map((r) => {
        const li = document.createElement('li');
        const name = document.createElement('span');
        name.textContent = r.name;
        const nm = document.createElement('span');
        nm.className = 'nm';
        nm.textContent = r.gpxDays ? `${n(r.nm)} sm` : 'ohne GPX';
        const when = document.createElement('span');
        when.className = 'when';
        const missing = r.days - r.gpxDays;
        when.textContent =
          `${r.from === r.to ? fmt(r.from) : `${fmt(r.from)} – ${fmt(r.to)}`} · ${r.days} ${r.days === 1 ? 'Tag' : 'Tage'}` +
          (r.nightHours >= 0.5 ? ` · ${Math.round(r.nightHours)} h nachts` : '') +
          (missing && r.gpxDays ? ` · ${missing} ohne GPX` : '');
        li.append(name, nm, when);
        return li;
      }),
    );
    if (!rows.length) {
      const li = document.createElement('li');
      li.textContent = 'Noch keine gespeicherten Tage.';
      this.list.append(li);
    }
    this.btn.disabled = !rows.length && !this.carryNm();
  }

  private clearPdf(): void {
    this.file = null;
    $('mi-err').hidden = true;
    this.pdfRow.hidden = true;
  }

  private async makePdf(): Promise<void> {
    this.btn.disabled = true;
    const old = this.btn.textContent;
    this.btn.textContent = '⏳ PDF wird erstellt …';
    try {
      const { makeMilesPdf } = await import('../miles/milesPdf');
      const year = this.selectedYear();
      const rows = milesRows(this.data, year);
      const lang = this.lang.value as Lang;
      const fileName = { de: 'Meilenkonto', pl: 'Konto-mil', en: 'Mileage-log' }[lang];
      this.file = await makeMilesPdf({
        lang,
        year,
        rows,
        totals: milesTotals(rows, this.carryNm()),
        carryNm: this.carryNm(),
        skipper: this.host.skipper(),
        place: this.place.value,
        fileBase: `${fileName}${year ? '-' + year : ''}`,
      });
      this.pdfRow.hidden = false;
    } catch (err) {
      console.error(err);
      const e = $('mi-err');
      e.textContent = 'PDF konnte nicht erstellt werden: ' + (err instanceof Error ? err.message : String(err));
      e.hidden = false;
    } finally {
      this.btn.textContent = old;
      this.btn.disabled = false;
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
