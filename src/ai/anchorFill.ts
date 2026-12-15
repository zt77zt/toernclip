/**
 * KI-Helfer (optional): füllt die Ankerplatz-Notiz aus einer freien Notiz, z. B. per Spracheingabe
 * „Sand mit Seegras, 5 bis 8 m, hält gut, offen nach Süden, Pizzeria am Strand“.
 * Gesendet werden nur Name des Platzes und die freie Notiz. Der Skipper sieht die Änderungen vorher.
 */
import { z } from 'zod';
import { DIRS, GROUNDS, type Anchorage, type BerthKind, type Dir } from '../anchor/anchorage';
import { ask } from './haiku';
import { clip } from './dayTexts';

const Schema = z.object({
  kind: z.enum(['', 'anchor', 'buoy', 'marina']),
  ground: z.array(z.enum(GROUNDS as [string, ...string[]])),
  depthMin: z.number().nullable(),
  depthMax: z.number().nullable(),
  hold: z.enum(['', 'good', 'medium', 'poor']),
  swell: z.enum(['', 'calm', 'some', 'rolly']),
  shield: z.array(z.enum(DIRS as [Dir, ...Dir[]])),
  resto: z.string(),
  notes: z.string(),
  stars: z.number().int(),
});

/** Vorschlag: nur Felder, die in der freien Notiz vorkommen */
export interface AnchorFill {
  kind?: BerthKind;
  ground?: string[];
  depthMin?: number | null;
  depthMax?: number | null;
  hold?: string;
  swell?: string;
  shield?: Dir[];
  resto?: string;
  notes?: string;
  stars?: number;
}

export async function fillAnchorage(a: Pick<Anchorage, 'name'>, text: string, toernId: string | null = null): Promise<{ fill: AnchorFill; costUsd: number }> {
  const { data, costUsd } = await ask({
    system:
      'Du hilfst einem Skipper, seine Notiz zu einem Ankerplatz, Bojenfeld oder Hafen in feste Felder einzutragen. ' +
      'Trage nur ein, was in der Notiz steht. Erfinde nichts und rate nicht. Was nicht vorkommt, bleibt leer.',
    content: [
      `Platz: ${a.name}`,
      `Freie Notiz des Skippers (kann Deutsch, Polnisch oder Englisch sein, oft per Spracheingabe):\n${text.trim()}`,
      'Felder:\n' +
        '- kind: anchor (vor Anker), buoy (an einer Boje), marina (Hafen, Steg, Marina), sonst leer.\n' +
        `- ground: Grundarten aus genau dieser Liste: ${GROUNDS.join(', ')}. Posidonia und Gras zählen als Seegras, Schlick als Schlamm, Steine als Fels.\n` +
        '- depthMin, depthMax: Wassertiefe am Ankerplatz in Metern (Fuß umrechnen). Nur eine Zahl genannt: beide gleich. Nicht genannt: null.\n' +
        '- hold: Halt des Ankers: good, medium oder poor, sonst leer.\n' +
        '- swell: Schwell in der Nacht: calm (ruhig), some (etwas Schwell), rolly (unruhig, rollig), sonst leer.\n' +
        '- shield: Windrichtungen (N, NE, E, SE, S, SW, W, NW), aus denen der Wind kommen darf, ohne dass es ungemütlich wird. ' +
        '„Geschützt von Nord bis Ost“ heißt N, NE, E. „Offen nach Süden“ heißt alle Richtungen außer SE, S, SW. Nicht genannt: leere Liste.\n' +
        '- resto: Restaurant oder Bar mit Name und kurzem Hinweis, wie in der Notiz, sonst leer.\n' +
        '- notes: alles andere Wichtige für Segler, kurz und sachlich in der Sprache der Notiz, Sätze mit Punkt (jeder Satz wird im Film eine Einblendung). ' +
        'Nichts wiederholen, was schon in einem Feld steht. Sonst leer.\n' +
        '- stars: Bewertung 1 bis 5 nur, wenn der Skipper Sterne oder eine Note nennt, sonst 0.',
    ],
    schema: Schema,
    maxTokens: 3000,
    toernId,
  });
  const fill: AnchorFill = {};
  if (data.kind) fill.kind = data.kind;
  if (data.ground.length) fill.ground = GROUNDS.filter((g) => data.ground.includes(g));
  const depth = (n: number | null) => (n != null && Number.isFinite(n) && n >= 0 && n < 200 ? Math.round(n * 10) / 10 : null);
  let dMin = depth(data.depthMin);
  let dMax = depth(data.depthMax);
  if (dMin != null && dMax != null && dMax < dMin) [dMin, dMax] = [dMax, dMin];
  if (dMin != null || dMax != null) {
    fill.depthMin = dMin ?? dMax;
    fill.depthMax = dMax ?? dMin;
  }
  if (data.hold) fill.hold = data.hold;
  if (data.swell) fill.swell = data.swell;
  if (data.shield.length) fill.shield = DIRS.filter((d) => data.shield.includes(d));
  if (data.resto.trim()) fill.resto = clip(data.resto.trim(), 160);
  if (data.notes.trim()) fill.notes = clip(data.notes.trim(), 1000);
  if (data.stars >= 1 && data.stars <= 5) fill.stars = data.stars;
  return { fill, costUsd };
}
