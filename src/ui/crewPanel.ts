import type { CrewFunction } from '../certificate/certificate';
import type { CrewMember } from '../render/crewCard';
import { putToern, type Toern } from '../store/db';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const FN_LABELS: [CrewFunction, string][] = [
  ['crew', 'Crewmitglied'],
  ['coskipper', 'Co-Skipper'],
  ['watch', 'Wachführer'],
  ['navigator', 'Navigator'],
];

/** Crew eines Törns bearbeiten (Name und Funktion), wird beim Törn gespeichert. */
export class CrewPanel {
  private toern: Toern | null = null;
  private crew: CrewMember[] = [];
  private timer = 0;
  private readonly list = $<HTMLOListElement>('crew-list');
  private readonly count = $('crew-count');
  private readonly addBtn = $<HTMLButtonElement>('crew-add');

  constructor(private readonly onChange: (crew: CrewMember[]) => void) {
    this.addBtn.addEventListener('click', () => {
      this.crew.push({ name: '', fn: 'crew' });
      this.render();
      this.list.querySelector<HTMLInputElement>('li:last-child input')?.focus();
      this.save();
    });
  }

  set(toern: Toern | null): void {
    if (toern?.id === this.toern?.id && toern) {
      this.toern = toern;
      return;
    }
    this.toern = toern;
    this.crew = (toern?.crew ?? []).map((m) => ({ ...m }));
    this.render();
    this.addBtn.disabled = !toern;
  }

  members(): CrewMember[] {
    return this.crew.filter((m) => m.name.trim());
  }

  private render(): void {
    this.list.replaceChildren(
      ...this.crew.map((m, i) => {
        const li = document.createElement('li');
        li.className = 'crew-row';
        const name = Object.assign(document.createElement('input'), {
          type: 'text',
          value: m.name,
          maxLength: 60,
          placeholder: 'Vor- und Nachname',
          autocomplete: 'off',
        });
        name.addEventListener('input', () => {
          m.name = name.value;
          this.save();
        });
        const fn = document.createElement('select');
        for (const [v, label] of FN_LABELS) fn.append(Object.assign(document.createElement('option'), { value: v, textContent: label }));
        fn.value = m.fn;
        fn.addEventListener('change', () => {
          m.fn = fn.value as CrewFunction;
          this.save();
        });
        const del = Object.assign(document.createElement('button'), { className: 'icon-btn', textContent: '✕', type: 'button' });
        del.setAttribute('aria-label', 'Entfernen');
        del.addEventListener('click', () => {
          this.crew.splice(i, 1);
          this.render();
          this.save();
        });
        li.append(name, del, fn);
        return li;
      }),
    );
    this.updateCount();
  }

  private updateCount(): void {
    const n = this.members().length;
    this.count.textContent = n ? `(${n} + Skipper)` : '';
  }

  private save(): void {
    this.updateCount();
    clearTimeout(this.timer);
    this.timer = window.setTimeout(async () => {
      if (!this.toern) return;
      this.toern.crew = this.crew.map((m) => ({ name: m.name, fn: m.fn }));
      await putToern(this.toern);
      this.onChange(this.members());
    }, 300);
    this.onChange(this.members());
  }
}
