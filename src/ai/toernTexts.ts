/**
 * KI-Texte zum ganzen Törn (Schritt 7d/7f): WhatsApp-Nachricht, Törnbericht, Titel, Social-Media-Text.
 * Die Zahlen kommen immer aus den gespeicherten Tagen; die KI formuliert nur.
 */
import { weatherForAi } from '../weather';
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
    const wx = weatherForAi(d.weather);
    if (wx) parts.push(wx);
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

// ---- Vor dem Törn: Einladung und Crew-Briefing ----

const PLAN_RULE =
  'Termine, Uhrzeiten, Orte, Marina, Boot, Preise und freie Plätze nur so, wie sie in den Infos des Skippers stehen; ' +
  'fehlt etwas, lass es weg oder schreib „folgt“. Nichts dazuerfinden.';

/** Einladung zum nächsten Törn als WhatsApp-Text. Der aktuelle Törn liefert nur Erinnerungen als Aufhänger. */
export async function invitation(c: ToernContext, plan: string, lang: Lang, tone: Tone): Promise<{ text: string; costUsd: number }> {
  const content = [
    `Infos des Skippers zum nächsten Törn:\n${plan.trim()}`,
    c.days.length ? `Zur Erinnerung, der letzte gemeinsame Törn:\n${contextText(c, lang)}` : `Skipper: ${c.skipperName}`,
    BI_NOTE,
    `Schreibe eine WhatsApp-Einladung des Skippers zum nächsten Törn, auf ${LANG_FULL[lang]}. 5 bis 10 kurze Zeilen: ` +
      'Lust machen, die wichtigsten Infos übersichtlich (gern mit Emojis als Aufzählung), Bitte um kurze Rückmeldung. ' +
      (c.days.length ? 'Ein Satz darf an einen Höhepunkt des letzten Törns erinnern. ' : '') +
      `Keine Links, keine Hashtags. Unterschreibe mit dem Namen des Skippers. ${PLAN_RULE} Ton: ${toneText(tone)}.`,
  ];
  const { data, costUsd } = await ask({ system: SYSTEM, content, schema: z.object({ text: z.string() }), maxTokens: 6000, toernId: c.toern.id });
  return { text: data.text.trim(), costUsd };
}

export interface Briefing {
  title: string;
  intro: string;
  sections: { heading: string; bullets: string[] }[];
  packing: string[];
  closing: string;
}

export interface OwnLists {
  /** eigene Packliste des Skippers (Deutsch), wird immer übernommen */
  packing: string[];
  /** eigene Bordregeln und Sicherheit (Deutsch), werden immer übernommen */
  rules: string[];
  /** KI darf ergänzen */
  aiExtras: boolean;
}

const RULES_HEAD: Record<Lang, string> = { de: 'Bordregeln und Sicherheit', pl: 'Zasady na pokładzie i bezpieczeństwo', en: 'On board and safety' };

/**
 * Crew-Briefing vor dem Törn: Treffpunkt, Ablauf, Bordkasse usw. von der KI,
 * Packliste und Bordregeln aus den eigenen Listen des Skippers (bei PL/EN übersetzt), auf Wunsch ergänzt.
 */
export async function briefing(
  c: ToernContext,
  plan: string,
  lang: Lang,
  tone: Tone,
  own: OwnLists,
): Promise<{ briefing: Briefing; extras: { packing: string[]; rules: string[] }; costUsd: number }> {
  const crew = (c.toern.crew ?? []).filter((m) => m.name.trim());
  const names = shortNames(crew.map((m) => m.name), [c.skipperName]);
  const y = c.toern.yacht;
  const facts = [
    `Törn: ${c.toern.name}`,
    `Skipper: ${c.skipperName}`,
    y?.name || y?.type ? `Yacht: ${[y.name, y.type, y.length].filter(Boolean).join(', ')}` : '',
    crew.length ? `Crew: ${names.join(', ')}` : '',
  ].filter(Boolean);
  const translate = lang !== 'de';
  const list = (xs: string[]) => xs.map((x, i) => `${i + 1}. ${x}`).join('\n');
  const ownText = [
    own.packing.length ? `Eigene Packliste des Skippers:\n${list(own.packing)}` : 'Eigene Packliste des Skippers: (leer)',
    own.rules.length ? `Eigene Bordregeln und Sicherheit des Skippers:\n${list(own.rules)}` : 'Eigene Bordregeln des Skippers: (leer)',
  ].join('\n\n');
  const listRule =
    (translate
      ? `ownPacking und ownRules: die eigenen Listen des Skippers Eintrag für Eintrag auf ${LANG_FULL[lang]} übersetzt, gleiche Anzahl und Reihenfolge, nichts weglassen, nichts hinzufügen. `
      : 'ownPacking und ownRules: leer lassen (die eigenen Listen werden unverändert übernommen). ') +
    (own.aiExtras
      ? 'extraPacking: was in der eigenen Packliste noch fehlt (Kleidung, Ölzeug, Sonnenschutz, Ausweis, Krankenversicherungskarte, Medikamente usw.), ' +
        `zusammen höchstens 22 Einträge mit der eigenen Liste, nichts doppelt. extraRules: 0 bis 5 fehlende Punkte guter Seemannschaft (Rettungsweste, Wasser sparen, helle Sohlen), nichts doppelt. `
      : 'extraPacking und extraRules: leer lassen. ');
  const { data, costUsd } = await ask({
    system: SYSTEM,
    content: [
      facts.join('\n'),
      `Infos des Skippers zum Törn:\n${plan.trim()}`,
      ownText,
      `Schreibe ein Crew-Briefing für die Zeit vor dem Törn, auf ${LANG_FULL[lang]}. ` +
        'title: kurz, intro: 2 bis 3 Sätze Begrüßung. ' +
        'sections: 3 bis 5 Abschnitte mit je 2 bis 6 kurzen Stichpunkten, etwa Treffpunkt und Zeit, Anreise, Ablauf, Leben an Bord, Bordkasse. ' +
        'Kein Abschnitt zu Sicherheit oder Bordregeln und keine Packliste in sections, die kommen getrennt. ' +
        listRule +
        `closing: 1 bis 2 Sätze mit Vorfreude. ${PLAN_RULE} Ton: ${toneText(tone)}. Kein Markdown.`,
    ],
    schema: z.object({
      title: z.string(),
      intro: z.string(),
      sections: z.array(z.object({ heading: z.string(), bullets: z.array(z.string()) })),
      ownPacking: z.array(z.string()),
      ownRules: z.array(z.string()),
      extraPacking: z.array(z.string()),
      extraRules: z.array(z.string()),
      closing: z.string(),
    }),
    maxTokens: 12000,
    toernId: c.toern.id,
  });
  // eigene Einträge: Original (Deutsch) oder Übersetzung, wenn sie vollständig ist
  const mine = (orig: string[], tr: string[]) =>
    translate && tr.length === orig.length && tr.every((x) => x.trim()) ? tr.map((x) => x.trim()) : orig;
  const key = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const extra = (base: string[], add: string[]) => {
    if (!own.aiExtras) return [];
    const seen = new Set(base.map(key));
    return add.map((x) => x.trim()).filter((x) => x && !seen.has(key(x)) && (seen.add(key(x)), true));
  };
  const packing = mine(own.packing, data.ownPacking);
  const rules = mine(own.rules, data.ownRules);
  const exP = extra([...packing, ...own.packing], data.extraPacking).slice(0, Math.max(0, 30 - packing.length));
  const exR = extra([...rules, ...own.rules], data.extraRules).slice(0, 8);
  const sections = data.sections.filter((s) => s.bullets.length);
  if (rules.length + exR.length) sections.push({ heading: RULES_HEAD[lang], bullets: [...rules, ...exR] });
  return {
    briefing: { title: data.title, intro: data.intro, sections, packing: [...packing, ...exP], closing: data.closing },
    extras: { packing: exP, rules: exR },
    costUsd,
  };
}

export function briefingAsText(b: Briefing): string {
  return [
    b.title,
    '',
    b.intro,
    '',
    ...b.sections.flatMap((s) => [s.heading, ...s.bullets.map((x) => `• ${x}`), '']),
    ...(b.packing.length ? ['🎒', ...b.packing.map((x) => `☐ ${x}`), ''] : []),
    b.closing,
  ].join('\n').trim();
}

// ---- Jahresrückblick ----

export interface YearStats {
  year: number;
  toerns: number;
  days: number;
  nm: number;
  hours: number;
  nightHours: number;
}

export function yearStats(year: number, list: ToernContext[]): YearStats {
  const s: YearStats = { year, toerns: 0, days: 0, nm: 0, hours: 0, nightHours: 0 };
  for (const c of list) {
    const ds = c.days.filter((d) => d.date.startsWith(String(year)));
    if (!ds.length) continue;
    s.toerns++;
    s.days += ds.length;
    for (const d of ds) {
      s.nm += d.route?.distanceNm ?? 0;
      s.hours += (d.route?.durationSec ?? 0) / 3600;
      s.nightHours += (d.route?.nightSec ?? 0) / 3600;
    }
  }
  return s;
}

export interface YearPost {
  title: string;
  intro: string;
  toerns: { heading: string; text: string }[];
  outro: string;
}

/** Blogartikel über alle Törns eines Jahres. Zahlen kommen aus den gespeicherten Tagen. */
export async function yearReview(year: number, list: ToernContext[], lang: Lang, tone: Tone): Promise<{ post: YearPost; stats: YearStats; costUsd: number }> {
  const inYear = list
    .map((c) => ({ ...c, days: c.days.filter((d) => d.date.startsWith(String(year))) }))
    .filter((c) => c.days.length)
    .sort((a, b) => a.days.map((d) => d.date).sort()[0].localeCompare(b.days.map((d) => d.date).sort()[0]));
  const stats = yearStats(year, inYear);
  const ctx = inYear.map((c, i) => `### Törn ${i + 1}\n${contextText(c, lang)}`).join('\n\n');
  const { data, costUsd } = await ask({
    system: SYSTEM,
    content: [
      ctx,
      `Summen ${year}: ${stats.toerns} Törns, ${stats.days} Tage auf See, ${fmt(stats.nm)} Seemeilen, ${fmt(stats.hours)} Stunden unterwegs` +
        (stats.nightHours ? `, davon ${fmt(stats.nightHours)} Stunden nachts` : '') + '.',
      BI_NOTE,
      `Schreibe einen Jahresrückblick ${year} für den Segelblog des Skippers (www.tomzimi.eu), auf ${LANG_FULL[lang]}. ` +
        `title kurz mit dem Jahr; intro 3 bis 5 Sätze mit den Summen; toerns genau ${inYear.length} Abschnitte in zeitlicher Reihenfolge, ` +
        'heading mit Törnname und Revier, text 3 bis 5 Sätze mit Höhepunkten; outro 2 bis 4 Sätze mit Dank an alle Crews und Vorfreude aufs nächste Jahr. ' +
        `Crew nur mit Vornamen. Ton: ${toneText(tone)}. Nur Fließtext, kein Markdown.`,
    ],
    schema: z.object({
      title: z.string(),
      intro: z.string(),
      toerns: z.array(z.object({ heading: z.string(), text: z.string() })),
      outro: z.string(),
    }),
    maxTokens: 16000,
    toernId: null,
  });
  return { post: data, stats, costUsd };
}

export function yearAsText(p: YearPost): string {
  return [p.title, '', p.intro, '', ...p.toerns.flatMap((t) => [t.heading, t.text, '']), p.outro].join('\n').trim();
}

/** HTML für den Blog mit Tabelle aller Törns des Jahres aus den echten Daten. */
export function yearAsHtml(p: YearPost, year: number, list: ToernContext[], lang: Lang): string {
  const head: Record<Lang, string[]> = {
    de: ['Törn', 'Zeitraum', 'Tage', 'Seemeilen'],
    pl: ['Rejs', 'Termin', 'Dni', 'Mile morskie'],
    en: ['Voyage', 'Dates', 'Days', 'Nautical miles'],
  };
  const rows = list
    .map((c) => ({ c, ds: c.days.filter((d) => d.date.startsWith(String(year))).sort((a, b) => a.date.localeCompare(b.date)) }))
    .filter((x) => x.ds.length)
    .sort((a, b) => a.ds[0].date.localeCompare(b.ds[0].date))
    .map(({ c, ds }) => {
      const nm = ds.reduce((s, d) => s + (d.route?.distanceNm ?? 0), 0);
      return `<tr><td>${esc(c.toern.name)}</td><td>${esc(`${ds[0].date} – ${ds[ds.length - 1].date}`)}</td><td>${ds.length}</td><td>${nm.toFixed(1)}</td></tr>`;
    });
  const s = yearStats(year, list);
  const tot = { de: 'Gesamt', pl: 'Razem', en: 'Total' }[lang];
  return [
    `<h1>${esc(p.title)}</h1>`,
    `<p>${esc(p.intro)}</p>`,
    ...p.toerns.map((t) => `<h2>${esc(t.heading)}</h2>\n<p>${esc(t.text)}</p>`),
    `<p>${esc(p.outro)}</p>`,
    `<table>\n<tr>${head[lang].map((h) => `<th>${h}</th>`).join('')}</tr>\n${rows.join('\n')}\n` +
      `<tr><th>${tot}</th><th></th><th>${s.days}</th><th>${s.nm.toFixed(1)}</th></tr>\n</table>`,
  ].join('\n');
}
