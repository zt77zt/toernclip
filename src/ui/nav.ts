/**
 * Navigation: Leiste unten mit vier Bereichen (Heute, Törn, Crew, Mehr), Unterseiten (Panels)
 * per Kachel, Schritt-Kacheln im Bereich Heute und schwebender Knopf „Film erstellen“.
 *
 * Panels sind <details class="panel">: geöffnet = sichtbar. So feuern die vorhandenen
 * toggle-Handler der Panels (Meilenkonto, Briefing, KI-Texte) wie vorher beim Aufklappen.
 *
 * Zurück-Taste (Android): Unterseite → Bereich → Heute → App verlassen.
 */
export type Tab = 'heute' | 'toern' | 'crew' | 'mehr';
const TABS: Tab[] = ['heute', 'toern', 'crew', 'mehr'];
const TITLES: Record<Tab, string> = { heute: 'Törnclip', toern: 'Törn', crew: 'Crew', mehr: 'Mehr' };

interface NavState {
  tab: Tab;
  panel: string | null;
  depth: number;
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) =>
  [...root.querySelectorAll(sel)] as T[];

let state: NavState = { tab: 'heute', panel: null, depth: 0 };
let afterPop: (() => void) | null = null;
const homeScroll: Partial<Record<Tab, number>> = {};

function view(tab: Tab): HTMLElement {
  return $(`.view[data-view="${tab}"]`);
}

function toernName(): string {
  const sel = document.getElementById('toern-select') as HTMLSelectElement | null;
  const o = sel?.selectedOptions[0];
  return o && o.value !== '__new' && !o.textContent?.startsWith('➕') ? (o.textContent ?? '') : '';
}

function updateHeader(): void {
  const name = toernName();
  const title = $('#view-title');
  title.textContent = state.tab === 'toern' && name ? name : TITLES[state.tab];
  const chip = $<HTMLButtonElement>('#toern-chip');
  chip.hidden = !name || state.tab === 'toern' || state.tab === 'mehr';
  chip.textContent = `⛵ ${name}`;
}

/** Zustand anzeigen (ohne Verlauf zu ändern). */
function apply(next: NavState): void {
  const prev = state;
  if (prev.tab !== next.tab || prev.panel !== next.panel) {
    if (!prev.panel) homeScroll[prev.tab] = window.scrollY;
  }
  state = next;
  for (const t of TABS) view(t).hidden = t !== next.tab;
  for (const b of $$<HTMLButtonElement>('#tabbar [data-tab]')) b.classList.toggle('on', b.dataset.tab === next.tab);
  const v = view(next.tab);
  const home = $('.view-home', v);
  home.hidden = !!next.panel;
  for (const p of $$<HTMLDetailsElement>('details.panel', v)) {
    const open = p.id === next.panel;
    if (p.open !== open) p.open = open;
  }
  // Meilenkonto bei jedem Öffnen von „Mehr“ neu rechnen
  if (next.tab === 'mehr' && prev.tab !== 'mehr') {
    const miles = document.getElementById('miles-card');
    miles?.dispatchEvent(new Event('toggle'));
  }
  updateHeader();
  updateFab();
  window.scrollTo({ top: next.panel ? 0 : (homeScroll[next.tab] ?? 0), behavior: 'instant' as ScrollBehavior });
}

export function openTab(tab: Tab): void {
  if (tab === state.tab && state.panel) {
    history.back();
    return;
  }
  if (tab === state.tab) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  const target = tab === 'heute' ? 0 : 1;
  const go = () => {
    if (target === 0) apply({ tab, panel: null, depth: 0 });
    else if (state.depth === 0) {
      const s = { tab, panel: null, depth: 1 };
      history.pushState(s, '');
      apply(s);
    } else {
      const s = { tab, panel: null, depth: 1 };
      history.replaceState(s, '');
      apply(s);
    }
  };
  const back = state.depth - target;
  if (back > 0 && (target === 0 || state.panel)) {
    afterPop = go;
    history.go(-(target === 0 ? state.depth : state.depth - 1));
  } else go();
}

export function openPanel(id: string): void {
  const s = { tab: state.tab, panel: id, depth: state.depth + 1 };
  history.pushState(s, '');
  apply(s);
}

/** Weitere Ebene innerhalb einer Unterseite (z. B. Steckbrief eines Ankerplatzes); die Zurück-Taste kehrt zurück. */
export function pushSub(extra: Record<string, unknown>): void {
  const s = { tab: state.tab, panel: state.panel, depth: state.depth + 1, ...extra };
  history.pushState(s, '');
  state = s;
  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
}

/** Unterseite in einem anderen Bereich öffnen (z. B. aus Heute in Mehr → Ankerplätze) */
export function openPanelIn(tab: Tab, id: string, then?: () => void): void {
  if (state.tab === tab && state.panel === id) {
    then?.();
    return;
  }
  openTab(tab);
  // openTab kann über history.go asynchron springen
  setTimeout(() => {
    openPanel(id);
    then?.();
  }, 60);
}

/** Ergebnis-Karte (Video) dort zeigen, wo sie hingehört: Tagesfilm in Heute, sonst im Törn. */
export function placeResult(where: 'heute' | 'toern'): void {
  const card = document.getElementById('result-card');
  const slot = document.getElementById(where === 'heute' ? 'heute-result-slot' : 'toern-result-slot');
  if (card && slot && card.parentElement !== slot) slot.append(card);
  if (where === 'toern') homeScroll.toern = 0;
  if (state.tab !== where || state.panel) openTab(where);
}

// ---- Schritte im Bereich Heute ----
function stepState(): { day: boolean; media: number; cuts: number; film: boolean } {
  const val = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.value.trim() ?? '';
  return {
    day: !!(val('day-date') && val('day-start') && val('day-dest')),
    media: document.querySelectorAll('#photo-list > li').length,
    cuts: document.querySelectorAll('#cut-list > li').length,
    film: (() => {
      const rc = document.getElementById('result-card');
      return !!rc && !rc.hidden && rc.parentElement?.id === 'heute-result-slot' && rc.dataset.kind === 'day';
    })(),
  };
}

/** Gewählter Törn mit den Daten seiner gespeicherten Tage (für „Tag 3“). Wird von main.ts gesetzt. */
let dayInfo: () => { name: string; dates: string[] } | null = () => null;
export function setDayInfo(fn: typeof dayInfo): void {
  dayInfo = fn;
  schedule();
}

/** Text nur schreiben, wenn er sich ändert (sonst löst der MutationObserver endlos aus). */
function setText(el: HTMLElement | null, text: string): void {
  if (el && el.textContent !== text) el.textContent = text;
}

/** Welcher Tag im Törn ist das Datum? Nach Datum gezählt, ein schon gespeicherter Tag behält seine Stelle. */
export function dayNumber(dates: string[], date: string): { n: number; saved: boolean } {
  const uniq = [...new Set(dates)].sort();
  const i = uniq.indexOf(date);
  if (i >= 0) return { n: i + 1, saved: true };
  return { n: uniq.filter((d) => d < date).length + 1, saved: false };
}

function updateDayTitle(): void {
  const date = (document.getElementById('day-date') as HTMLInputElement | null)?.value ?? '';
  const info = dayInfo();
  const sub = document.getElementById('day-sub');
  let title = 'Der Tag';
  let tile = 'Tag';
  let hint = '';
  if (info && date) {
    const { n, saved } = dayNumber(info.dates, date);
    const count = new Set(info.dates).size;
    title = tile = `Tag ${n}`;
    hint = saved
      ? `im Törn „${info.name}“ · schon gespeichert, wird beim Speichern ersetzt`
      : `im Törn „${info.name}“ · ${count === 0 ? 'noch kein Tag' : count === 1 ? '1 Tag' : `${count} Tage`} gespeichert`;
  }
  setText(document.getElementById('day-title'), title);
  setText($('#steps [data-go="sec-day"] span'), tile);
  if (sub) {
    setText(sub, hint);
    if (sub.hidden !== !hint) sub.hidden = !hint;
  }
}

function updateSteps(): void {
  const s = stepState();
  const set = (go: string, done: boolean, icon: string, label: string) => {
    const b = $(`#steps [data-go="${go}"]`);
    if (b.classList.contains('done') !== done) b.classList.toggle('done', done);
    setText($('b', b), done ? '✓' : icon);
    if (label) setText($('span', b), label);
  };
  set('sec-day', s.day, '📅', '');
  set('sec-media', s.media > 0, '📷', s.media > 0 ? `${s.media} ${s.media === 1 ? 'Aufnahme' : 'Aufnahmen'}` : 'Aufnahmen');
  set('sec-trans', s.cuts > 0, '✨', s.cuts > 0 ? `${s.cuts} ${s.cuts === 1 ? 'Übergang' : 'Übergänge'}` : 'Übergänge');
  set('sec-render', s.film, '🎬', 'Film');
  updateDayTitle();
  const n = document.querySelectorAll('#toern-days > li').length;
  const sub = document.getElementById('gesamt-sub');
  if (sub) setText(sub, n ? `${n} ${n === 1 ? 'Tagesfilm' : 'Tagesfilme'} · mit Gesamtroute, Crew, Musik und Abspann` : 'Noch keine Tagesfilme in diesem Törn');
}

let renderVisible = false;
let resultVisible = false;
function updateFab(): void {
  const fab = $<HTMLButtonElement>('#fab-render');
  const render = document.getElementById('render-btn') as HTMLButtonElement | null;
  const busy = !document.getElementById('progress-box')?.hidden;
  fab.hidden = state.tab !== 'heute' || !!state.panel || !render || render.disabled || renderVisible || resultVisible || busy;
}

let raf = 0;
function schedule(): void {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    updateSteps();
    updateFab();
    updateHeader();
    syncTiles();
  });
}

/** Kacheln verstecken, wenn ihr Panel ausgeblendet ist (z. B. KI-Texte ohne Schlüssel). */
function syncTiles(): void {
  for (const t of $$('[data-open]')) {
    const p = document.getElementById(t.dataset.open ?? '');
    const hide = !p || p.hidden;
    if (t.hidden !== hide) t.hidden = hide;
  }
  const key = document.getElementById('ai-key') as HTMLInputElement | null;
  const st = document.getElementById('ai-state');
  setText(st, key?.value ? 'an ›' : 'aus ›');
}

export function initNav(): void {
  history.replaceState(state, '');
  window.addEventListener('popstate', (e) => {
    const s = (e.state as NavState | null) ?? { tab: 'heute', panel: null, depth: 0 };
    apply(s);
    const f = afterPop;
    afterPop = null;
    f?.();
  });
  for (const b of $$<HTMLButtonElement>('#tabbar [data-tab]')) b.onclick = () => openTab(b.dataset.tab as Tab);
  document.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-open],[data-back],[data-go]');
    if (!el) return;
    if (el.dataset.open) openPanel(el.dataset.open);
    else if (el.hasAttribute('data-back')) history.back();
    else if (el.dataset.go) {
      const sec = document.getElementById(el.dataset.go);
      const bar = document.getElementById('steps');
      if (sec) window.scrollTo({ top: sec.getBoundingClientRect().top + window.scrollY - (bar?.offsetHeight ?? 0) - 8, behavior: 'smooth' });
    }
  });
  // Summary der Panels nicht als Klappschalter benutzen
  for (const p of $$<HTMLDetailsElement>('details.panel, #miles-card')) {
    $('summary', p)?.addEventListener('click', (e) => e.preventDefault());
  }
  $<HTMLButtonElement>('#toern-chip').onclick = () => openTab('toern');
  $<HTMLButtonElement>('#fab-render').onclick = () => {
    (document.getElementById('render-btn') as HTMLButtonElement | null)?.click();
    updateFab();
  };

  // aktiven Schritt markieren und Film-Knopf ausblenden, solange „Video erstellen“ zu sehen ist
  const io = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        if ((en.target as HTMLElement).id === 'sec-render') renderVisible = en.isIntersecting;
        if ((en.target as HTMLElement).id === 'result-card') resultVisible = en.isIntersecting && (en.target as HTMLElement).parentElement?.id === 'heute-result-slot';
      }
      updateFab();
    },
    { threshold: [0, 0.25, 0.5, 1] },
  );
  for (const sec of $$('.step-sec')) io.observe(sec);
  const rc = document.getElementById('result-card');
  if (rc) io.observe(rc);
  window.addEventListener(
    'scroll',
    () => {
      if (state.tab !== 'heute' || state.panel) return;
      // der Abschnitt, der gerade das obere Drittel füllt
      let best: string | null = null;
      const line = window.innerHeight * 0.35;
      for (const sec of $$('.step-sec')) if (sec.getBoundingClientRect().top < line) best = sec.id;
      best ??= 'sec-day';
      for (const b of $$('#steps .step')) b.classList.toggle('on', b.dataset.go === best);
    },
    { passive: true },
  );

  new MutationObserver(schedule).observe(document.querySelector('main') as HTMLElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['hidden', 'disabled'],
  });
  new MutationObserver(schedule).observe(document.querySelector('.statusbar') as HTMLElement, {
    subtree: true,
    attributes: true,
    attributeFilter: ['hidden'],
  });
  document.addEventListener('input', schedule);
  document.addEventListener('change', schedule);
  apply(state);
  schedule();
}
