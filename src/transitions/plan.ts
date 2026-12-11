import { getStyle, TRANSITIONS, type StyleId } from './index';

export interface CutChoice {
  id: string;
  /** Von Hand gewählt: bleibt beim Neu-Würfeln und beim Stilwechsel erhalten. */
  manual: boolean;
}

export interface TransitionPlan {
  style: StyleId;
  cuts: CutChoice[];
}

/** Zufällige Wahl aus dem Stil-Pool, ohne die Nachbarn zu wiederholen. */
function pick(style: StyleId, avoid: (string | undefined)[], rnd: () => number): string {
  const pool = Object.entries(getStyle(style).pool).filter(([id]) => TRANSITIONS.some((t) => t.id === id));
  let candidates = pool.filter(([id]) => !avoid.includes(id));
  if (candidates.length === 0) candidates = pool;
  const total = candidates.reduce((s, [, w]) => s + w, 0);
  let r = rnd() * total;
  for (const [id, w] of candidates) {
    r -= w;
    if (r <= 0) return id;
  }
  return candidates[candidates.length - 1][0];
}

/** Würfelt alle nicht manuell gewählten Schnitte neu. */
export function reroll(plan: TransitionPlan, rnd: () => number = Math.random): TransitionPlan {
  const cuts = plan.cuts.map((c) => ({ ...c }));
  for (let i = 0; i < cuts.length; i++) {
    if (cuts[i].manual) continue;
    const next = cuts[i + 1];
    cuts[i].id = pick(plan.style, [cuts[i - 1]?.id, next?.manual ? next.id : undefined], rnd);
  }
  return { ...plan, cuts };
}

/**
 * Sorgt für mindestens n Schnitte; neue werden passend gewürfelt. Vorhandene bleiben erhalten,
 * auch überzählige (z. B. wenn eine Aufnahme kurz entfernt und wieder hinzugefügt wird).
 */
export function ensureCuts(plan: TransitionPlan, n: number, rnd: () => number = Math.random): TransitionPlan {
  const cuts = plan.cuts.map((c) => ({ ...c }));
  for (let i = cuts.length; i < n; i++) {
    cuts.push({ id: pick(plan.style, [cuts[i - 1]?.id], rnd), manual: false });
  }
  return { ...plan, cuts };
}

export function emptyPlan(style: StyleId = 'mix'): TransitionPlan {
  return { style, cuts: [] };
}

/** Kein Schnitt darf denselben Übergang wie sein Vorgänger haben (manuelle ausgenommen). */
export function hasDirectRepeat(plan: TransitionPlan): boolean {
  return plan.cuts.some((c, i) => i > 0 && !c.manual && !plan.cuts[i - 1].manual && c.id === plan.cuts[i - 1].id);
}
