import { VIDEO } from '../config';
import type { CrewFunction } from '../certificate/certificate';
import { functionName } from '../certificate/certificate';
import type { FilmText } from '../i18n';
import { drawCardBackground } from './cards';
import { fitText, font } from './text';
import { smooth } from './timeline';

export interface CrewMember {
  name: string;
  fn: CrewFunction;
}

/** Dauer des Crew-Abspanns: Zeit zum Lesen, 4 bis 9 Sekunden. */
export function crewSeconds(n: number): number {
  return Math.min(9, Math.max(4, 2.8 + n * 0.55));
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Kurznamen für das Crew-Bild: nur der Vorname (erstes Wort). Kommt ein Vorname mehrfach vor
 * (auch der Skipper-Name zählt mit), bekommen die Betroffenen den Anfang des Nachnamens
 * (letztes Wort) dazu, so viele Buchstaben wie nötig: „Anna M.“, „Anna Mü.“.
 */
export function shortNames(names: string[], fixed: string[] = []): string[] {
  const parts = names.map((n) => {
    const w = n.trim().split(/\s+/).filter(Boolean);
    return { first: w[0] ?? '', last: w.length > 1 ? Array.from(w[w.length - 1]) : [] };
  });
  const k = parts.map(() => 0);
  const show = (i: number) => {
    const { first, last } = parts[i];
    if (k[i] === 0 || !last.length) return first;
    if (k[i] >= last.length) return `${first} ${last.join('')}`;
    return `${first} ${last.slice(0, k[i]).join('')}.`;
  };
  const key = (s: string) => s.toLocaleLowerCase();
  for (let round = 0; round < 40; round++) {
    const shown = parts.map((_, i) => show(i));
    const count = new Map<string, number>();
    for (const f of fixed) count.set(key(f.trim()), (count.get(key(f.trim())) ?? 0) + 1);
    for (const s of shown) count.set(key(s), (count.get(key(s)) ?? 0) + 1);
    let changed = false;
    shown.forEach((s, i) => {
      if ((count.get(key(s)) ?? 0) > 1 && k[i] < parts[i].last.length) {
        k[i]++;
        changed = true;
      }
    });
    if (!changed) return shown;
  }
  return parts.map((_, i) => show(i));
}

/** Crew-Bild nach dem Titel: „Crew“, Skipper und alle Crewmitglieder (nur Vornamen) mit Funktion. */
export function drawCrewCard(ctx: CanvasRenderingContext2D, skipperName: string, crew: CrewMember[], local: number, ft: FilmText): void {
  const W = VIDEO.width;
  const H = VIDEO.height;
  drawCardBackground(ctx, local);
  const base = ctx.globalAlpha;
  const rows: { name: string; role: string }[] = [];
  if (skipperName.trim()) rows.push({ name: skipperName.trim(), role: 'Skipper' });
  const members = crew.filter((m) => m.name.trim());
  const short = shortNames(members.map((m) => m.name), skipperName.trim() ? [skipperName] : []);
  members.forEach((m, i) => {
    const roles = [ft.langs.primary, ft.langs.second].filter((l): l is NonNullable<typeof l> => !!l).map((l) => cap(functionName(l, m.fn)));
    rows.push({ name: short[i], role: [...new Set(roles)].join(' · ') });
  });
  const n = rows.length;
  // Größe nach Anzahl: bis 6 Personen groß, sonst kleiner
  const nameSize = n <= 6 ? 64 : n <= 9 ? 52 : 42;
  const roleSize = Math.round(nameSize * 0.55);
  const rowH = nameSize + roleSize + 34;
  const title = ft.t('crew');
  const titleH = 110 + (title[1] ? 50 : 0);
  const blockH = titleH + n * rowH;
  let y = Math.max(160, H * 0.45 - blockH / 2);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.globalAlpha = base * smooth((local - 0.2) / 0.6);
  ctx.font = font(800, 92);
  ctx.fillStyle = '#ffb547';
  ctx.fillText(`⚓ ${title[0]}`, W / 2, y);
  if (title[1]) {
    ctx.font = 'italic ' + font(600, 46);
    ctx.fillStyle = '#d9a35a';
    ctx.fillText(title[1], W / 2, y + 104);
  }
  y += titleH + 20;
  rows.forEach((r, i) => {
    const a = smooth((local - 0.6 - i * 0.25) / 0.5);
    ctx.globalAlpha = base * a;
    const dy = (1 - a) * 24;
    const nm = fitText(ctx, r.name, 700, W - 200, 1, nameSize, 34);
    ctx.font = font(700, nm.size);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(nm.lines[0], W / 2, y + dy);
    ctx.font = font(500, roleSize);
    ctx.fillStyle = '#a9bdd0';
    ctx.fillText(r.role, W / 2, y + dy + nameSize + 10, W - 160);
    y += rowH;
  });
  ctx.restore();
}
