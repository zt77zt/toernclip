/**
 * KI-Texte zum ganzen Törn (Schritt 7d/7f): WhatsApp-Nachricht, Törnbericht, Titel, Social-Media-Text.
 * Die Zahlen kommen immer aus den gespeicherten Tagen; die KI formuliert nur.
 */
import { z } from 'zod';
import { functionName } from '../certificate/certificate';
import type { Lang } from '../i18n';
import { shortNames } from '../render/crewCard';
import { avgKn } from '../route/gpx';
import type { DayFilm, Toern } from '../store/db';
import { ask, TONES, type Tone } from './haiku';

const LANG_FULL: Record<Lang, string> = { de: 'Deutsch', pl: 'Polnisch', en: 'Englisch' };

const SYSTEM =
  'Du hilfst einem Skipper, Texte über einen Segeltörn mit seiner Crew zu schreiben. Erfinde keine Ereignisse, Tiere, Orte oder Zahlen: ' +
  'nutze nur, was in den Daten steht. Ortsnamen bleiben unübersetzt. Zahlen zu Seemeilen und Zeiten nur so, wie sie in den Daten stehen.';

export interface ToernContext {
  toern: Toern;
  days: DayFilm[];
  skipperName: string;
}

const fmt = (n: number) => n.toFixed(1);

/** Die Fakten des Törns als Text für die KI. Crew nur mit Vornamen. */
export function contextText(c: ToernContext, lang: Lang): string {
  const days = [...c.days].sort((a, b) => a.date.localeCompare(b.date));
  const lines = [`Törn: ${c.toern.name}`];
  if (days.length) lines.push(`Zeitraum: ${days[0].date} bis ${days[days.length - 1].date}, ${days.length} Tage`);
  const y = c.toern.yacht;
  if (y?.name || y?.type) lines.push(`Yacht: ${[y.name, y.type].filter(Boolean).join(', ')}`);
  lines.push(`Skipper: ${c.skipperName}`);
  const crew = (c.toern.crew ?? []).filter((m) => m.name.trim());
  if (crew.length) {
    const names = shortNames(crew.map((m) => m.name), [c.skipperName]);
    lines.push(`Crew: ${crew.map((m, i) => `${names[i]} (${functionName(lang, m.fn)})`).join(', ')}`);
  }
  let nm = 0;
  let sec = 0;
  for (const d of days) {
    const r = d.route;
    if (r) {
      nm += r.distanceNm;
      sec += r.durationSec ?? 0;
    }
    const parts = [`Tag ${d.date}: ${d.start || '?'} → ${d.dest || '?'}`];
    if (d.bay) parts.push(`Bucht/Ankerplatz: ${d.bay}`);
    if (r) {
      parts.push(`${fmt(r.distanceNm)} sm`);
      if (r.durationSec) parts.push(`${fmt(r.durationSec / 3600)} h unterwegs`);
      const a = avgKn(r);
      if (a != null) parts.push(`Ø ${fmt(a)} kn`);
      if (r.maxKn) parts.push(`max. ${fmt(r.maxKn)} kn`);
      if (r.nightSec) parts.push(`${fmt(r.nightSec / 3600)} h nachts`);
    }
    if (d.keywords) parts.push(`Stichworte: ${d.keywords}`);
    if (d.dayText) parts.push(`Tagestext: ${d.dayText}`);
    const caps = (d.captions ?? []).filter(Boolean);
    if (caps.length) parts.push(`Bildunterschriften: ${caps.join('; ')}`);
    lines.push(parts.join(' | '));
  }
  if (nm > 0) lines.push(`Gesamt: ${fmt(nm)} Seemeilen` + (sec ? `, ${fmt(sec / 3600)} Stunden unterwegs` : ''));
  return lines.join('\n');
}

function toneText(t: Tone): string {
  return TONES.find((x) => x.id === t)?.prompt ?? TONES[0].prompt;
}

/** Hinweis zur Zweisprachigkeit: Texte mit „ / “ enthalten zwei Sprachen. */
const BI_NOTE = 'Texte mit „ / “ enthalten dieselbe Aussage in zwei Sprachen; nutze nur den Inhalt, nicht das Format.';

export async function crewMessage(c: ToernContext, lang: Lang, tone: Tone): Promise<{ text: string; costUsd: number }> {
  const { data, costUsd } = await ask({
    system: SYSTEM,
    content: [
      contextText(c, lang),
      BI_NOTE,
      `Schreibe eine WhatsApp-Nachricht des Skippers an die Crew, auf ${LANG_FULL[lang]}, zum Versand mit dem fertigen Törnfilm. ` +
        `4 bis 8 kurze Zeilen, persönlich, mit Dank an die Crew, 2 oder 3 Höhepunkten aus den Daten und den Gesamtmeilen. ` +
        `Ein paar passende Emojis sind gut. Keine Links, keine Hashtags. Unterschreibe mit dem Namen des Skippers. Ton: ${toneText(tone)}.`,
    ],
    schema: z.object({ text: z.string() }),
    maxTokens: 6000,
    toernId: c.toern.id,
  });
  return { text: data.text.trim(), costUsd };
}

export interface BlogPost {
  title: string;
  intro: string;
  days: { heading: string; text: string }[];
  outro: string;
}

export async function blogPost(c: ToernContext, lang: Lang, tone: Tone): Promise<{ post: BlogPost; costUsd: number }> {
  const n = c.days.length;
  const { data, costUsd } = await ask({
    system: SYSTEM,
    content: [
      contextText(c, lang),
      BI_NOTE,
      `Schreibe einen Törnbericht für den Segelblog des Skippers (www.tomzimi.eu), auf ${LANG_FULL[lang]}. ` +
        `Aufbau: title (kurz, einladend), intro (3 bis 5 Sätze: Revier, Yacht, Crew, Gesamtmeilen), ` +
        `days (genau ${n} Abschnitte, einer pro Tag in zeitlicher Reihenfolge; heading wie „Tag 1: Start → Ziel“, text 3 bis 6 Sätze), ` +
        `outro (2 bis 4 Sätze Fazit und Dank an die Crew). Ton: ${toneText(tone)}. Nur Fließtext, kein Markdown.`,
    ],
    schema: z.object({
      title: z.string(),
      intro: z.string(),
      days: z.array(z.object({ heading: z.string(), text: z.string() })),
      outro: z.string(),
    }),
    maxTokens: 16000,
    toernId: c.toern.id,
  });
  return { post: data, costUsd };
}

export function blogAsText(p: BlogPost): string {
  return [p.title, '', p.intro, '', ...p.days.flatMap((d) => [d.heading, d.text, '']), p.outro].join('\n').trim();
}

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

/** HTML zum Einfügen in den Blog, mit Tabelle der Etappen aus den echten Daten. */
export function blogAsHtml(p: BlogPost, c: ToernContext, lang: Lang): string {
  const head: Record<Lang, string[]> = {
    de: ['Datum', 'Etappe', 'Seemeilen'],
    pl: ['Data', 'Etap', 'Mile morskie'],
    en: ['Date', 'Leg', 'Nautical miles'],
  };
  const days = [...c.days].sort((a, b) => a.date.localeCompare(b.date));
  const rows = days
    .map(
      (d) =>
        `<tr><td>${esc(d.date)}</td><td>${esc(`${d.start || '?'} → ${d.dest || '?'}`)}</td><td>${d.route ? d.route.distanceNm.toFixed(1) : '–'}</td></tr>`,
    )
    .join('\n');
  return [
    `<h1>${esc(p.title)}</h1>`,
    `<p>${esc(p.intro)}</p>`,
    ...p.days.map((d) => `<h2>${esc(d.heading)}</h2>\n<p>${esc(d.text)}</p>`),
    `<p>${esc(p.outro)}</p>`,
    `<table>\n<tr>${head[lang].map((h) => `<th>${h}</th>`).join('')}</tr>\n${rows}\n</table>`,
  ].join('\n');
}

export async function titleIdeas(c: ToernContext, lang: Lang, tone: Tone): Promise<{ titles: string[]; costUsd: number }> {
  const { data, costUsd } = await ask({
    system: SYSTEM,
    content: [
      contextText(c, lang),
      BI_NOTE,
      `Schlage 5 kurze Titel für den Gesamtfilm dieses Törns vor, auf ${LANG_FULL[lang]}, je höchstens 40 Zeichen. ` +
        `Unterschiedlich: einer mit Revier und Jahr, einer mit einem Höhepunkt aus den Daten, einer mit Zahl. Ton: ${toneText(tone)}.`,
    ],
    schema: z.object({ titles: z.array(z.string()) }),
    maxTokens: 4000,
    toernId: c.toern.id,
  });
  return { titles: data.titles.map((t) => t.trim()).filter(Boolean).slice(0, 5), costUsd };
}

export async function socialPost(c: ToernContext, lang: Lang, tone: Tone): Promise<{ text: string; costUsd: number }> {
  const { data, costUsd } = await ask({
    system: SYSTEM,
    content: [
      contextText(c, lang),
      BI_NOTE,
      `Schreibe einen Beitragstext für Instagram und Facebook zum Törnfilm, auf ${LANG_FULL[lang]}: 2 bis 4 Sätze mit passenden Emojis, ` +
        `dazu 8 bis 12 Hashtags (Segeln, Revier, Orte aus den Daten). Keine Nachnamen. Ton: ${toneText(tone)}.`,
    ],
    schema: z.object({ text: z.string(), hashtags: z.array(z.string()) }),
    maxTokens: 4000,
    toernId: c.toern.id,
  });
  const tags = data.hashtags.map((h) => '#' + h.replace(/^#+/, '').replace(/\s+/g, '')).filter((h) => h.length > 1);
  return { text: `${data.text.trim()}\n\n${tags.join(' ')}`, costUsd };
}

/** Ein ausformulierter Logbucheintrag pro Tag, nach Datum. */
export async function logbookEntries(c: ToernContext, lang: Lang, tone: Tone): Promise<{ entries: Record<string, string>; costUsd: number }> {
  const days = [...c.days].sort((a, b) => a.date.localeCompare(b.date));
  const { data, costUsd } = await ask({
    system: SYSTEM,
    content: [
      contextText(c, lang),
      BI_NOTE,
      `Schreibe für das Törnlogbuch zu jedem der ${days.length} Tage einen Eintrag auf ${LANG_FULL[lang]}, 3 bis 6 Sätze, ` +
        `im Stil eines persönlichen Logbuchs: Etappe, Strecke, Segelbedingungen nur wenn in den Daten, Ankerplatz, Erlebnisse aus Stichworten und Texten. ` +
        `date ist das Datum des Tages (JJJJ-MM-TT). Ton: ${toneText(tone)}, aber gut lesbar für später.`,
    ],
    schema: z.object({ entries: z.array(z.object({ date: z.string(), text: z.string() })) }),
    maxTokens: 16000,
    toernId: c.toern.id,
  });
  const valid = new Set(days.map((d) => d.date));
  const entries: Record<string, string> = {};
  for (const e of data.entries) if (valid.has(e.date) && e.text.trim()) entries[e.date] = e.text.trim();
  return { entries, costUsd };
}
