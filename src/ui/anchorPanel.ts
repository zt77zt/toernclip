/**
 * „Meine Ankerplätze“ unter Mehr: Karte aller Plätze mit Wind-Filter, Liste, Steckbrief,
 * Notiz-Eingabe mit Windrose und Revierhandbuch als PDF. Alles offline, alles bleibt auf dem Handy.
 */
import {
  DIRS, DIR_DE, GROUNDS, HOLDS, KINDS, SWELLS,
  depthText, fmtDate, kindLabel, kindOfBerth, nearest, newAnchorage, placesFromDays, posText, shieldText, stars, visitsOf,
  aiLangsKey, aiSrcKey, type Anchorage, type Dir, type Visit,
} from '../anchor/anchorage';
import { drawPlacesMap, GREEN_DARK, GREY_PIN, NAVY_PIN, roseSvg, type MapMarker } from '../anchor/anchorDraw';
import { makeHandbook } from '../anchor/handbook';
import { clipStill } from '../media/clip';
import { toDataUrl } from '../media/thumb';
import { canShareFile, downloadFile, shareFile } from '../share';
import { deleteBayShot, listAllDays, listAnchorages, listBayShots, getToern, listToerns, putAnchorage, putBayShot, putToern, type DayFilm, type Toern } from '../store/db';
import { makeBayShot, placeOfShot, shotsOf, shotsSizeMB, type BayShot } from '../anchor/bayShots';
import { bayContext, bayFilmSeconds, makeBayFilm, makeRoundFilm, roundFilmSeconds, type BayFilmResult } from '../anchor/bayFilmMake';
import { bayFactLines, noNavText, shareFooter } from '../render/bayFilm';
import { FilmText, loadDefaultLangs } from '../i18n';
import { aiAvailable, AiError, formatCost, imagePart, loadAiSettings, TONES, type Tone } from '../ai/haiku';
import { LANG_FULL, placeFact } from '../ai/dayTexts';
import { suggestBayTexts, suggestRoundTexts, type BayTextShot } from '../ai/bayTexts';
import { fillAnchorage, type AnchorFill } from '../ai/anchorFill';
import type { ExportProgress } from '../render/exportMp4';
import { ExportCancelled } from '../render/exportMp4';
import { keepAwake } from '../share';
import { loadSkipper } from '../skipper';
import { STYLES, type StyleId } from '../transitions';

type FilmRun = (
  o: { website: string; style: StyleId; music: File | null },
  step: (text: string, p?: ExportProgress, total?: number) => void,
  x: { preview: boolean; signal: AbortSignal },
) => Promise<BayFilmResult>;

const BAY_WEB_KEY = 'toernclip.bayFilm.website';
const BAY_STYLE_KEY = 'toernclip.bayFilm.style';
const BAY_AI_IMG_KEY = 'toernclip.bayAi.images';
import { openPanelIn, pushSub } from './nav';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

interface AncState {
  anc?: string;
  ancEdit?: boolean;
}

export class AnchorPanel {
  private readonly box = $<HTMLDetailsElement>('anchor-box');
  private readonly home = $<HTMLDivElement>('anc-home');
  private readonly detail = $<HTMLDivElement>('anc-detail');
  private readonly edit = $<HTMLDivElement>('anc-edit');
  private readonly toernSel = $<HTMLSelectElement>('anc-toern');
  private readonly windSel = $<HTMLSelectElement>('anc-wind');
  private readonly mapBox = $<HTMLDivElement>('anc-map');
  private places: Anchorage[] = [];
  private days: DayFilm[] = [];
  private toerns: Toern[] = [];
  private visits = new Map<string, Visit[]>();
  private shots: BayShot[] = [];
  /** Buchtenfilm in Arbeit bzw. fertig (gehört zu placeId) */
  /** Musik für Buchtenfilme (nur im Speicher, bis die App neu geladen wird) */
  private music: File | null = null;
  private film: { key: string; abort: AbortController | null; res: BayFilmResult | null; url: string; preview: boolean; music: boolean } | null = null;
  private markers: MapMarker[] = [];
  private pdf: File | null = null;
  /** freie Notiz für den KI-Helfer, bleibt beim Neuzeichnen der Notiz-Ansicht stehen */
  private freeText = '';
  private editing: { a: Anchorage; id: string } | null = null;
  private loading: Promise<void> | null = null;
  private mapToken = 0;

  constructor() {
    this.box.addEventListener('toggle', () => {
      if (this.box.open) void this.refresh();
    });
    window.addEventListener('popstate', () => {
      if (this.box.open) this.syncView();
    });
    this.toernSel.addEventListener('change', () => this.renderHome());
    this.windSel.addEventListener('change', () => this.renderHome(false));
    this.mapBox.addEventListener('click', (e) => this.mapClick(e));
    $('anc-list').addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
      if (row?.dataset.id) this.openDetail(row.dataset.id);
    });
    $('anc-pdf-btn').addEventListener('click', () => void this.makePdf());
    $('anc-download').addEventListener('click', () => this.pdf && downloadFile(this.pdf));
    $('anc-share').addEventListener('click', () => this.pdf && void shareFile(this.pdf).catch(() => {}));
  }

  /** Untertitel der Kachel in „Mehr“ */
  async updateTile(): Promise<void> {
    try {
      await this.load();
      const n = this.live().length;
      $('anchor-sub').textContent = n ? `${n} ${n === 1 ? 'Platz' : 'Plätze'} · Karte, Windschutz, Notizen, Revierhandbuch` : 'Alle Buchten aus allen Törns, mit deinen Notizen';
    } catch {
      /* egal */
    }
  }

  private live(): Anchorage[] {
    return this.places.filter((p) => !p.removed);
  }

  /** Daten laden und neue Plätze aus gespeicherten Tagen anlegen (mit Foto aus dem Tagesfilm) */
  private load(): Promise<void> {
    this.loading ??= (async () => {
      [this.places, this.days, this.toerns] = await Promise.all([listAnchorages(), listAllDays(), listToerns()]);
      const { created, dayOf } = placesFromDays(this.days, this.places);
      for (const a of created) {
        const d = dayOf.get(a.id);
        if (d?.thumb) a.photo = d.thumb;
        else if (d?.video) {
          try {
            a.photo = toDataUrl(await clipStill(d.video, null, 0.55, 960), 960);
          } catch (err) {
            console.warn('Kein Foto aus dem Tagesfilm:', err);
          }
        }
        await putAnchorage(a);
        this.places.push(a);
      }
      this.visits = visitsOf(this.places, this.days, this.toerns);
      await this.pinShots();
    })().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  /**
   * Buchten-Aufnahmen laden und neu abgelegte ihrem Platz fest zuordnen (Ende bzw. Anfang der
   * GPX-Route ihres Tages). Aufnahmen, deren Tag gelöscht wurde, bevor sie zugeordnet waren, fallen weg.
   */
  private async pinShots(): Promise<void> {
    this.shots = await listBayShots();
    const days = new Map(this.days.map((d) => [d.id, d]));
    const live = this.live();
    for (const b of this.shots) {
      if (b.anchorageId) continue;
      const a = placeOfShot(b, days, live);
      if (a) {
        b.anchorageId = a.id;
        await putBayShot(b);
      } else if (b.dayId && !days.has(b.dayId)) {
        await deleteBayShot(b.id);
      }
    }
    this.shots = this.shots.filter((b) => b.anchorageId || (b.dayId && days.has(b.dayId)));
  }

  async refresh(): Promise<void> {
    $('anc-status').textContent = this.places.length ? '' : 'Ankerplätze werden gesucht …';
    try {
      await this.load();
      $('anc-status').textContent = '';
    } catch (err) {
      $('anc-status').textContent = `Fehler: ${err instanceof Error ? err.message : String(err)}`;
    }
    this.fillToerns();
    this.syncView(true);
    void this.updateTile();
  }

  /** Anzeige nach dem Verlauf (Karte, Steckbrief oder Eingabe) */
  private syncView(force = false): void {
    const st = (history.state ?? {}) as AncState;
    const a = st.anc ? this.places.find((p) => p.id === st.anc) : undefined;
    if (a && st.ancEdit) {
      if (force || !this.editing || this.editing.id !== a.id || this.edit.hidden) this.renderEdit(a);
      this.show('edit');
    } else if (a) {
      this.editing = null;
      this.renderDetail(a);
      this.show('detail');
    } else {
      this.editing = null;
      this.renderHome();
      this.show('home');
    }
  }

  private show(v: 'home' | 'detail' | 'edit'): void {
    this.home.hidden = v !== 'home';
    this.detail.hidden = v !== 'detail';
    this.edit.hidden = v !== 'edit';
  }

  private openDetail(id: string): void {
    pushSub({ anc: id });
    this.syncView();
  }

  private openEdit(id: string): void {
    pushSub({ anc: id, ancEdit: true });
    this.syncView();
  }

  /**
   * Aus „Heute“: Platz am Ende der heutigen GPX-Route öffnen (anlegen, wenn es ihn noch nicht gibt)
   * und gleich die Notiz-Eingabe zeigen.
   */
  async openForPoint(p: { lat: number; lon: number; name: string; berth?: string }): Promise<void> {
    await this.load();
    let a = nearest(this.live(), p.lat, p.lon);
    if (!a) {
      a = newAnchorage({ lat: p.lat, lon: p.lon, name: p.name, kind: kindOfBerth(p.berth) });
      await putAnchorage(a);
      this.places.push(a);
    } else if (!a.kind && kindOfBerth(p.berth)) {
      a.kind = kindOfBerth(p.berth);
    }
    const id = a.id;
    openPanelIn('mehr', 'anchor-box', () => this.openEdit(id));
  }

  // ---------- Karte und Liste ----------

  private fillToerns(): void {
    const keep = this.toernSel.value;
    const used = new Set([...this.visits.values()].flat().map((v) => v.toernId));
    const list = this.toerns.filter((t) => used.has(t.id));
    this.toernSel.innerHTML =
      `<option value="">Alle Törns (${list.length})</option>` + list.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
    if ([...this.toernSel.options].some((o) => o.value === keep)) this.toernSel.value = keep;
  }

  private filtered(): Anchorage[] {
    const tid = this.toernSel.value;
    const all = this.live();
    return tid ? all.filter((a) => (this.visits.get(a.id) ?? []).some((v) => v.toernId === tid)) : all;
  }

  private wind(): Dir | null {
    return (this.windSel.value as Dir) || null;
  }

  private lastVisit(a: Anchorage): string {
    return this.visits.get(a.id)?.[0]?.date ?? '';
  }

  private renderHome(newMap = true): void {
    const wind = this.wind();
    this.windSel.classList.toggle('on', !!wind);
    const list = this.filtered();
    const ok = (a: Anchorage) => !!wind && a.shield.includes(wind);
    list.sort((a, b) => Number(ok(b)) - Number(ok(a)) || this.lastVisit(b).localeCompare(this.lastVisit(a)) || a.name.localeCompare(b.name));
    $('anc-empty').hidden = this.live().length > 0;
    this.mapBox.hidden = list.length === 0;
    $('anc-pdf-btn').hidden = list.length === 0;
    const nOk = list.filter(ok).length;
    $('anc-count').textContent = list.length
      ? `${list.length} ${list.length === 1 ? 'Platz' : 'Plätze'}${wind ? ` · ${nOk} geschützt bei ${DIR_DE[wind]}` : ''}`
      : '';
    $('anc-legend').innerHTML = !list.length
      ? ''
      : wind
        ? `<span><i style="background:${GREEN_DARK}"></i>geschützt bei ${DIR_DE[wind]}</span><span><i style="background:${GREY_PIN}"></i>offen oder nicht eingetragen</span><span>⚓ Anker · ● Boje · M Marina</span>`
        : `<span>⚓ Anker · ● Boje · M Marina</span><span>Wind wählen: grün = dort geschützt</span>`;
    $('anc-list').innerHTML = list
      .map((a) => {
        const last = this.lastVisit(a);
        const line2 = [a.ground.join(', '), depthText(a), last ? `zuletzt ${fmtDate(last)}` : ''].filter(Boolean).join(' · ');
        const pic = a.photo ? `<img src="${a.photo}" alt="">` : `<span class="ph">${a.kind === 'marina' ? '🅼' : '⚓'}</span>`;
        return `<li><button class="anc-row" type="button" data-id="${esc(a.id)}">${pic}<span><b>${esc(a.name)}</b><small>${a.stars ? `<span class="anc-stars">${stars(a.stars)}</span> · ` : ''}${kindLabel(a.kind) || 'Liegeplatz?'}</small><small>${esc(line2) || 'noch keine Notizen'}</small></span>${roseSvg(a.shield, 52, { bare: true, mark: wind })}</button></li>`;
      })
      .join('');
    void this.drawMap(list, newMap);
    if (newMap) this.renderRound();
  }

  private async drawMap(list: Anchorage[], _newMap: boolean): Promise<void> {
    const token = ++this.mapToken;
    if (!list.length) {
      this.mapBox.replaceChildren();
      this.markers = [];
      return;
    }
    const wind = this.wind();
    const w = 720, h = 760;
    const res = await drawPlacesMap(list, w, h, {
      color: (a) => (wind ? (a.shield.includes(wind) ? GREEN_DARK : GREY_PIN) : NAVY_PIN),
      label: (a) => a.name,
    });
    if (token !== this.mapToken) return;
    this.mapBox.replaceChildren(res.canvas);
    this.markers = res.markers;
  }

  private mapClick(e: MouseEvent): void {
    const c = this.mapBox.querySelector('canvas');
    if (!c || !this.markers.length) return;
    const r = c.getBoundingClientRect();
    const k = c.width / r.width;
    const x = (e.clientX - r.left) * k;
    const y = (e.clientY - r.top) * k;
    let best: MapMarker | null = null;
    let bd = 34 * k;
    for (const m of this.markers) {
      const d = Math.hypot(m.x - x, m.y - y);
      if (d < bd) {
        bd = d;
        best = m;
      }
    }
    if (best) this.openDetail(best.a.id);
  }

  // ---------- Steckbrief ----------

  private renderDetail(a: Anchorage): void {
    const visits = this.visits.get(a.id) ?? [];
    const fact = (label: string, v: string) => (v ? `<div class="anc-fact"><span>${label}</span><b>${esc(v)}</b></div>` : '');
    const facts = [
      fact('Grund', a.ground.join(', ')),
      fact('Tiefe', depthText(a)),
      fact('Halt', HOLDS.find((h) => h.id === a.hold)?.label ?? ''),
      fact('Schwell', SWELLS.find((s) => s.id === a.swell)?.label ?? ''),
    ].join('');
    const sh = shieldText(a);
    const sub = [a.stars ? `<span class="anc-stars">${stars(a.stars)}</span>` : '', kindLabel(a.kind), visits.length ? `${visits.length} ${visits.length === 1 ? 'Besuch' : 'Besuche'}` : ''].filter(Boolean).join(' · ');
    const sec = (title: string, text: string) => (text.trim() ? `<h3>${title}</h3><p>${esc(text.trim())}</p>` : '');
    const q = `${a.lat.toFixed(5)},${a.lon.toFixed(5)}`;
    this.detail.innerHTML = `
      <div class="panel-head"><button class="back" type="button" data-back>‹ Alle Plätze</button></div>
      <div class="anc-hero${a.photo ? '' : ' nophoto'}">${a.photo ? `<img src="${a.photo}" alt="">` : ''}<div class="cap"><h2>${esc(a.name)}</h2>${sub}</div></div>
      ${facts ? `<div class="anc-facts">${facts}</div>` : ''}
      <div class="anc-shield">${roseSvg(a.shield, 130)}<div><b>Geschützt bei Wind aus</b><br>${sh || '<span class="hint">noch nicht eingetragen</span>'}</div></div>
      <div class="anc-sec">
        ${sec('🍝 Restaurant', a.resto)}
        ${sec('📝 Notizen', a.notes)}
        ${visits.length ? `<h3>⛵ Besuche</h3><ul class="anc-visits">${visits.map((v) => `<li>${fmtDate(v.date)}${v.toernName ? ` · ${esc(v.toernName)}${v.start ? ', Start' : v.dayNo ? `, Tag ${v.dayNo}` : ''}` : ''}</li>`).join('')}</ul>` : ''}
        <p class="hint">Position: ${posText(a.lat, a.lon)}</p>
      </div>
      <div class="anc-sec bay-shots" id="anc-shots"></div>
      <div class="anc-btns">
        <button class="btn btn-primary" type="button" id="anc-edit-btn">✏️ Bearbeiten</button>
        <a class="btn btn-secondary" href="geo:${q}?q=${q}(${encodeURIComponent(a.name)})">🧭 In Karten-App</a>
      </div>
      <button class="btn btn-secondary" type="button" id="anc-del-btn" style="margin-top:22px">🗑️ Platz löschen</button>`;
    this.renderShots(a);
    $('anc-edit-btn').onclick = () => this.openEdit(a.id);
    $('anc-del-btn').onclick = async () => {
      if (!window.confirm(`„${a.name}“ mit allen Notizen löschen? Er wird auch nicht wieder automatisch angelegt.`)) return;
      a.removed = true;
      a.updatedAt = Date.now();
      await putAnchorage(a);
      this.visits = visitsOf(this.places, this.days, this.toerns);
      void this.updateTile();
      history.back();
    };
  }

  // ---------- Aufnahmen für den Buchtenfilm ----------

  private renderShots(a: Anchorage, status = ''): void {
    const box = document.getElementById('anc-shots');
    if (!box) return;
    const list = shotsOf(a.id, this.shots);
    const sec = (n: number) => `${Math.round(n)} s`;
    const clipSec = list.reduce((s, b) => s + (b.kind === 'clip' ? (b.duration ?? 0) : 0), 0);
    const nPhoto = list.filter((b) => b.kind === 'photo').length;
    const sum = list.length
      ? `${nPhoto ? `${nPhoto} ${nPhoto === 1 ? 'Foto' : 'Fotos'}` : ''}${nPhoto && list.length > nPhoto ? ', ' : ''}${list.length > nPhoto ? `${list.length - nPhoto} ${list.length - nPhoto === 1 ? 'Clip' : 'Clips'} (${sec(clipSec)})` : ''} · ${shotsSizeMB(list).toLocaleString('de-DE', { maximumFractionDigits: 0 })} MB`
      : '';
    box.innerHTML = `
      <h3>🎬 Aufnahmen für den Buchtenfilm${list.length ? ` (${list.length})` : ''}</h3>
      ${list.length
        ? `<p class="hint" style="margin-top:0">${sum}</p><ul class="bay-list">${list
            .map(
              (b, i) => `<li data-shot="${esc(b.id)}">
                <span class="bay-pic">${b.thumb ? `<img src="${b.thumb}" alt="">` : ''}${b.kind === 'clip' ? `<em>▶ ${sec(b.duration ?? 0)}</em>` : ''}</span>
                <span class="bay-txt"><b>${i + 1} · ${b.kind === 'clip' ? 'Clip' : 'Foto'}</b><small>${esc(b.caption || b.name)}</small></span>
                <span class="bay-tools">
                  <button class="icon-btn" type="button" data-act="up" aria-label="Nach oben"${i === 0 ? ' disabled' : ''}>▲</button>
                  <button class="icon-btn" type="button" data-act="down" aria-label="Nach unten"${i === list.length - 1 ? ' disabled' : ''}>▼</button>
                  <button class="icon-btn" type="button" data-act="del" aria-label="Entfernen">✕</button>
                </span>${a.ai?.people?.[b.id] ? `<i class="bay-warn">👤 Personen im Bild? ${esc(a.ai.people[b.id])}. Bitte prüfen, sonst mit ✕ entfernen.</i>` : ''}</li>`,
            )
            .join('')}</ul>`
        : `<p class="hint" style="margin-top:0">Noch keine. Beim Tagesfilm unter einer Aufnahme „⚓ Auch in den Buchtenfilm“ anhaken (Fotos mit Crew einfach nicht) oder hier aus der Galerie hinzufügen.</p>`}
      ${this.aiOrderDiffers(a, list) ? `<button class="btn btn-secondary" type="button" id="anc-ai-order">↕ Reihenfolge-Vorschlag der KI übernehmen</button>` : ''}
      <label class="btn btn-secondary bay-add">＋ Aus der Galerie hinzufügen<input type="file" accept="image/*,video/*" multiple hidden id="anc-shot-file"></label>
      <p class="hint" id="anc-shot-status">${esc(status)}</p>
      ${list.length ? this.filmControls('🎬 Buchtenfilm', `Titel, Lage auf der Karte, deine Aufnahmen mit den Angaben aus dem Steckbrief, Schlussbild. Etwa ${Math.round(bayFilmSeconds(list))} s, Hochformat. Clips laufen hier höchstens 8 s.`, aiAvailable() ? '<div class="bay-ai" id="bf-ai"></div>' : '') : ''}`;
    box.querySelector('.bay-list')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]');
      const id = btn?.closest<HTMLElement>('[data-shot]')?.dataset.shot;
      if (!btn || !id) return;
      void this.shotAction(a, id, btn.dataset.act as 'up' | 'down' | 'del');
    });
    const orderBtn = document.getElementById('anc-ai-order');
    if (orderBtn) orderBtn.onclick = () => void this.applyAiOrder(a);
    if (list.length) {
      document.getElementById('anc-round')?.replaceChildren();
      this.wireFilm(a.id, () => this.renderShots(a), (o, step, x) =>
        makeBayFilm({ place: a, shots: list, visits: this.visits.get(a.id) ?? [], days: this.days, toerns: this.toerns, ...o }, step, x),
      );
      this.renderAi(a);
    }
    $<HTMLInputElement>('anc-shot-file').addEventListener('change', (e) => {
      const files = [...((e.target as HTMLInputElement).files ?? [])];
      if (files.length) void this.addShots(a, files);
    });
  }

  // ---------- KI-Texte für den Buchtenfilm (optional) ----------

  private renderAi(a: Anchorage, status = ''): void {
    const box = document.getElementById('bf-ai');
    if (!box) return;
    const ctx = bayContext(a, this.visits.get(a.id) ?? [], this.days, this.toerns);
    const langs = ctx.ft.langs;
    const langText = langs.second ? `${LANG_FULL[langs.primary]} und ${LANG_FULL[langs.second]}` : LANG_FULL[langs.primary];
    const x = a.ai;
    const tone = (x?.tone as Tone | undefined) ?? loadAiSettings().tone;
    const toneSel =
      `<select id="bf-ai-tone" aria-label="Ton">${TONES.map((t) => `<option value="${t.id}"${t.id === tone ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}</select>` +
      `<label class="bay-check"><input type="checkbox" id="bf-ai-img"${localStorage.getItem(BAY_AI_IMG_KEY) !== '0' ? ' checked' : ''}> Bilder mitschicken (für Bildunterschriften, Personen-Hinweis und Reihenfolge)</label>`;
    const list = shotsOf(a.id, this.shots);
    if (!x) {
      box.innerHTML = `
        <span class="lbl">✨ Texte vom KI-Helfer (optional)</span>
        <p class="hint" style="margin-top:0">Haiku schreibt einen Einleitungssatz, kurze Einblendungen aus deinen Notizen und den Text für Instagram oder YouTube, auf ${esc(langText)}. Du kannst danach alles ändern. Mit Bildern gibt es dazu Bildunterschriften, einen Hinweis bei Personen im Bild und einen Vorschlag für die Reihenfolge. Gesendet werden der Steckbrief und auf Wunsch kleine Vorschaubilder deiner Aufnahmen, keine Videos. Kostet etwa 0,05 Cent, mit Bildern etwa 0,1 Cent.</p>
        <div class="bay-ai-row">${toneSel}<button class="btn btn-secondary" type="button" id="bf-ai-go">✨ Texte vorschlagen</button></div>
        <p class="hint" id="bf-ai-status">${esc(status)}</p>`;
    } else {
      const langOk = x.langs === aiLangsKey(langs);
      const srcOk = x.src === aiSrcKey(a);
      const warn = !langOk
        ? `Die Texte sind für eine andere Filmsprache geschrieben und werden nicht verwendet. Bitte neu vorschlagen.`
        : !srcOk && x.useCards
          ? `Deine Notizen oder das Restaurant haben sich geändert. Der Film zeigt darum wieder deine eigenen Notizen, bis du neu vorschlägst.`
          : '';
      box.innerHTML = `
        <span class="lbl">✨ Texte vom KI-Helfer</span>
        ${warn ? `<p class="hint bay-ai-warn">⚠️ ${esc(warn)}</p>` : ''}
        <label class="bay-check"><input type="checkbox" id="bf-ai-intro-on"${x.useIntro ? ' checked' : ''}> Einleitungssatz im Titelbild</label>
        <textarea id="bf-ai-intro" rows="${langs.second ? 3 : 2}" maxlength="180">${esc(x.intro)}</textarea>
        <label class="bay-check"><input type="checkbox" id="bf-ai-cards-on"${x.useCards ? ' checked' : ''}> Kurze Einblendungen statt meiner Notizen</label>
        <textarea id="bf-ai-notes" rows="${langs.second ? 6 : 4}" placeholder="Eine Einblendung pro Zeile">${esc(x.notes.join('\n'))}</textarea>
        <label class="field">Restaurant<textarea id="bf-ai-resto" rows="2" maxlength="100">${esc(x.resto)}</textarea></label>
        <label class="bay-check"><input type="checkbox" id="bf-ai-share-on"${x.useShare ? ' checked' : ''}> Text für Instagram oder YouTube vom KI-Helfer</label>
        <textarea id="bf-ai-share" rows="9">${esc(x.share)}</textarea>
        ${x.captions && list.some((b) => b.id in x.captions!)
          ? `<label class="bay-check"><input type="checkbox" id="bf-ai-cap-on"${x.useCaptions !== false ? ' checked' : ''}> Bildunterschriften oben im Bild</label>
        <div class="bay-ai-caps">${list
          .filter((b) => b.id in x.captions!)
          .map((b) => `<div class="bay-ai-cap"><span class="bay-pic">${b.thumb ? `<img src="${b.thumb}" alt="">` : ''}</span><textarea data-cap="${esc(b.id)}" rows="${langs.second ? 3 : 2}" maxlength="100">${esc(x.captions![b.id])}</textarea></div>`)
          .join('')}</div>`
          : ''}
        ${langs.second ? `<p class="hint">Zweisprachig: „${esc(LANG_FULL[langs.primary])} / ${esc(LANG_FULL[langs.second])}“. Im Titelbild steht nur die erste Sprache.</p>` : ''}
        <div class="bay-ai-row">${toneSel}<button class="btn btn-secondary" type="button" id="bf-ai-go">✨ Neu vorschlagen</button></div>
        <button class="btn btn-secondary" type="button" id="bf-ai-reset">↺ Meine eigenen Texte</button>
        <p class="hint" id="bf-ai-status">${esc(status || `Bisher ${formatCost(x.costUsd)} für diese Texte. Änderungen werden sofort gespeichert.`)}</p>`;
      const save = async () => {
        if (!a.ai) return;
        a.ai.useIntro = $<HTMLInputElement>('bf-ai-intro-on').checked;
        a.ai.intro = $<HTMLTextAreaElement>('bf-ai-intro').value;
        a.ai.useCards = $<HTMLInputElement>('bf-ai-cards-on').checked;
        a.ai.notes = $<HTMLTextAreaElement>('bf-ai-notes').value.split('\n').map((l) => l.trim()).filter(Boolean);
        a.ai.resto = $<HTMLTextAreaElement>('bf-ai-resto').value.trim();
        a.ai.useShare = $<HTMLInputElement>('bf-ai-share-on').checked;
        a.ai.share = $<HTMLTextAreaElement>('bf-ai-share').value;
        const capOn = document.getElementById('bf-ai-cap-on') as HTMLInputElement | null;
        if (capOn) a.ai.useCaptions = capOn.checked;
        box.querySelectorAll<HTMLTextAreaElement>('textarea[data-cap]').forEach((t) => {
          if (a.ai?.captions) a.ai.captions[t.dataset.cap!] = t.value.trim();
        });
        a.updatedAt = Date.now();
        await putAnchorage(a);
      };
      for (const id of ['bf-ai-intro-on', 'bf-ai-cards-on', 'bf-ai-share-on']) $(id).onchange = () => void save();
      for (const id of ['bf-ai-intro', 'bf-ai-notes', 'bf-ai-resto', 'bf-ai-share']) $(id).onchange = () => void save();
      const capOn = document.getElementById('bf-ai-cap-on');
      if (capOn) capOn.onchange = () => void save();
      box.querySelectorAll<HTMLTextAreaElement>('textarea[data-cap]').forEach((t) => (t.onchange = () => void save()));
      $('bf-ai-reset').onclick = async () => {
        if (!window.confirm('Die Texte des KI-Helfers löschen? Der Film nimmt dann wieder deine eigenen Notizen und die feste Vorlage.')) return;
        delete a.ai;
        a.updatedAt = Date.now();
        await putAnchorage(a);
        this.renderShots(a);
        this.renderAi(a, 'Gelöscht. Der Film nutzt wieder deine eigenen Texte.');
      };
    }
    box.insertAdjacentHTML('beforeend', this.factHtml(a, aiLangsKey(langs), langs.second ? 4 : 3));
    this.wireFact(a, ctx);
    $('bf-ai-go').onclick = () => void this.suggestAi(a);
    $<HTMLInputElement>('bf-ai-img').onchange = (e) => localStorage.setItem(BAY_AI_IMG_KEY, (e.target as HTMLInputElement).checked ? '1' : '0');
  }

  /** „💡 Wissenswertes“: ein Satz zur Bucht vom KI-Helfer, im Film nur nach Prüfung */
  private factHtml(a: Anchorage, langs: string, rows: number, status = ''): string {
    const f = a.fact;
    const old = f && f.langs !== langs;
    return `<div class="bay-fact" id="bf-fact">
      <span class="lbl">💡 Wissenswertes zur Bucht (optional)</span>
      ${f
        ? `${!f.sure ? `<p class="hint bay-ai-warn">⚠️ Der KI-Helfer kennt diesen Ort nicht sicher. Der Satz ist eher allgemein zur Region.</p>` : ''}
        ${old ? `<p class="hint bay-ai-warn">⚠️ Für eine andere Filmsprache geschrieben, wird nicht verwendet. Bitte neu vorschlagen.</p>` : ''}
        <textarea id="bf-fact-text" rows="${rows}" maxlength="330">${esc(f.text)}</textarea>
        <label class="bay-check"><input type="checkbox" id="bf-fact-on"${f.use ? ' checked' : ''}> Geprüft, im Film als Tafel „Wusstest du?“ zeigen</label>`
        : `<p class="hint" style="margin-top:0">Ein kurzer Satz zu Geschichte, Natur oder einer Besonderheit der Bucht. KI-Fakten können falsch sein: bitte prüfen, bevor du ihn in den Film nimmst. Kostet etwa 0,01 Cent.</p>`}
      <button class="btn btn-secondary" type="button" id="bf-fact-go">💡 ${f ? 'Neuer Vorschlag' : 'Wissenswertes vorschlagen'}</button>
      <p class="hint" id="bf-fact-status">${esc(status)}</p>
    </div>`;
  }

  private wireFact(a: Anchorage, ctx: ReturnType<typeof bayContext>): void {
    const langs = ctx.ft.langs;
    const redraw = (status: string) => {
      document.getElementById('bf-fact')?.replaceWith(
        Object.assign(document.createElement('div'), { innerHTML: this.factHtml(a, aiLangsKey(langs), langs.second ? 3 : 2, status) }).firstElementChild!,
      );
      this.wireFact(a, ctx);
    };
    const save = async () => {
      if (!a.fact) return;
      a.fact.text = $<HTMLTextAreaElement>('bf-fact-text').value.trim();
      a.fact.use = $<HTMLInputElement>('bf-fact-on').checked && !!a.fact.text;
      a.updatedAt = Date.now();
      await putAnchorage(a);
    };
    const text = document.getElementById('bf-fact-text');
    if (text) text.onchange = () => void save();
    const on = document.getElementById('bf-fact-on');
    if (on) on.onchange = () => void save();
    $('bf-fact-go').onclick = async () => {
      const btn = $<HTMLButtonElement>('bf-fact-go');
      btn.disabled = true;
      $('bf-fact-status').textContent = '💡 Der KI-Helfer sucht etwas Wissenswertes …';
      try {
        const near = [ctx.lastDay?.start, ctx.lastDay?.dest].find((x) => x && x.trim() && x.trim() !== a.name) ?? '';
        const r = await placeFact(a.name, near, langs, ctx.lastDay?.toernId ?? null);
        a.fact = { text: r.fact, sure: r.sure, use: false, langs: aiLangsKey(langs), costUsd: r.costUsd, at: Date.now() };
        a.updatedAt = Date.now();
        await putAnchorage(a);
        redraw(`Fertig (${formatCost(r.costUsd)}). Bitte prüfen und erst dann anhaken.`);
      } catch (err) {
        btn.disabled = false;
        $('bf-fact-status').textContent = `⚠️ ${err instanceof AiError ? err.message : `Das hat nicht geklappt: ${(err as Error).message}`}`;
      }
    };
  }

  /** Hat die KI eine andere Reihenfolge für genau diese Aufnahmen vorgeschlagen? */
  private aiOrderDiffers(a: Anchorage, list: BayShot[]): boolean {
    const o = a.ai?.order;
    if (!o || o.length !== list.length || !list.every((b) => o.includes(b.id))) return false;
    return list.some((b, i) => b.id !== o[i]);
  }

  private async applyAiOrder(a: Anchorage): Promise<void> {
    const o = a.ai?.order ?? [];
    const list = shotsOf(a.id, this.shots);
    for (const b of list) {
      const k = o.indexOf(b.id);
      if (k >= 0 && b.order !== k) {
        b.order = k;
        await putBayShot(b);
      }
    }
    this.renderShots(a, 'Reihenfolge der KI übernommen. Mit ▲▼ kannst du weiter ändern.');
  }

  private async suggestAi(a: Anchorage): Promise<void> {
    const btn = $<HTMLButtonElement>('bf-ai-go');
    const status = $('bf-ai-status');
    if (a.ai && !window.confirm('Neue Vorschläge ersetzen die jetzigen Texte des KI-Helfers, auch deine Änderungen daran. Weiter?')) return;
    const tone = ($<HTMLSelectElement>('bf-ai-tone').value as Tone) || 'locker';
    btn.disabled = true;
    status.textContent = '✨ Der KI-Helfer schreibt …';
    try {
      const ctx = bayContext(a, this.visits.get(a.id) ?? [], this.days, this.toerns);
      const shots: BayTextShot[] = [];
      if ($<HTMLInputElement>('bf-ai-img').checked) {
        const list = shotsOf(a.id, this.shots).slice(0, 8);
        for (const [i, b] of list.entries()) {
          status.textContent = `✨ Vorschaubild ${i + 1} von ${list.length} …`;
          const src = b.kind === 'photo' ? b.blob : (await clipStill(b.blob, b.trim, 0.5, 768)).toDataURL('image/jpeg', 0.85);
          shots.push({ id: b.id, kind: b.kind, image: await imagePart(src) });
        }
        status.textContent = '✨ Der KI-Helfer schreibt …';
      }
      a.ai = await suggestBayTexts({
        shots,
        place: a,
        facts: bayFactLines(a, ctx.wind, ctx.dates),
        langs: ctx.ft.langs,
        tone,
        footer: shareFooter(ctx.pos, ctx.ft),
        toernId: ctx.lastDay?.toernId ?? null,
      });
      a.updatedAt = Date.now();
      await putAnchorage(a);
      const nPeople = Object.keys(a.ai.people ?? {}).length;
      this.renderShots(a);
      this.renderAi(
        a,
        `Fertig (${formatCost(a.ai.costUsd)}). ${nPeople ? `👤 Bei ${nPeople} ${nPeople === 1 ? 'Aufnahme' : 'Aufnahmen'} könnten Personen zu sehen sein, siehe Liste oben. ` : ''}Schau drüber und ändere, was nicht passt. Danach „🎬 Erstellen“.`,
      );
    } catch (err) {
      btn.disabled = false;
      status.textContent = `⚠️ ${err instanceof AiError ? err.message : `Das hat nicht geklappt: ${(err as Error).message}`}`;
    }
  }

  /** Bedienung für einen Film (Buchtenfilm eines Platzes oder Buchten-Runde eines Törns) */
  private filmControls(title: string, desc: string, extra = ''): string {
    const web = loadSkipper().website.trim();
    const style = (localStorage.getItem(BAY_STYLE_KEY) as StyleId | null) ?? 'ruhig';
    return `
      <div class="bay-film">
        <h3>${title}</h3>
        <p class="hint" style="margin-top:0">${desc}</p>
        ${extra}
        <label class="field">Übergänge<select id="bf-style">${STYLES.map((st) => `<option value="${st.id}"${st.id === style ? ' selected' : ''}>${esc(st.name)}</option>`).join('')}</select></label>
        <span class="lbl">Musik (optional, sonst ohne Ton)</span>
        <div class="bf-music">
          <label class="btn btn-secondary" for="bf-music-in">🎵 ${this.music ? 'Andere Musik' : 'Musik wählen'}</label>
          <input id="bf-music-in" type="file" accept="audio/*" hidden>
          ${this.music ? `<div class="music-box"><span>${esc(this.music.name)}</span><button class="icon-btn" type="button" id="bf-music-rm" aria-label="Musik entfernen">✕</button></div>` : ''}
        </div>
        ${web ? `<label class="bay-check"><input type="checkbox" id="bf-web"${localStorage.getItem(BAY_WEB_KEY) === '1' ? ' checked' : ''}> ${esc(web)} im Schlussbild</label>` : ''}
        <div class="anc-btns">
          <button class="btn btn-primary" type="button" id="bf-make">🎬 Erstellen</button>
          <button class="btn btn-secondary" type="button" id="bf-preview">⚡ Vorschau</button>
        </div>
        <div id="bf-progress" hidden><div class="progress"><div class="progress-bar" id="bf-bar"></div></div><p class="hint" id="bf-status"></p><button class="btn btn-secondary" type="button" id="bf-cancel">Abbrechen</button></div>
        <div id="bf-result" hidden>
          <video id="bf-video" controls playsinline></video>
          <p class="hint" id="bf-info"></p>
          <div class="anc-btns" id="bf-actions">
            <button class="btn btn-primary" type="button" id="bf-save">💾 Speichern</button>
            <button class="btn btn-secondary" type="button" id="bf-share">📤 Teilen</button>
          </div>
          <div id="bf-text-box">
            <span class="lbl">Text für Instagram oder YouTube</span>
            <textarea id="bf-text" rows="8"></textarea>
            <button class="btn btn-secondary" type="button" id="bf-copy">📋 Text kopieren</button>
          </div>
        </div>
      </div>`;
  }

  /** Gemeinsame Einstellungen für alle Filme dieses Bereichs */
  private filmOptions(): { website: string; style: StyleId; music: File | null } {
    const web = (document.getElementById('bf-web') as HTMLInputElement | null)?.checked ? loadSkipper().website.trim() : '';
    return { website: web, style: ($<HTMLSelectElement>('bf-style').value as StyleId) || 'ruhig', music: this.music };
  }

  private wireFilm(key: string, rerender: () => void, run: FilmRun): void {
    $<HTMLSelectElement>('bf-style').onchange = (e) => localStorage.setItem(BAY_STYLE_KEY, (e.target as HTMLSelectElement).value);
    const web = document.getElementById('bf-web') as HTMLInputElement | null;
    if (web) web.onchange = () => localStorage.setItem(BAY_WEB_KEY, web.checked ? '1' : '0');
    $<HTMLInputElement>('bf-music-in').onchange = (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (f) {
        this.music = f;
        rerender();
      }
    };
    const rm = document.getElementById('bf-music-rm');
    if (rm) rm.onclick = () => {
      this.music = null;
      rerender();
    };
    $('bf-make').onclick = () => void this.makeFilm(key, run, false);
    $('bf-preview').onclick = () => void this.makeFilm(key, run, true);
    $('bf-cancel').onclick = () => this.film?.abort?.abort();
    $('bf-save').onclick = () => this.film?.res && downloadFile(this.film.res.file);
    $('bf-share').onclick = () => {
      const r = this.film?.res;
      if (!r) return;
      void navigator.clipboard?.writeText($<HTMLTextAreaElement>('bf-text').value).catch(() => {});
      void shareFile(r.file, $<HTMLTextAreaElement>('bf-text').value).catch(() => {});
    };
    $('bf-copy').onclick = async () => {
      const ta = $<HTMLTextAreaElement>('bf-text');
      try {
        await navigator.clipboard.writeText(ta.value);
        $('bf-copy').textContent = '✓ Kopiert';
      } catch {
        ta.select();
      }
    };
    // fertigen Film wieder anzeigen
    if (this.film?.key === key && this.film.res) this.showFilm();
  }

  private showFilm(): void {
    const f = this.film;
    if (!f?.res) return;
    const v = $<HTMLVideoElement>('bf-video');
    v.src = f.url;
    $('bf-info').textContent = `${f.res.file.name} · ${(f.res.file.size / 1e6).toFixed(1)} MB · ${Math.round(f.res.durationSec)} s${f.preview ? ' · Vorschau in halber Größe, ohne Musik' : f.music ? ' · mit Musik' : ' · ohne Ton'}`;
    $('bf-actions').hidden = f.preview;
    $('bf-share').hidden = !canShareFile(f.res.file);
    $<HTMLTextAreaElement>('bf-text').value = f.res.shareText;
    $('bf-text-box').hidden = f.preview;
    $('bf-result').hidden = false;
  }

  private async makeFilm(key: string, run: FilmRun, preview: boolean): Promise<void> {
    if (this.film?.abort) return;
    if (this.film?.url) URL.revokeObjectURL(this.film.url);
    const abort = new AbortController();
    const music = !!this.music;
    this.film = { key, abort, res: null, url: '', preview, music };
    const btns = [$<HTMLButtonElement>('bf-make'), $<HTMLButtonElement>('bf-preview')];
    btns.forEach((b) => (b.disabled = true));
    $('bf-result').hidden = true;
    $('bf-progress').hidden = false;
    const status = (t: string) => {
      const el = document.getElementById('bf-status');
      if (el) el.textContent = t;
    };
    const release = await keepAwake();
    try {
      const res = await run(
        this.filmOptions(),
        (text, p, total) => {
          if (p && total) {
            const bar = document.getElementById('bf-bar');
            if (bar) bar.style.width = `${Math.round(p.fraction * 100)}%`;
            status(`${preview ? 'Vorschau' : 'Film'} wird erstellt … ${Math.round(p.fraction * 100)} %`);
          } else status(text);
        },
        { preview, signal: abort.signal },
      );
      this.film = { key, abort: null, res, url: URL.createObjectURL(res.file), preview, music };
      if (document.getElementById('bf-result')) {
        this.showFilm();
        $('bf-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } catch (err) {
      this.film = null;
      status(err instanceof ExportCancelled ? 'Abgebrochen.' : `Fehler: ${err instanceof Error ? err.message : String(err)}`);
      if (!(err instanceof ExportCancelled)) console.error(err);
      release();
      btns.forEach((b) => (b.disabled = false));
      return;
    }
    release();
    btns.forEach((b) => (b.disabled = false));
    const prog = document.getElementById('bf-progress');
    if (prog) prog.hidden = true;
  }

  // ---------- Buchten-Runde eines Törns ----------

  /** Plätze eines Törns in Besuchsreihenfolge (Start zuerst) mit ihren Aufnahmen */
  private roundStops(toernId: string): { a: Anchorage; visits: Visit[]; shots: BayShot[] }[] {
    const out: { a: Anchorage; visits: Visit[]; shots: BayShot[]; first: string }[] = [];
    for (const a of this.live()) {
      const vs = (this.visits.get(a.id) ?? []).filter((v) => v.toernId === toernId);
      if (!vs.length) continue;
      const first = vs.map((v) => `${v.date}|${v.start ? 0 : 1}`).sort()[0];
      out.push({ a, visits: vs, shots: shotsOf(a.id, this.shots), first });
    }
    return out.sort((x, y) => x.first.localeCompare(y.first));
  }

  private renderRound(): void {
    const box = document.getElementById('anc-round');
    if (!box) return;
    // nur eine Film-Bedienung zur Zeit im Dokument
    document.getElementById('anc-shots')?.replaceChildren();
    const tid = this.toernSel.value;
    const toern = this.toerns.find((t) => t.id === tid);
    if (!toern) {
      box.innerHTML = this.live().length ? `<p class="hint">🎬 Tipp: Oben einen Törn wählen, dann gibt es hier alle seine Buchten als einen Film.</p>` : '';
      return;
    }
    const stops = this.roundStops(tid);
    const withShots = stops.filter((s) => s.shots.length);
    if (withShots.length < 2) {
      box.innerHTML = `<h3>🎬 Buchten-Runde</h3><p class="hint" style="margin-top:0">Dafür brauchen mindestens zwei Plätze dieses Törns Aufnahmen für den Buchtenfilm (jetzt: ${withShots.length}). Im Steckbrief einer Bucht kannst du welche aus der Galerie hinzufügen.</p>`;
      return;
    }
    const sec = Math.round(roundFilmSeconds(withShots.map((s) => s.shots)));
    const missing = stops.length - withShots.length;
    box.innerHTML = this.filmControls(
      `🎬 Buchten-Runde „${esc(toern.name)}“`,
      `Die ${withShots.length} Plätze mit Aufnahmen in Besuchsreihenfolge: Übersichtskarte, dann je Bucht ein kurzer Ausschnitt mit Namen und wichtigsten Angaben. Etwa ${sec} s.${missing ? ` ${missing} ${missing === 1 ? 'Platz hat' : 'Plätze haben'} keine Aufnahmen und ${missing === 1 ? 'fehlt' : 'fehlen'}.` : ''}`,
      aiAvailable() ? '<div class="bay-ai" id="rf-ai"></div>' : '',
    );
    this.wireFilm(`round:${tid}`, () => this.renderRound(), (o, step, x) =>
      makeRoundFilm({ toern, stops: withShots, days: this.days, ...o }, step, x),
    );
    this.renderRoundAi(toern, withShots);
  }

  // ---------- KI-Texte für die Buchten-Runde (optional) ----------

  private renderRoundAi(toern: Toern, stops: { a: Anchorage; visits: Visit[] }[], status = ''): void {
    const box = document.getElementById('rf-ai');
    if (!box) return;
    const langs = new FilmText(toern.langs ?? loadDefaultLangs()).langs;
    const langText = langs.second ? `${LANG_FULL[langs.primary]} und ${LANG_FULL[langs.second]}` : LANG_FULL[langs.primary];
    const x = toern.roundAi?.off ? undefined : toern.roundAi;
    const tone = (x?.tone as Tone | undefined) ?? loadAiSettings().tone;
    const toneSel = `<select id="rf-ai-tone" aria-label="Ton">${TONES.map((t) => `<option value="${t.id}"${t.id === tone ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}</select>`;
    if (!x) {
      box.innerHTML = `
        <span class="lbl">✨ Texte vom KI-Helfer (optional)</span>
        <p class="hint" style="margin-top:0">Haiku schreibt einen Satz fürs Titelbild, zu jeder Bucht eine kurze Zeile und den Text für Instagram oder YouTube, auf ${esc(langText)}. Gesendet werden nur die Steckbriefe der Plätze, keine Bilder. Kostet etwa 0,1 Cent.</p>
        <div class="bay-ai-row">${toneSel}<button class="btn btn-secondary" type="button" id="rf-ai-go">✨ Texte vorschlagen</button></div>
        <p class="hint" id="rf-ai-status">${esc(status)}</p>`;
    } else {
      const rows = langs.second ? 3 : 2;
      box.innerHTML = `
        <span class="lbl">✨ Texte vom KI-Helfer</span>
        ${x.langs !== aiLangsKey(langs) ? `<p class="hint bay-ai-warn">⚠️ Die Texte sind für eine andere Filmsprache geschrieben und werden nicht verwendet. Bitte neu vorschlagen.</p>` : ''}
        <label class="bay-check"><input type="checkbox" id="rf-ai-intro-on"${x.useIntro ? ' checked' : ''}> Satz im Titelbild</label>
        <textarea id="rf-ai-intro" rows="${rows}" maxlength="180">${esc(x.intro)}</textarea>
        <label class="bay-check"><input type="checkbox" id="rf-ai-lines-on"${x.useLines ? ' checked' : ''}> Eine Zeile zu jeder Bucht</label>
        <div class="rf-lines">${stops
          .map((st, k) => `<label class="field">${k + 1} · ${esc(st.a.name)}<textarea data-line="${esc(st.a.id)}" rows="${rows}" maxlength="120">${esc(x.lines[st.a.id] ?? '')}</textarea></label>`)
          .join('')}</div>
        <label class="bay-check"><input type="checkbox" id="rf-ai-share-on"${x.useShare ? ' checked' : ''}> Text für Instagram oder YouTube vom KI-Helfer</label>
        <textarea id="rf-ai-share" rows="10">${esc(x.share)}</textarea>
        <div class="bay-ai-row">${toneSel}<button class="btn btn-secondary" type="button" id="rf-ai-go">✨ Neu vorschlagen</button></div>
        <button class="btn btn-secondary" type="button" id="rf-ai-reset">↺ Ohne KI-Texte</button>
        <p class="hint" id="rf-ai-status">${esc(status || `Bisher ${formatCost(x.costUsd)} für diese Texte. Änderungen werden sofort gespeichert.`)}</p>`;
      const save = async () => {
        const r = toern.roundAi;
        if (!r) return;
        r.useIntro = $<HTMLInputElement>('rf-ai-intro-on').checked;
        r.intro = $<HTMLTextAreaElement>('rf-ai-intro').value;
        r.useLines = $<HTMLInputElement>('rf-ai-lines-on').checked;
        box.querySelectorAll<HTMLTextAreaElement>('textarea[data-line]').forEach((t) => (r.lines[t.dataset.line!] = t.value.trim()));
        r.useShare = $<HTMLInputElement>('rf-ai-share-on').checked;
        r.share = $<HTMLTextAreaElement>('rf-ai-share').value;
        r.at = Date.now();
        await this.saveRoundAi(toern);
      };
      box.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input[type=checkbox], textarea').forEach((el) => (el.onchange = () => void save()));
      $('rf-ai-reset').onclick = async () => {
        if (!window.confirm('Die Texte des KI-Helfers für diese Runde löschen? Der Film nimmt dann wieder die feste Vorlage.')) return;
        toern.roundAi = { ...x, off: true, at: Date.now() };
        await this.saveRoundAi(toern);
        this.renderRoundAi(toern, stops, 'Gelöscht. Der Film nutzt wieder die feste Vorlage.');
      };
    }
    $('rf-ai-go').onclick = () => void this.suggestRoundAi(toern, stops);
  }

  /** Nur die KI-Texte in den gespeicherten Törn schreiben, damit andere Angaben (Crew, Sprache …) aktuell bleiben */
  private async saveRoundAi(toern: Toern): Promise<void> {
    const fresh = (await getToern(toern.id)) ?? toern;
    fresh.roundAi = toern.roundAi;
    await putToern(fresh);
  }

  private async suggestRoundAi(toern: Toern, stops: { a: Anchorage; visits: Visit[] }[]): Promise<void> {
    if (toern.roundAi && !toern.roundAi.off && !window.confirm('Neue Vorschläge ersetzen die jetzigen Texte des KI-Helfers, auch deine Änderungen daran. Weiter?')) return;
    const btn = $<HTMLButtonElement>('rf-ai-go');
    const status = $('rf-ai-status');
    const tone = ($<HTMLSelectElement>('rf-ai-tone').value as Tone) || 'locker';
    btn.disabled = true;
    status.textContent = '✨ Der KI-Helfer schreibt …';
    try {
      const ft = new FilmText(toern.langs ?? loadDefaultLangs());
      const dates = this.days.filter((d) => d.toernId === toern.id).map((d) => d.date).filter(Boolean).sort();
      const deFt = new FilmText({ primary: 'de', second: null });
      toern.roundAi = await suggestRoundTexts({
        toernName: toern.name,
        dates: dates.length ? deFt.dateRange(dates[0], dates[dates.length - 1]).join(' ') : '',
        stops: stops.map((st) => ({ place: st.a, facts: bayFactLines(st.a, null, st.visits.filter((v) => !v.start).map((v) => v.date)).filter((f) => !f.startsWith('Position')) })),
        langs: ft.langs,
        tone,
        footer: `(${noNavText(ft)})`,
        toernId: toern.id,
      });
      await this.saveRoundAi(toern);
      this.renderRoundAi(toern, stops, `Fertig (${formatCost(toern.roundAi.costUsd)}). Schau drüber und ändere, was nicht passt. Danach „🎬 Erstellen“.`);
    } catch (err) {
      btn.disabled = false;
      status.textContent = `⚠️ ${err instanceof AiError ? err.message : `Das hat nicht geklappt: ${(err as Error).message}`}`;
    }
  }

  private async shotAction(a: Anchorage, id: string, act: 'up' | 'down' | 'del'): Promise<void> {
    const list = shotsOf(a.id, this.shots);
    const i = list.findIndex((b) => b.id === id);
    if (i < 0) return;
    if (act === 'del') {
      if (!window.confirm('Diese Aufnahme aus dem Buchtenfilm entfernen? Der Tagesfilm bleibt, wie er ist.')) return;
      await deleteBayShot(id);
      this.shots = this.shots.filter((b) => b.id !== id);
    } else {
      const j = act === 'up' ? i - 1 : i + 1;
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      // Reihenfolge neu durchnummerieren, damit gleiche Werte nicht stören
      for (const [k, b] of list.entries()) {
        if (b.order !== k) {
          b.order = k;
          await putBayShot(b);
        }
      }
    }
    this.renderShots(a);
  }

  private async addShots(a: Anchorage, files: File[]): Promise<void> {
    const input = document.getElementById('anc-shot-file') as HTMLInputElement | null;
    if (input) input.disabled = true;
    const status = () => document.getElementById('anc-shot-status');
    const last = shotsOf(a.id, this.shots).at(-1)?.order ?? 0;
    let ok = 0;
    for (const [i, f] of files.entries()) {
      const kind = f.type.startsWith('video/') ? 'clip' : f.type.startsWith('image/') ? 'photo' : null;
      if (!kind) continue;
      const head = `Aufnahme ${i + 1} von ${files.length} wird abgelegt`;
      status()!.textContent = `${head} …`;
      try {
        const b = await makeBayShot({ kind, file: f, caption: '' }, { anchorageId: a.id }, last + 1 + i, (p) => {
          const el = status();
          if (el) el.textContent = `${head} … ${Math.round(p * 100)} %`;
        });
        await putBayShot(b);
        this.shots.push(b);
        ok++;
      } catch (err) {
        console.warn('Aufnahme nicht abgelegt:', err);
      }
    }
    const bad = files.length - ok;
    this.renderShots(a, `${ok} ${ok === 1 ? 'Aufnahme' : 'Aufnahmen'} hinzugefügt.${bad ? ` ${bad} ließ${bad === 1 ? '' : 'en'} sich nicht lesen.` : ''}`);
  }

  // ---------- Eingabe ----------

  private renderEdit(src: Anchorage, aiStatus = ''): void {
    const a: Anchorage = structuredClone(src);
    this.editing = { a, id: src.id };
    const seg = (key: 'kind' | 'hold' | 'swell', opts: { id: string; label: string }[]) =>
      `<div class="seg3" data-seg="${key}">${opts.map((o) => `<button type="button" data-v="${o.id}" class="${a[key] === o.id ? 'on' : ''}">${o.label}</button>`).join('')}</div>`;
    const visits = this.visits.get(src.id) ?? [];
    this.edit.innerHTML = `
      <div class="panel-head"><button class="back" type="button" data-back>‹ Zurück</button><h2>Ankerplatz-Notiz</h2></div>
      <div class="anc-form">
        ${visits.length ? `<p class="hint" style="margin-top:0">Aus ${visits.length === 1 ? 'dem Tag' : 'den Tagen'} ${visits.map((v) => fmtDate(v.date)).join(', ')}. Position ${posText(a.lat, a.lon)}.</p>` : `<p class="hint" style="margin-top:0">Position ${posText(a.lat, a.lon)} (Ende der GPX-Route).</p>`}
        ${aiAvailable()
          ? `<div class="bay-ai" id="ae-ai">
          <span class="lbl">✨ Aus freier Notiz ausfüllen (KI-Helfer)</span>
          <textarea id="ae-free" rows="3" maxlength="1500" placeholder="z. B. Sand mit Seegras, 5 bis 8 Meter, hält gut, offen nach Süden, Pizzeria Da Mario am Strand, früh kommen">${esc(this.freeText)}</textarea>
          <button class="btn btn-secondary" type="button" id="ae-free-go">✨ Felder ausfüllen</button>
          <div id="ae-free-res"></div>
          <p class="hint" id="ae-free-status">${esc(aiStatus || 'Einfach erzählen, gern mit dem Mikrofon der Tastatur. Du siehst die Änderungen vorher. Kostet etwa 0,02 Cent.')}</p>
        </div>`
          : ''}
        <label class="field">Name<input type="text" id="ae-name" maxlength="60" value="${esc(a.name)}"></label>
        <span class="lbl">Liegeplatz</span>${seg('kind', KINDS.map((k) => ({ id: k.id, label: `${k.icon} ${k.label}` })))}
        <span class="lbl">Grund</span><div class="chips" id="ae-ground">${GROUNDS.map((g) => `<button type="button" class="chip ${a.ground.includes(g) ? 'on' : ''}" data-g="${g}">${a.ground.includes(g) ? '✓ ' : ''}${g}</button>`).join('')}</div>
        <div class="two">
          <label class="field">Tiefe von (m)<input type="text" inputmode="decimal" id="ae-dmin" value="${a.depthMin ?? ''}" placeholder="z. B. 6"></label>
          <label class="field">bis (m)<input type="text" inputmode="decimal" id="ae-dmax" value="${a.depthMax ?? ''}" placeholder="z. B. 9"></label>
        </div>
        <span class="lbl">Halt</span>${seg('hold', HOLDS)}
        <span class="lbl">Schwell</span>${seg('swell', SWELLS)}
        <span class="lbl">Geschützt bei Wind aus … (Richtungen antippen)</span>
        <div class="rose-wrap" id="ae-rose">${roseSvg(a.shield, 220, { tap: true })}</div>
        <label class="field">Restaurant<input type="text" id="ae-resto" maxlength="160" value="${esc(a.resto)}" placeholder="z. B. Lo Scoglio, 10 min mit dem Dinghy, reservieren"></label>
        <label class="field">Notizen<textarea id="ae-notes" rows="4" maxlength="1000" placeholder="z. B. früh kommen, Schutzgebiet nur Bojen, Schnorcheln an der Nordseite">${esc(a.notes)}</textarea></label>
        <span class="lbl">Bewertung</span><div class="star-row" id="ae-stars"></div>
        <span class="lbl">Foto</span>
        <div id="ae-photo"></div>
        <label class="btn btn-secondary" style="display:flex;align-items:center;justify-content:center">📷 Foto wählen<input type="file" accept="image/*" id="ae-file" hidden></label>
        <button class="btn btn-primary" type="button" id="ae-save" style="margin-top:18px">💾 Speichern</button>
        <p class="hint" id="ae-status"></p>
      </div>`;
    const drawStars = () => {
      $('ae-stars').innerHTML = [1, 2, 3, 4, 5].map((n) => `<button type="button" data-s="${n}" aria-label="${n} Sterne">${n <= a.stars ? '★' : '☆'}</button>`).join('');
    };
    const drawPhoto = () => {
      $('ae-photo').innerHTML = a.photo ? `<img src="${a.photo}" alt="" style="width:100%;max-height:200px;object-fit:cover;border-radius:12px;display:block;margin-bottom:8px">` : '<p class="hint" style="margin-top:0">Noch kein Foto.</p>';
    };
    drawStars();
    drawPhoto();
    this.edit.querySelectorAll<HTMLElement>('[data-seg]').forEach((box) =>
      box.addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-v]');
        if (!b) return;
        const key = box.dataset.seg as 'kind' | 'hold' | 'swell';
        const v = b.dataset.v ?? '';
        const next = a[key] === v ? '' : v; // nochmal tippen = abwählen
        (a as unknown as Record<string, string>)[key] = next;
        box.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.v === next));
      }),
    );
    $('ae-ground').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-g]');
      if (!b) return;
      const g = b.dataset.g!;
      a.ground = a.ground.includes(g) ? a.ground.filter((x) => x !== g) : GROUNDS.filter((x) => x === g || a.ground.includes(x));
      b.classList.toggle('on', a.ground.includes(g));
      b.textContent = `${a.ground.includes(g) ? '✓ ' : ''}${g}`;
    });
    $('ae-rose').addEventListener('click', (e) => {
      const d = (e.target as Element).closest('[data-dir]')?.getAttribute('data-dir') as Dir | null;
      if (!d) return;
      a.shield = a.shield.includes(d) ? a.shield.filter((x) => x !== d) : DIRS.filter((x) => x === d || a.shield.includes(x));
      $('ae-rose').innerHTML = roseSvg(a.shield, 220, { tap: true });
    });
    $('ae-stars').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-s]');
      if (!b) return;
      const n = Number(b.dataset.s);
      a.stars = a.stars === n ? 0 : n;
      drawStars();
    });
    $<HTMLInputElement>('ae-file').addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
        a.photo = toDataUrl(bmp, 960);
        bmp.close();
        drawPhoto();
      } catch {
        $('ae-status').textContent = 'Das Foto ließ sich nicht lesen.';
      }
    });
    const readForm = () => {
      const num = (id: string) => {
        const v = $<HTMLInputElement>(id).value.trim().replace(',', '.');
        const n = Number(v);
        return v && Number.isFinite(n) && n >= 0 ? Math.round(n * 10) / 10 : null;
      };
      a.name = $<HTMLInputElement>('ae-name').value.trim() || src.name;
      a.depthMin = num('ae-dmin');
      a.depthMax = num('ae-dmax');
      if (a.depthMin != null && a.depthMax != null && a.depthMax < a.depthMin) [a.depthMin, a.depthMax] = [a.depthMax, a.depthMin];
      a.resto = $<HTMLInputElement>('ae-resto').value.trim();
      a.notes = $<HTMLTextAreaElement>('ae-notes').value.trim();
    };
    if (document.getElementById('ae-free-go')) {
      $<HTMLTextAreaElement>('ae-free').oninput = (e) => (this.freeText = (e.target as HTMLTextAreaElement).value);
      $('ae-free-go').onclick = () => void this.fillFromText(a, readForm);
    }
    $('ae-save').addEventListener('click', async () => {
      readForm();
      a.updatedAt = Date.now();
      try {
        await putAnchorage(a);
      } catch (err) {
        $('ae-status').textContent = `Speichern ging nicht: ${err instanceof Error ? err.message : String(err)}`;
        return;
      }
      const i = this.places.findIndex((p) => p.id === a.id);
      if (i >= 0) this.places[i] = a;
      this.editing = null;
      this.freeText = '';
      void this.updateTile();
      history.back();
    });
  }

  /** KI-Helfer: Felder aus der freien Notiz vorschlagen, Änderungen zum Abhaken zeigen */
  private async fillFromText(a: Anchorage, readForm: () => void): Promise<void> {
    const text = $<HTMLTextAreaElement>('ae-free').value.trim();
    const status = $('ae-free-status');
    const res = $('ae-free-res');
    if (text.length < 4) {
      status.textContent = 'Bitte erst ein paar Stichworte eintippen oder einsprechen.';
      return;
    }
    const btn = $<HTMLButtonElement>('ae-free-go');
    btn.disabled = true;
    res.replaceChildren();
    status.textContent = '✨ Der KI-Helfer liest deine Notiz …';
    let fill: AnchorFill;
    let cost = 0;
    try {
      const tid = this.visits.get(a.id)?.[0]?.toernId ?? null;
      ({ fill, costUsd: cost } = await fillAnchorage(a, text, tid));
    } catch (err) {
      btn.disabled = false;
      status.textContent = `⚠️ ${err instanceof AiError ? err.message : `Das hat nicht geklappt: ${(err as Error).message}`}`;
      return;
    }
    btn.disabled = false;
    readForm();
    const lab = (list: { id: string; label: string }[], v: string) => list.find((x) => x.id === v)?.label ?? '–';
    const depth = (x: { depthMin: number | null; depthMax: number | null }) =>
      x.depthMin == null && x.depthMax == null ? '–' : x.depthMin === x.depthMax || x.depthMax == null ? `${x.depthMin ?? x.depthMax} m` : `${x.depthMin}–${x.depthMax} m`;
    const dirs = (d: Dir[]) => (d.length ? d.map((x) => DIR_DE[x]).join(', ') : '–');
    const kinds = KINDS.map((k) => ({ id: k.id as string, label: `${k.icon} ${k.label}` }));
    const notes = fill.notes && !a.notes.includes(fill.notes) ? (a.notes ? `${a.notes} ${fill.notes}` : fill.notes) : undefined;
    type Change = { key: string; label: string; from: string; to: string; apply: () => void };
    const ch: Change[] = [];
    if (fill.kind && fill.kind !== a.kind) ch.push({ key: 'kind', label: 'Liegeplatz', from: lab(kinds, a.kind), to: lab(kinds, fill.kind), apply: () => (a.kind = fill.kind!) });
    if (fill.ground && fill.ground.join() !== a.ground.join()) ch.push({ key: 'ground', label: 'Grund', from: a.ground.join(', ') || '–', to: fill.ground.join(', '), apply: () => (a.ground = fill.ground!) });
    if (fill.depthMin !== undefined && (fill.depthMin !== a.depthMin || fill.depthMax !== a.depthMax)) {
      ch.push({ key: 'depth', label: 'Tiefe', from: depth(a), to: depth({ depthMin: fill.depthMin, depthMax: fill.depthMax ?? null }), apply: () => ((a.depthMin = fill.depthMin!), (a.depthMax = fill.depthMax ?? null)) });
    }
    if (fill.hold && fill.hold !== a.hold) ch.push({ key: 'hold', label: 'Halt', from: lab(HOLDS, a.hold), to: lab(HOLDS, fill.hold), apply: () => (a.hold = fill.hold!) });
    if (fill.swell && fill.swell !== a.swell) ch.push({ key: 'swell', label: 'Schwell', from: lab(SWELLS, a.swell), to: lab(SWELLS, fill.swell), apply: () => (a.swell = fill.swell!) });
    if (fill.shield && fill.shield.join() !== a.shield.join()) ch.push({ key: 'shield', label: 'Geschützt bei Wind aus', from: dirs(a.shield), to: dirs(fill.shield), apply: () => (a.shield = fill.shield!) });
    if (fill.resto && fill.resto !== a.resto) ch.push({ key: 'resto', label: 'Restaurant', from: a.resto || '–', to: fill.resto, apply: () => (a.resto = fill.resto!) });
    if (notes) ch.push({ key: 'notes', label: a.notes ? 'Notizen ergänzen' : 'Notizen', from: a.notes || '–', to: notes, apply: () => (a.notes = notes) });
    if (fill.stars && fill.stars !== a.stars) ch.push({ key: 'stars', label: 'Bewertung', from: a.stars ? stars(a.stars) : '–', to: stars(fill.stars), apply: () => (a.stars = fill.stars!) });
    if (!ch.length) {
      status.textContent = `Nichts Neues gefunden, die Felder passen schon (${formatCost(cost)}).`;
      return;
    }
    res.innerHTML = `<ul class="ae-fill">${ch
      .map((c, i) => `<li><label class="bay-check"><input type="checkbox" data-i="${i}" checked><span><b>${esc(c.label)}</b><small>${esc(c.from)} → <em>${esc(c.to)}</em></small></span></label></li>`)
      .join('')}</ul>
      <div class="anc-btns"><button class="btn btn-primary" type="button" id="ae-free-ok">✓ Übernehmen</button><button class="btn btn-secondary" type="button" id="ae-free-no">Verwerfen</button></div>`;
    status.textContent = `${ch.length} ${ch.length === 1 ? 'Änderung' : 'Änderungen'} gefunden (${formatCost(cost)}). Abhaken, was passt.`;
    $('ae-free-no').onclick = () => {
      res.replaceChildren();
      status.textContent = 'Verworfen. Die Felder sind unverändert.';
    };
    $('ae-free-ok').onclick = () => {
      const on = [...res.querySelectorAll<HTMLInputElement>('input[data-i]')].filter((x) => x.checked).map((x) => ch[Number(x.dataset.i)]);
      readForm();
      for (const c of on) c.apply();
      this.renderEdit(a, on.length ? `✓ ${on.length} ${on.length === 1 ? 'Feld' : 'Felder'} übernommen. Bitte prüfen und unten speichern.` : 'Nichts übernommen.');
    };
  }

  // ---------- PDF ----------

  private async makePdf(): Promise<void> {
    const btn = $<HTMLButtonElement>('anc-pdf-btn');
    btn.disabled = true;
    $('anc-pdf').hidden = true;
    $('anc-status').textContent = 'Revierhandbuch wird erstellt …';
    try {
      // von West nach Ost, dann Nord nach Süd: so folgen die Nummern grob der Küste
      const list = this.filtered().sort((a, b) => a.lon - b.lon || b.lat - a.lat);
      const vs = list.flatMap((a) => this.visits.get(a.id) ?? []);
      const tids = new Set(vs.map((v) => v.toernId));
      const years = vs.map((v) => v.date.slice(0, 4)).filter(Boolean).sort();
      const yr = years.length ? (years[0] === years[years.length - 1] ? years[0] : `${years[0]}–${years[years.length - 1]}`) : '';
      const tName = this.toerns.find((t) => t.id === this.toernSel.value)?.name;
      const subtitle = [
        `${list.length} ${list.length === 1 ? 'Platz' : 'Plätze'}`,
        tName ? `aus „${tName}“` : tids.size ? `aus ${tids.size} ${tids.size === 1 ? 'Törn' : 'Törns'}` : '',
        yr ? `(${yr})` : '',
      ].filter(Boolean).join(' ');
      this.pdf = await makeHandbook({ places: list, visits: this.visits, subtitle, fileBase: `Revierhandbuch${tName ? `-${tName.replace(/[^\p{L}\p{N}]+/gu, '-')}` : ''}` });
      $('anc-status').textContent = `Fertig: ${this.pdf.name}`;
      $('anc-pdf').hidden = false;
      $('anc-share').hidden = !canShareFile(this.pdf);
    } catch (err) {
      console.error(err);
      $('anc-status').textContent = `Fehler: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      btn.disabled = false;
    }
  }
}
