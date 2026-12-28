import { getTransition, STYLES, TRANSITIONS, transitionSeconds, type StyleId } from '../transitions';
import { emptyPlan, ensureCuts, reroll, type TransitionPlan } from '../transitions/plan';
import type { SceneCut } from '../render/scene';

const KEY_PREFIX = 'toernclip.transitions.';

/**
 * Bedienfeld für die Übergänge: Stil, Neu würfeln, Auswahl pro Schnitt.
 * Die Auswahl wird pro Tag (Datum) auf dem Gerät gespeichert.
 */
export class TransitionsPanel {
  private plan: TransitionPlan = emptyPlan();
  private date = '';
  private labels: string[] = [];
  private disabled = false;
  /** Begründungen der KI pro Schnitt (nur bis zum nächsten Tag) */
  private notes: string[] = [];

  constructor(
    private readonly styleBox: HTMLElement,
    private readonly rerollBtn: HTMLButtonElement,
    private readonly list: HTMLOListElement,
    private readonly onChange: () => void,
    /** Eingeklappter Bereich mit der Schnitt-Liste und sein Titel */
    private readonly fold: { box: HTMLDetailsElement; title: HTMLElement },
  ) {
    rerollBtn.addEventListener('click', () => {
      this.update(reroll(this.plan));
    });
    this.renderStyles();
  }

  /** Lädt die gespeicherte Auswahl des Tages. */
  setDate(date: string): void {
    if (date === this.date) return;
    this.date = date;
    this.notes = [];
    let loaded: TransitionPlan | null = null;
    try {
      const raw = localStorage.getItem(KEY_PREFIX + date);
      if (raw) loaded = JSON.parse(raw) as TransitionPlan;
    } catch {
      loaded = null;
    }
    const base = loaded && Array.isArray(loaded.cuts) ? loaded : emptyPlan();
    this.plan = ensureCuts(base, this.labels.length);
    this.renderStyles();
    this.renderCuts();
    if (this.plan.cuts.length !== base.cuts.length) this.save();
  }

  /** Legt die Schnitte fest, z. B. ["Titel → 1", "1 → 2", "2 → Schluss"]. */
  setCutLabels(labels: string[]): void {
    const same = labels.length === this.labels.length && labels.every((l, i) => l === this.labels[i]);
    if (same) return;
    this.labels = labels;
    const before = this.plan.cuts.length;
    this.plan = ensureCuts(this.plan, labels.length);
    this.renderCuts();
    if (before !== this.plan.cuts.length) this.save();
  }

  setDisabled(b: boolean): void {
    this.disabled = b;
    this.rerollBtn.disabled = b;
    this.renderStyles();
    this.renderCuts();
  }

  /** Übernimmt die Vorschläge der KI als festgelegte Übergänge (✋), mit Begründung unter jedem Schnitt. */
  applyChoices(picks: { id: string; why: string }[]): void {
    const cuts = this.plan.cuts.map((c) => ({ ...c }));
    picks.forEach((p, i) => {
      if (i < cuts.length) cuts[i] = { id: getTransition(p.id).id, manual: true };
    });
    this.notes = picks.map((p) => p.why);
    this.update({ ...this.plan, cuts });
    // Begründungen der KI gleich zeigen
    this.fold.box.open = true;
  }

  /** Name des eingestellten Stils, z. B. „Maritim“. */
  styleName(): string {
    return STYLES.find((s) => s.id === this.plan.style)?.name ?? 'Gemischt';
  }

  sceneCuts(): SceneCut[] {
    return this.plan.cuts.slice(0, this.labels.length).map((c) => ({ transition: c.id, seconds: transitionSeconds(c.id, this.plan.style) }));
  }

  cutSeconds(): number[] {
    return this.sceneCuts().map((c) => c.seconds);
  }

  private update(plan: TransitionPlan): void {
    this.plan = plan;
    this.save();
    this.renderStyles();
    this.renderCuts();
    this.onChange();
  }

  private save(): void {
    if (!this.date) return;
    try {
      localStorage.setItem(KEY_PREFIX + this.date, JSON.stringify(this.plan));
    } catch {
      /* Speicher voll: Auswahl gilt dann nur bis zum Schließen */
    }
  }

  private renderStyles(): void {
    this.styleBox.replaceChildren(
      ...STYLES.map((s) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'seg-btn' + (s.id === this.plan.style ? ' active' : '');
        b.textContent = s.name;
        b.disabled = this.disabled;
        b.setAttribute('aria-pressed', String(s.id === this.plan.style));
        b.onclick = () => {
          if (s.id === this.plan.style) return;
          this.update(reroll({ ...this.plan, style: s.id as StyleId }));
        };
        return b;
      }),
    );
  }

  private renderCuts(): void {
    const manual = this.sceneCuts().filter((_, i) => this.plan.cuts[i].manual).length;
    this.fold.box.hidden = !this.labels.length;
    this.fold.title.textContent = `Einzelne Übergänge ändern (${manual ? `${manual} von ${this.labels.length} festgelegt` : this.labels.length})`;
    this.list.replaceChildren(
      ...this.labels.map((label, i) => {
        const cut = this.plan.cuts[i];
        const li = document.createElement('li');
        li.className = 'cut-item' + (cut?.manual ? ' manual' : '');
        const lab = document.createElement('span');
        lab.className = 'cut-label';
        lab.textContent = label;

        const sel = document.createElement('select');
        sel.disabled = this.disabled;
        for (const cat of ['klassisch', 'maritim', 'wow', 'kunst'] as const) {
          const group = document.createElement('optgroup');
          group.label = cat === 'klassisch' ? 'Klassisch' : cat === 'maritim' ? 'Maritim' : cat === 'wow' ? 'Wow-Effekte' : 'Künstlerisch';
          for (const t of TRANSITIONS.filter((x) => x.category === cat)) {
            const o = document.createElement('option');
            o.value = t.id;
            o.textContent = t.name;
            group.append(o);
          }
          sel.append(group);
        }
        sel.value = getTransition(cut?.id ?? 'fade').id;
        sel.onchange = () => {
          const cuts = this.plan.cuts.map((c) => ({ ...c }));
          cuts[i] = { id: sel.value, manual: true };
          this.notes[i] = '';
          this.update({ ...this.plan, cuts });
        };

        const reset = document.createElement('button');
        reset.type = 'button';
        reset.className = 'icon-btn';
        reset.textContent = cut?.manual ? '✋' : '🎲';
        reset.title = cut?.manual ? 'Von Hand gewählt – antippen für Zufall' : 'Zufällig – antippen zum Neu würfeln';
        reset.setAttribute('aria-label', reset.title);
        reset.disabled = this.disabled;
        reset.onclick = () => {
          const cuts = this.plan.cuts.map((c) => ({ ...c }));
          cuts[i] = { ...cuts[i], manual: false };
          // nur diesen Schnitt neu würfeln
          const others = cuts.map((c, k) => (k === i ? c : { ...c, manual: true }));
          const rolled = reroll({ ...this.plan, cuts: others });
          cuts[i] = { id: rolled.cuts[i].id, manual: false };
          this.notes[i] = '';
          this.update({ ...this.plan, cuts });
        };

        li.append(lab, sel, reset);
        if (this.notes[i]) {
          const note = document.createElement('p');
          note.className = 'cut-note hint';
          note.textContent = `✨ ${this.notes[i]}`;
          li.append(note);
        }
        return li;
      }),
    );
  }
}
