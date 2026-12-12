import type { DayVariant } from '../ai/dayTexts';
import { weatherForAi } from '../weather';
import { aiAvailable, AiError, formatCost, imagePart, loadAiSettings, saveAiSettings, TONES, type ImagePart, type Tone } from '../ai/haiku';
import type { FilmLangs } from '../i18n';
import type { DayInfo } from '../render/cards';
import { avgKn, type RouteData } from '../route/gpx';

/** Die eigentliche KI-Logik (mit zod und SDK) wird erst bei Bedarf geladen. */
const texts = () => import('../ai/dayTexts');

export interface AiMedia {
  kind: 'photo' | 'clip';
  file: File;
  thumbUrl: string;
  caption: string;
  ready: boolean;
}

/** Was der KI-Helfer von der App braucht */
export interface AiHost {
  day(): DayInfo;
  setDayText(text: string): void;
  media(): AiMedia[];
  setCaptions(captions: string[]): void;
  route(): RouteData | null;
  langs(): FilmLangs;
  toernId(): string | null;
  busy(): boolean;
  /** Wie viele Aufnahmen noch in den Tagesfilm passen */
  room(): number;
  addPhotos(files: File[]): void;
  /** Elemente des Tagesfilms in Reihenfolge (Titel, Route, Aufnahmen, Schluss) */
  filmElements(): { label: string; text: string; src: Blob | string | null }[];
  transitionIds(): { ids: string[]; names: Record<string, string> };
  transitionStyle(): string;
  applyTransitions(picks: { id: string; why: string }[]): void;
}

const PICK_MAX = 30;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class AiPanel {
  private readonly card = $<HTMLElement>('ai-card');
  private readonly keywords = $<HTMLTextAreaElement>('ai-keywords');
  private readonly tone = $<HTMLSelectElement>('ai-tone');
  private readonly suggestBtn = $<HTMLButtonElement>('ai-suggest');
  private readonly translateBtn = $<HTMLButtonElement>('ai-translate');
  private readonly status = $<HTMLElement>('ai-status');
  private readonly variantsBox = $<HTMLElement>('ai-variants');
  private readonly undoBtn = $<HTMLButtonElement>('ai-undo');
  private readonly factBtn = $<HTMLButtonElement>('ai-fact');
  private readonly keyInput = $<HTMLInputElement>('ai-key');
  private readonly testBtn = $<HTMLButtonElement>('ai-test');
  private readonly clearBtn = $<HTMLButtonElement>('ai-key-clear');
  private readonly settingsStatus = $<HTMLElement>('ai-settings-status');
  private readonly costLine = $<HTMLElement>('ai-cost');
  private readonly pickInput = $<HTMLInputElement>('ai-pick-input');
  private readonly pickLabel = $<HTMLLabelElement>('ai-pick-label');
  private readonly pickGrid = $<HTMLElement>('ai-pick-grid');
  private readonly pickApply = $<HTMLButtonElement>('ai-pick-apply');
  private readonly transBtn = $<HTMLButtonElement>('ai-trans');
  private readonly transStatus = $<HTMLElement>('ai-trans-status');
  private pickFiles: File[] = [];
  private pickUrls: string[] = [];
  /** gewählte Fotos (Index in pickFiles) in Filmreihenfolge */
  private picked: number[] = [];
  private pickWhy = new Map<number, string>();
  private working = false;
  private undo: { dayText: string; captions: string[] } | null = null;

  constructor(private readonly host: AiHost) {
    for (const t of TONES) this.tone.add(new Option(t.label, t.id));
    this.tone.value = loadAiSettings().tone;
    this.tone.onchange = () => {
      const s = loadAiSettings();
      s.tone = this.tone.value as Tone;
      saveAiSettings(s);
    };
    this.keywords.value = localStorage.getItem('toernclip.ai.keywords') ?? '';
    this.keywords.oninput = () => localStorage.setItem('toernclip.ai.keywords', this.keywords.value);

    this.keyInput.value = loadAiSettings().key;
    this.keyInput.onchange = () => {
      const s = loadAiSettings();
      s.key = this.keyInput.value.trim();
      saveAiSettings(s);
      this.settingsStatus.textContent = s.key ? 'Gespeichert. Tippe auf „Verbindung testen“.' : '';
      this.refresh();
      window.dispatchEvent(new Event('toernclip-ai'));
    };
    this.clearBtn.onclick = () => {
      const s = loadAiSettings();
      s.key = '';
      saveAiSettings(s);
      this.keyInput.value = '';
      this.settingsStatus.textContent = 'Schlüssel gelöscht. Der KI-Helfer ist aus.';
      this.refresh();
      window.dispatchEvent(new Event('toernclip-ai'));
    };
    this.testBtn.onclick = () => void this.test();
    this.suggestBtn.onclick = () => void this.suggest();
    this.translateBtn.onclick = () => void this.translate();
    this.factBtn.onclick = () => void this.fact();
    this.undoBtn.onclick = () => this.doUndo();
    this.pickInput.onchange = () => {
      const files = Array.from(this.pickInput.files ?? []).filter((f) => f.type.startsWith('image/') || f.type === '');
      this.pickInput.value = '';
      if (files.length) void this.pick(files);
    };
    this.pickApply.onclick = () => this.applyPicks();
    this.transBtn.onclick = () => void this.transitions();
    window.addEventListener('online', () => this.refresh());
    window.addEventListener('offline', () => this.refresh());
    this.refresh();
  }

  /** Neuer Tag: Stichworte und alte Vorschläge leeren. */
  reset(): void {
    this.clearPicks();
    this.keywords.value = '';
    localStorage.removeItem('toernclip.ai.keywords');
    this.variantsBox.replaceChildren();
    this.undo = null;
    this.undoBtn.hidden = true;
    this.show('');
    this.transStatus.hidden = true;
  }

  /** Sichtbarkeit und Knöpfe an den Zustand anpassen (Schlüssel, Netz, Filmsprache, Aufnahmen). */
  refresh(): void {
    const on = aiAvailable();
    this.card.hidden = !on;
    this.clearBtn.disabled = !on;
    this.testBtn.disabled = !on || this.working;
    const offline = !navigator.onLine;
    const busy = this.working || this.host.busy();
    this.suggestBtn.disabled = busy || offline;
    this.pickInput.disabled = busy || offline;
    this.pickLabel.classList.toggle('disabled', busy || offline);
    this.pickApply.disabled = busy;
    this.translateBtn.hidden = !this.host.langs().second;
    this.transBtn.hidden = !on;
    if (!on) this.transStatus.hidden = true;
    this.transBtn.disabled = busy || offline || this.host.filmElements().length < 2;
    this.translateBtn.disabled = busy || offline;
    const d = this.host.day();
    this.factBtn.disabled = busy || offline || !(d.bay.trim() || d.dest.trim());
    if (offline && on && !this.working) this.show('Offline: Der KI-Helfer braucht Internet, alles andere geht weiter.');
    const s = loadAiSettings();
    const id = this.host.toernId();
    this.costLine.textContent =
      `Bisher verbraucht: ${formatCost(s.spentUsd)}` + (id && s.perToern[id] ? `, davon in diesem Törn ${formatCost(s.perToern[id])}` : '') + '.';
  }

  private show(text: string, error = false): void {
    this.status.hidden = !text;
    this.status.textContent = text;
    this.status.classList.toggle('error', error);
    this.status.classList.toggle('hint', !error);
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

  private async transitions(): Promise<void> {
    if (this.working) return;
    this.working = true;
    this.refresh();
    const say = (t: string, error = false) => {
      this.transStatus.hidden = !t;
      this.transStatus.textContent = t;
      this.transStatus.classList.toggle('error', error);
      this.transStatus.classList.toggle('hint', !error);
    };
    say('✨ Die Bilder werden angeschaut …');
    try {
      const els = this.host.filmElements();
      const elements = [];
      for (const e of els) {
        elements.push({ label: e.label, text: e.text, image: e.src ? await imagePart(e.src, 384).catch(() => null) : null });
      }
      const { ids, names } = this.host.transitionIds();
      const { cuts, costUsd } = await (await texts()).suggestTransitions({
        elements,
        ids,
        names,
        facts: this.facts(),
        keywords: this.keywords.value,
        styleName: this.host.transitionStyle(),
        toernId: this.host.toernId(),
      });
      this.host.applyTransitions(cuts);
      say(`${cuts.length} Übergänge gewählt (Kosten ${formatCost(costUsd)}). Sie sind festgelegt (✋), du kannst jeden noch ändern.`);
    } catch (err) {
      console.error(err);
      say(err instanceof AiError ? err.message : `Fehler: ${err instanceof Error ? err.message : String(err)}`, true);
    } finally {
      this.working = false;
      this.refresh();
    }
  }

  private async test(): Promise<void> {
    this.settingsStatus.textContent = 'Teste …';
    try {
      const { ok, costUsd } = await (await texts()).testConnection();
      this.settingsStatus.textContent = ok ? `✅ Verbindung klappt (Kosten ${formatCost(costUsd)}).` : 'Antwort erhalten, aber unerwartet.';
    } catch (err) {
      this.settingsStatus.textContent = `⚠️ ${err instanceof Error ? err.message : String(err)}`;
    }
    this.refresh();
  }

  private facts() {
    const d = this.host.day();
    const r = this.host.route();
    return {
      date: d.date,
      start: d.start.trim(),
      dest: d.dest.trim(),
      bay: d.bay.trim(),
      nm: r ? r.distanceNm : null,
      hours: r?.durationSec ? r.durationSec / 3600 : null,
      avgKn: r ? avgKn(r) : null,
      maxKn: r?.maxKn ?? null,
      nightHours: r?.nightSec ? r.nightSec / 3600 : null,
      weather: weatherForAi(d.weather),
    };
  }

  private async suggest(): Promise<void> {
    await this.run('✨ Vorschläge werden geschrieben … (dauert meist 5 bis 15 Sekunden)', async () => {
      const media = this.host.media();
      const images: (ImagePart | null)[] = [];
      for (const m of media) {
        const src = m.kind === 'photo' ? m.file : m.thumbUrl;
        images.push(m.ready && src ? await imagePart(src).catch(() => null) : null);
      }
      const { variants, costUsd } = await (await texts()).suggestDayTexts({
        facts: this.facts(),
        keywords: this.keywords.value,
        media: media.map((m, n) => ({ kind: m.kind, caption: m.caption, image: images[n] })),
        langs: this.host.langs(),
        tone: this.tone.value as Tone,
        toernId: this.host.toernId(),
      });
      this.renderVariants(variants);
      return `Drei Vorschläge (Kosten ${formatCost(costUsd)}). Tippe auf „Übernehmen“, danach kannst du alles ändern.`;
    });
  }

  private clearPicks(): void {
    for (const u of this.pickUrls) URL.revokeObjectURL(u);
    this.pickFiles = [];
    this.pickUrls = [];
    this.picked = [];
    this.pickWhy.clear();
    this.pickGrid.replaceChildren();
    this.pickApply.hidden = true;
  }

  private async pick(files: File[]): Promise<void> {
    const room = this.host.room();
    if (room <= 0) {
      this.show('Der Tag hat schon 10 Aufnahmen. Entferne erst welche, dann kann ich auswählen.', true);
      return;
    }
    this.clearPicks();
    const extra = files.length - PICK_MAX;
    this.pickFiles = files.slice(0, PICK_MAX);
    this.pickUrls = this.pickFiles.map((f) => URL.createObjectURL(f));
    this.renderPicks();
    await this.run(`📷 ${this.pickFiles.length} Fotos werden angeschaut …`, async () => {
      const images: ImagePart[] = [];
      for (let i = 0; i < this.pickFiles.length; i++) {
        this.show(`📷 Fotos vorbereiten … ${i + 1} von ${this.pickFiles.length}`);
        images.push(await imagePart(this.pickFiles[i], 512));
      }
      this.show('📷 Die KI wählt aus … (dauert meist 10 bis 20 Sekunden)');
      const { picks, costUsd } = await (await texts()).pickPhotos(images, this.facts(), this.keywords.value, room, this.host.toernId());
      this.picked = picks.map((p) => p.index);
      for (const p of picks) this.pickWhy.set(p.index, p.why);
      this.renderPicks();
      return (
        `${picks.length} von ${this.pickFiles.length} Fotos vorgeschlagen (Kosten ${formatCost(costUsd)}). ` +
        'Tippe Fotos an, um sie dazu- oder wegzunehmen. Die Zahl ist die Reihenfolge im Film.' +
        (extra > 0 ? ` ${extra} Fotos über 30 wurden nicht angeschaut.` : '')
      );
    });
  }

  private renderPicks(): void {
    const room = this.host.room();
    const cells = this.pickFiles.map((f, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      const pos = this.picked.indexOf(i);
      b.className = 'ai-pick' + (pos >= 0 ? ' on' : '');
      b.setAttribute('aria-pressed', String(pos >= 0));
      b.title = this.pickWhy.get(i) ?? f.name;
      const img = document.createElement('img');
      img.src = this.pickUrls[i];
      img.alt = '';
      img.loading = 'lazy';
      b.append(img);
      if (pos >= 0) {
        const no = document.createElement('span');
        no.className = 'ai-pick-no';
        no.textContent = String(pos + 1);
        b.append(no);
      }
      b.onclick = () => {
        const p = this.picked.indexOf(i);
        if (p >= 0) this.picked.splice(p, 1);
        else if (this.picked.length < room) this.picked.push(i);
        else this.show(`Höchstens ${room} Fotos passen noch in den Tagesfilm.`);
        this.renderPicks();
      };
      return b;
    });
    const why = document.createElement('p');
    why.className = 'hint ai-pick-why';
    why.textContent = this.picked.map((i, k) => `${k + 1}. ${this.pickWhy.get(i) || this.pickFiles[i].name}`).join(' · ');
    this.pickGrid.replaceChildren(...cells, ...(this.picked.length ? [why] : []));
    this.pickApply.hidden = this.picked.length === 0;
    this.pickApply.textContent = `✔️ ${this.picked.length} ${this.picked.length === 1 ? 'Foto' : 'Fotos'} übernehmen`;
  }

  private applyPicks(): void {
    const files = this.picked.map((i) => this.pickFiles[i]);
    if (!files.length) return;
    this.host.addPhotos(files);
    this.clearPicks();
    this.show(`${files.length} Fotos in den Tag übernommen. Reihenfolge kannst du oben mit ▲ ▼ ändern.`);
  }

  private renderVariants(variants: DayVariant[]): void {
    const media = this.host.media();
    this.variantsBox.replaceChildren(
      ...variants.map((v, i) => {
        const box = document.createElement('div');
        box.className = 'ai-variant';
        const h = document.createElement('div');
        h.className = 'ai-variant-head';
        h.textContent = `Vorschlag ${i + 1}`;
        const text = document.createElement('p');
        text.className = 'ai-variant-text';
        text.textContent = v.dayText;
        box.append(h, text);
        if (v.captions.some((c) => c)) {
          const ol = document.createElement('ol');
          ol.className = 'ai-variant-caps';
          v.captions.forEach((c, n) => {
            const li = document.createElement('li');
            li.textContent = c || '–';
            li.title = media[n]?.file.name ?? '';
            ol.append(li);
          });
          box.append(ol);
        }
        const row = document.createElement('div');
        row.className = 'lang-row';
        const all = document.createElement('button');
        all.className = 'btn btn-primary small';
        all.textContent = '✔️ Übernehmen';
        all.onclick = () => this.apply(v, true);
        const only = document.createElement('button');
        only.className = 'btn btn-secondary small';
        only.textContent = 'Nur Tagestext';
        only.onclick = () => this.apply(v, false);
        row.append(all, only);
        box.append(row);
        return box;
      }),
    );
  }

  private remember(): void {
    this.undo = { dayText: this.host.day().dayText, captions: this.host.media().map((m) => m.caption) };
    this.undoBtn.hidden = false;
  }

  private apply(v: DayVariant, withCaptions: boolean): void {
    this.remember();
    this.host.setDayText(v.dayText);
    if (withCaptions) {
      const current = this.host.media().map((m) => m.caption);
      this.host.setCaptions(current.map((c, n) => v.captions[n] || c));
    }
    this.show('Übernommen. Du kannst die Texte oben und bei den Aufnahmen frei ändern.');
  }

  private doUndo(): void {
    if (!this.undo) return;
    this.host.setDayText(this.undo.dayText);
    const caps = this.undo.captions;
    const media = this.host.media();
    if (caps.length === media.length) this.host.setCaptions(caps);
    this.undo = null;
    this.undoBtn.hidden = true;
    this.show('Rückgängig gemacht.');
  }

  private async fact(): Promise<void> {
    await this.run('💡 Kurzinfo wird gesucht …', async () => {
      const d = this.host.day();
      const place = d.bay.trim() || d.dest.trim();
      const { fact, sure, costUsd } = await (await texts()).placeFact(place, d.dest.trim(), this.host.langs(), this.host.toernId());
      const box = document.createElement('div');
      box.className = 'ai-variant';
      const h = document.createElement('div');
      h.className = 'ai-variant-head';
      h.textContent = sure ? `💡 Kurzinfo zu ${place} (bitte prüfen)` : `💡 Allgemeine Info, ${place} kennt die KI nicht sicher`;
      const p = document.createElement('p');
      p.className = 'ai-variant-text';
      p.textContent = fact;
      const b = document.createElement('button');
      b.className = 'btn btn-secondary small';
      b.type = 'button';
      b.textContent = '➕ An den Tagestext anhängen';
      b.onclick = () => {
        this.remember();
        const cur = this.host.day().dayText.trim();
        this.host.setDayText((cur ? `${cur} ${fact}` : fact).slice(0, 400));
        this.show('Angehängt. Der Tagestext darf höchstens 400 Zeichen haben.');
      };
      box.append(h, p, b);
      this.variantsBox.replaceChildren(box);
      return `Kurzinfo (Kosten ${formatCost(costUsd)}). Die KI kann sich bei Fakten irren, bitte vor dem Übernehmen prüfen.`;
    });
  }

  private async translate(): Promise<void> {
    await this.run('🌐 Texte werden übersetzt …', async () => {
      const day = this.host.day();
      const media = this.host.media();
      const before = [day.dayText, ...media.map((m) => m.caption)];
      const { texts: out, costUsd } = await (await texts()).translateTexts(before, this.host.langs(), this.host.toernId(), [400, ...media.map(() => 120)]);
      if (out.every((t, n) => t === before[n])) return 'Nichts zu übersetzen: Die Texte sind leer oder schon zweisprachig.';
      this.remember();
      this.host.setDayText(out[0]);
      this.host.setCaptions(out.slice(1));
      return `Übersetzt (Kosten ${formatCost(costUsd)}). Bitte kurz gegenlesen.`;
    });
  }
}
