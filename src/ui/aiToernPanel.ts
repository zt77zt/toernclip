import { aiAvailable, AiError, formatCost, loadAiSettings } from '../ai/haiku';
import type { BlogPost, ToernContext } from '../ai/toernTexts';
import type { Lang } from '../i18n';
import type { DayFilm, Toern } from '../store/db';
import { safeName } from '../store/backup';
import { canShareFile, downloadFile, shareFile } from '../share';
import type { CrewFunction, Yacht } from '../certificate/certificate';
import type { BoatKind } from '../render/boat';
import type { MapStyle } from '../render/routeCard';

export interface AiToernHost {
  toern(): Toern | null;
  days(): DayFilm[];
  skipperName(): string;
  /** Dankeschön-Text mit Link in der gewünschten Sprache, oder leer, wenn der Abspann aus ist */
  thanksLine(lang: Lang): string;
  defaultLang(): Lang;
  /** Daten für das Logbuch-PDF, die nicht an die KI gehen (volle Namen) */
  logbookExtras(): { skipperFull: string; crew: { name: string; fn: CrewFunction }[]; yacht: Yacht | null; boat: BoatKind | null; mapStyle: MapStyle };
  rename(name: string): Promise<void>;
  busy(): boolean;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const lib = () => import('../ai/toernTexts');

/** KI-Texte zum ganzen Törn: WhatsApp, Törnbericht, Social Media, Titel. */
export class AiToernPanel {
  private readonly box = $<HTMLDetailsElement>('ait-box');
  private readonly lang = $<HTMLSelectElement>('ait-lang');
  private readonly btns = ['ait-whatsapp', 'ait-blog', 'ait-social', 'ait-titles', 'ait-logbook'].map((id) => $<HTMLButtonElement>(id));
  private readonly status = $<HTMLElement>('ait-status');
  private readonly titleList = $<HTMLElement>('ait-title-list');
  private readonly out = $<HTMLTextAreaElement>('ait-out');
  private readonly actions = $<HTMLElement>('ait-actions');
  private readonly copyBtn = $<HTMLButtonElement>('ait-copy');
  private readonly shareBtn = $<HTMLButtonElement>('ait-share');
  private readonly htmlBtn = $<HTMLButtonElement>('ait-html');
  private working = false;
  private html = '';
  private htmlName = '';
  private langTouched = false;
  private readonly pdfRow = $<HTMLElement>('ait-pdf');
  private pdf: File | null = null;

  constructor(private readonly host: AiToernHost) {
    const [wa, blog, social, titles, logbook] = this.btns;
    logbook.onclick = () => void this.run('📓 Logbucheinträge werden geschrieben … (dauert meist 20 bis 40 Sekunden)', () => this.logbook());
    $<HTMLButtonElement>('ait-pdf-share').onclick = () => void this.sharePdf();
    $<HTMLButtonElement>('ait-pdf-download').onclick = () => this.pdf && downloadFile(this.pdf);
    wa.onclick = () => void this.run('💬 Nachricht wird geschrieben …', () => this.whatsapp());
    blog.onclick = () => void this.run('📝 Törnbericht wird geschrieben … (dauert meist 20 bis 40 Sekunden)', () => this.blog());
    social.onclick = () => void this.run('📱 Text wird geschrieben …', () => this.social());
    titles.onclick = () => void this.run('🏷️ Titel werden gesucht …', () => this.titles());
    this.lang.onchange = () => (this.langTouched = true);
    this.copyBtn.onclick = () => void this.copy();
    this.shareBtn.onclick = () => void this.share();
    this.htmlBtn.onclick = () => this.downloadHtml();
    window.addEventListener('online', () => this.refresh());
    window.addEventListener('offline', () => this.refresh());
    this.refresh();
  }

  private lastToern: string | null = null;

  refresh(): void {
    const t = this.host.toern();
    if ((t?.id ?? null) !== this.lastToern) {
      this.lastToern = t?.id ?? null;
      this.pdf = null;
      this.pdfRow.hidden = true;
      this.out.hidden = true;
      this.actions.hidden = true;
      this.htmlBtn.hidden = true;
      this.titleList.replaceChildren();
    }
    this.box.hidden = !aiAvailable() || !t;
    if (!this.langTouched) this.lang.value = this.host.defaultLang();
    const noDays = this.host.days().length === 0;
    const off = !navigator.onLine;
    for (const b of this.btns) b.disabled = this.working || this.host.busy() || off || noDays;
    if (!this.working) {
      if (off) this.show('Offline: Die KI-Texte brauchen Internet.');
      else if (noDays && t) this.show('Speichere zuerst mindestens einen Tagesfilm in diesem Törn.');
      else if (/Offline|Speichere zuerst/.test(this.status.textContent ?? '')) this.show('');
    }
  }

  private show(text: string, error = false): void {
    this.status.hidden = !text;
    this.status.textContent = text;
    this.status.classList.toggle('error', error);
    this.status.classList.toggle('hint', !error);
  }

  private ctx(): ToernContext {
    const toern = this.host.toern();
    if (!toern) throw new AiError('Kein Törn gewählt.');
    return { toern, days: this.host.days(), skipperName: this.host.skipperName() };
  }

  private get l(): Lang {
    return this.lang.value as Lang;
  }

  private get tone() {
    return loadAiSettings().tone;
  }

  private async run(label: string, f: () => Promise<string>): Promise<void> {
    if (this.working) return;
    this.working = true;
    this.refresh();
    this.show(label);
    try {
      this.show(await f());
    } catch (err) {
      console.error(err);
      this.show(err instanceof AiError ? err.message : `Fehler: ${err instanceof Error ? err.message : String(err)}`, true);
    } finally {
      this.working = false;
      this.refresh();
    }
  }

  private showText(text: string, html = '', htmlName = ''): void {
    this.titleList.replaceChildren();
    this.out.hidden = false;
    this.out.value = text;
    this.actions.hidden = false;
    this.html = html;
    this.htmlName = htmlName;
    this.htmlBtn.hidden = !html;
  }

  private async whatsapp(): Promise<string> {
    const { text, costUsd } = await (await lib()).crewMessage(this.ctx(), this.l, this.tone);
    const thanks = this.host.thanksLine(this.l);
    this.showText(thanks ? `${text}\n\n${thanks}` : text);
    return `Fertig (Kosten ${formatCost(costUsd)}). Du kannst den Text noch ändern, dann „Teilen“ → WhatsApp.`;
  }

  private async blog(): Promise<string> {
    const m = await lib();
    const c = this.ctx();
    const { post, costUsd }: { post: BlogPost; costUsd: number } = await m.blogPost(c, this.l, this.tone);
    const safe = safeName(c.toern.name.replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/ß/g, 'ss'));
    this.showText(m.blogAsText(post), m.blogAsHtml(post, c, this.l), `toernbericht-${safe}-${this.l}.html`);
    return `Fertig (Kosten ${formatCost(costUsd)}). Text zum Kopieren oder als HTML-Datei mit Etappentabelle.`;
  }

  private async social(): Promise<string> {
    const { text, costUsd } = await (await lib()).socialPost(this.ctx(), this.l, this.tone);
    this.showText(text);
    return `Fertig (Kosten ${formatCost(costUsd)}).`;
  }

  private async titles(): Promise<string> {
    const { titles, costUsd } = await (await lib()).titleIdeas(this.ctx(), this.l, this.tone);
    this.out.hidden = true;
    this.actions.hidden = true;
    this.htmlBtn.hidden = true;
    this.titleList.replaceChildren(
      ...titles.map((t) => {
        const box = document.createElement('div');
        box.className = 'ai-variant';
        const p = document.createElement('p');
        p.className = 'ai-variant-text';
        p.textContent = t;
        const b = document.createElement('button');
        b.className = 'btn btn-secondary small';
        b.type = 'button';
        b.textContent = 'Als Törnname übernehmen';
        b.onclick = async () => {
          await this.host.rename(t.slice(0, 60));
          this.show(`Törn heißt jetzt „${t.slice(0, 60)}“. Das ist der Titel im Gesamtfilm.`);
        };
        box.append(p, b);
        return box;
      }),
    );
    return `Fünf Vorschläge (Kosten ${formatCost(costUsd)}). Der Törnname ist der Titel des Gesamtfilms.`;
  }

  private async logbook(): Promise<string> {
    const m = await lib();
    const c = this.ctx();
    const { entries, costUsd } = await m.logbookEntries(c, this.l, this.tone);
    this.show('📓 PDF wird gezeichnet …');
    const { makeLogbook } = await import('../certificate/logbook');
    const x = this.host.logbookExtras();
    const base = { de: 'Toernlogbuch', pl: 'Dziennik-rejsu', en: 'Logbook' }[this.l];
    this.pdf = await makeLogbook({
      lang: this.l,
      toernName: c.toern.name,
      days: c.days,
      yacht: x.yacht,
      skipper: x.skipperFull,
      crew: x.crew,
      entries,
      boat: x.boat,
      mapStyle: x.mapStyle,
      fileBase: `${base}-${safeName(c.toern.name.replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/ß/g, 'ss'))}`,
    });
    this.pdfRow.hidden = false;
    const missing = c.days.filter((d) => !entries[d.date]).length;
    return (
      `Logbuch fertig: ${c.days.length + 1} Seiten, ${Math.round(this.pdf.size / 1024)} KB (Kosten ${formatCost(costUsd)}).` +
      (missing ? ` Bei ${missing} Tagen steht der eigene Tagestext.` : '')
    );
  }

  private async sharePdf(): Promise<void> {
    if (!this.pdf) return;
    if (!canShareFile(this.pdf)) return downloadFile(this.pdf);
    try {
      await shareFile(this.pdf);
    } catch {
      downloadFile(this.pdf);
    }
  }

  private async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.out.value);
      this.show('In die Zwischenablage kopiert.');
    } catch {
      this.out.select();
      this.show('Kopieren ging nicht automatisch. Der Text ist markiert, bitte lange drücken und „Kopieren“ wählen.');
    }
  }

  private async share(): Promise<void> {
    if (!navigator.share) return this.copy();
    try {
      await navigator.share({ text: this.out.value });
    } catch (err) {
      if ((err as Error).name !== 'AbortError') await this.copy();
    }
  }

  private downloadHtml(): void {
    if (!this.html) return;
    const doc = `<!DOCTYPE html>\n<html lang="${this.l}"><head><meta charset="utf-8"><title>${this.htmlName}</title></head><body>\n${this.html}\n</body></html>\n`;
    downloadFile(new File([doc], this.htmlName, { type: 'text/html' }));
    this.show(`„${this.htmlName}“ liegt im Ordner Download.`);
  }
}
