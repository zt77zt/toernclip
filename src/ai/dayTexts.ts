import { z } from 'zod';
import type { FilmLangs, Lang } from '../i18n';
import { ask, TONES, type ImagePart, type Tone } from './haiku';

export const LANG_FULL: Record<Lang, string> = { de: 'Deutsch', pl: 'Polnisch', en: 'Englisch' };

export interface DayFacts {
  date: string;
  start: string;
  dest: string;
  bay: string;
  /** Seemeilen, Fahrzeit (h), Durchschnitt und Höchsttempo (kn), Nachtstunden (h) */
  nm?: number | null;
  hours?: number | null;
  avgKn?: number | null;
  maxKn?: number | null;
  nightHours?: number | null;
  /** Wind und Wetter in Worten, z. B. „Wind 4 Bft aus NW, sonnig“ */
  weather?: string;
}

function factsText(f: DayFacts): string {
  const out = [`Datum: ${f.date || 'unbekannt'}`];
  if (f.start || f.dest) out.push(`Etappe: ${f.start || '?'} → ${f.dest || '?'}`);
  if (f.bay) out.push(`Bucht/Ankerplatz am Abend: ${f.bay}`);
  if (f.nm != null) out.push(`Strecke: ${f.nm.toFixed(1)} Seemeilen`);
  if (f.hours != null) out.push(`Unterwegs: ${f.hours.toFixed(1)} Stunden`);
  if (f.avgKn != null) out.push(`Durchschnitt: ${f.avgKn.toFixed(1)} kn`);
  if (f.maxKn != null) out.push(`Höchsttempo: ${f.maxKn.toFixed(1)} kn`);
  if (f.nightHours) out.push(`Davon nachts: ${f.nightHours.toFixed(1)} Stunden`);
  if (f.weather) out.push(`Wind und Wetter: ${f.weather}`);
  return out.join('\n');
}

export function langRule(langs: FilmLangs, maxChars: number): string {
  if (!langs.second) return `Schreibe auf ${LANG_FULL[langs.primary]}, höchstens ${maxChars} Zeichen.`;
  return (
    `Schreibe jeden Text zweisprachig: zuerst ${LANG_FULL[langs.primary]}, dann „ / “ (Leerzeichen, Schrägstrich, Leerzeichen), ` +
    `dann dieselbe Aussage auf ${LANG_FULL[langs.second]}. Jede Sprache höchstens ${maxChars} Zeichen. Kein weiterer „/“ im Text.`
  );
}

const SYSTEM_BASE =
  'Du hilfst einem Skipper, kurze Texte für ein Erinnerungsvideo eines Segeltags zu schreiben. ' +
  'Die Texte erscheinen im Video vor der Crew. Erfinde keine Ereignisse, Tiere, Namen oder Orte, die nicht in den Stichworten, ' +
  'den Fakten oder deutlich auf den Bildern zu sehen sind. Ortsnamen bleiben unübersetzt. Keine Hashtags, keine Anführungszeichen um den ganzen Text. ' +
  'Emojis höchstens eines pro Text und nur, wenn es passt.';

export interface DayVariant {
  dayText: string;
  captions: string[];
}

const VariantsSchema = z.object({
  variants: z.array(
    z.object({
      dayText: z.string(),
      captions: z.array(z.string()),
    }),
  ),
});

export interface SuggestInput {
  facts: DayFacts;
  keywords: string;
  /** Pro Aufnahme in Filmreihenfolge: Bild und schon vorhandene Bildunterschrift */
  media: { image: ImagePart | null; kind: 'photo' | 'clip'; caption: string }[];
  langs: FilmLangs;
  tone: Tone;
  toernId?: string | null;
}

/** Drei Vorschläge für Tagestext und Bildunterschriften. */
export async function suggestDayTexts(i: SuggestInput): Promise<{ variants: DayVariant[]; costUsd: number }> {
  const tone = TONES.find((t) => t.id === i.tone)?.prompt ?? TONES[0].prompt;
  const content: (string | ImagePart)[] = [
    `Fakten zum Tag:\n${factsText(i.facts)}`,
    `Stichworte des Skippers: ${i.keywords.trim() || '(keine)'}`,
  ];
  i.media.forEach((m, n) => {
    content.push(
      `Aufnahme ${n + 1} (${m.kind === 'photo' ? 'Foto' : 'Videoclip, Standbild'})` +
        (m.caption.trim() ? `, bisherige Bildunterschrift: „${m.caption.trim()}“` : ''),
    );
    if (m.image) content.push(m.image);
  });
  content.push(
    `Schreibe genau 3 unterschiedliche Vorschläge. Jeder Vorschlag hat:\n` +
      `- dayText: Text für das Schlussbild, 1 bis 3 Sätze. ${langRule(i.langs, 200)}\n` +
      `- captions: genau ${i.media.length} Bildunterschriften, eine pro Aufnahme in derselben Reihenfolge, je 2 bis 7 Wörter. ` +
      `${langRule(i.langs, 60)} Ist auf einem Bild nichts Besonderes zu sehen, darf die Bildunterschrift ein leerer Text sein.\n` +
      `Ton: ${tone}.`,
  );
  const { data, costUsd } = await ask({
    system: SYSTEM_BASE,
    content,
    schema: VariantsSchema,
    maxTokens: 8000,
    toernId: i.toernId,
  });
  const variants = data.variants.slice(0, 3).map((v) => ({
    dayText: clip(v.dayText.trim(), 400),
    captions: i.media.map((_, n) => clip((v.captions[n] ?? '').trim(), 120)),
  }));
  return { variants, costUsd };
}

const TranslateSchema = z.object({ texts: z.array(z.string()) });

/**
 * Übersetzt eigene Texte in die zweite Filmsprache und gibt sie im Format „Haupt / Zweit“ zurück.
 * Texte, die schon „ / “ enthalten, bleiben unverändert.
 */
export async function translateTexts(
  texts: string[],
  langs: FilmLangs,
  toernId: string | null = null,
  maxLens: number[] = [],
): Promise<{ texts: string[]; costUsd: number }> {
  const second = langs.second;
  if (!second) return { texts, costUsd: 0 };
  const todo = texts.map((t, n) => ({ t: t.trim(), n })).filter((x) => x.t && !/\s\/\s/.test(x.t));
  if (!todo.length) return { texts, costUsd: 0 };
  const { data, costUsd } = await ask({
    system: SYSTEM_BASE,
    content: [
      `Übersetze jeden der folgenden Texte. Hauptsprache ist ${LANG_FULL[langs.primary]}, zweite Sprache ${LANG_FULL[second]}. ` +
        `Ist ein Text nicht in der Hauptsprache, übersetze ihn zuerst in die Hauptsprache. ` +
        `Gib jeden Text so zurück: Hauptsprache, dann „ / “, dann zweite Sprache. Bedeutung, Länge und Ton beibehalten, Ortsnamen unverändert. ` +
        `Gib genau ${todo.length} Texte in derselben Reihenfolge zurück.`,
      todo.map((x, k) => `${k + 1}. ${x.t}`).join('\n'),
    ],
    schema: TranslateSchema,
    maxTokens: 6000,
    toernId,
  });
  const out = [...texts];
  todo.forEach((x, k) => {
    const r = data.texts[k]?.trim();
    if (r) out[x.n] = clip(r, maxLens[x.n] ?? 400);
  });
  return { texts: out, costUsd };
}

export function clip(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1).trimEnd() + '…';
}

/** Kleiner Testaufruf für die Einstellungen. */
export async function testConnection(): Promise<{ ok: boolean; costUsd: number }> {
  const { data, costUsd } = await ask({
    system: 'Antworte knapp.',
    content: ['Antworte mit ok = true.'],
    schema: z.object({ ok: z.boolean() }),
    maxTokens: 1000,
  });
  return { ok: data.ok, costUsd };
}

const PickSchema = z.object({
  picks: z.array(z.object({ photo: z.number().int(), why: z.string() })),
});

export interface PhotoPick {
  /** Index in der übergebenen Liste (0-basiert), in empfohlener Filmreihenfolge */
  index: number;
  why: string;
}

/** Wählt aus bis zu 30 Fotos die besten für den Tagesfilm, in sinnvoller Reihenfolge. */
export async function pickPhotos(
  images: ImagePart[],
  facts: DayFacts,
  keywords: string,
  max: number,
  toernId: string | null = null,
): Promise<{ picks: PhotoPick[]; costUsd: number }> {
  const n = images.length;
  const hi = Math.max(1, Math.min(10, max, n));
  const lo = Math.min(hi, n <= 4 ? n : 5);
  const content: (string | ImagePart)[] = [`Fakten zum Tag:\n${factsText(facts)}`, `Stichworte des Skippers: ${keywords.trim() || '(keine)'}`];
  images.forEach((img, k) => content.push(`Foto ${k + 1}:`, img));
  content.push(
    `Wähle für das Erinnerungsvideo dieses Segeltags ${lo === hi ? hi : `${lo} bis ${hi}`} Fotos aus. ` +
      'Bevorzuge scharfe, gut belichtete und abwechslungsreiche Bilder: Crew, Boot, Wasser, Landschaft, Ankerplatz, besondere Momente. ' +
      'Lass unscharfe, verwackelte, sehr ähnliche oder doppelte Bilder weg. ' +
      'Gib sie in einer guten Reihenfolge für den Film zurück, meist nach dem Tagesablauf (Ablegen, unterwegs, Ankerplatz, Abend). ' +
      'photo ist die Nummer des Fotos (1 bis ' + n + '), why ein kurzer Grund auf Deutsch, höchstens 8 Wörter.',
  );
  const { data, costUsd } = await ask({ system: SYSTEM_BASE, content, schema: PickSchema, maxTokens: 6000, toernId });
  const seen = new Set<number>();
  const picks: PhotoPick[] = [];
  for (const p of data.picks) {
    const i = p.photo - 1;
    if (i >= 0 && i < n && !seen.has(i) && picks.length < hi) {
      seen.add(i);
      picks.push({ index: i, why: p.why.trim() });
    }
  }
  return { picks, costUsd };
}

/** Ein kurzer „Wusstest du?“-Satz zu Bucht oder Ziel. Kann falsch sein, daher immer zum Prüfen. */
export async function placeFact(
  place: string,
  near: string,
  langs: FilmLangs,
  toernId: string | null = null,
): Promise<{ fact: string; sure: boolean; costUsd: number }> {
  const { data, costUsd } = await ask({
    system: SYSTEM_BASE,
    content: [
      `Ort: ${place}` + (near && near !== place ? ` (in der Nähe von ${near})` : ''),
      `Schreibe einen kurzen, interessanten „Wusstest du?“-Satz zu diesem Ankerplatz, dieser Bucht oder diesem Hafen, ` +
        `zum Beispiel zu Geschichte, Natur oder einer Besonderheit. ${langRule(langs, 160)} ` +
        `Nur Dinge, bei denen du dir sicher bist. sure = false, wenn du den Ort nicht sicher kennst; dann schreibe einen allgemeinen Satz zur Region.`,
    ],
    schema: z.object({ fact: z.string(), sure: z.boolean() }),
    maxTokens: 3000,
    toernId,
  });
  return { fact: clip(data.fact.trim(), 330), sure: data.sure, costUsd };
}

// ---- Übergänge nach Stimmung ----

/** Kurzbeschreibung jedes Übergangs für die KI (Stimmung, wofür er passt). */
const TRANSITION_MOODS: Record<string, string> = {
  fade: 'Überblenden: ruhig, neutral, passt immer, gut für Stimmungsbilder und Sonnenuntergang',
  'slide-left': 'Schieben nach links: zügig, Weiterfahrt, Ortswechsel',
  'slide-up': 'Schieben nach oben: zügig, nach oben (Mast, Himmel, Drohne steigt)',
  zoom: 'Zoom: Hineinzoomen auf ein Detail, Spannung, Ankunft',
  'zoom-slide': 'Zoom-Slide: Bild wird zur Karte und gleitet weiter, modern, zügig, Ortswechsel, nächster Programmpunkt',
  'page-turn': 'Umblättern: wie im Fotoalbum, Erinnerung, neues Kapitel (gut nach dem Titel oder vor dem Schluss)',
  polaroid: 'Polaroid: Schnappschuss, Crew- und Gruppenfotos, fröhlich',
  tiles: 'Kacheln: lebhaft, viele Eindrücke, Hafenleben',
  flash: 'Kamerablitz: Action, Party, Sprung ins Wasser, schneller Moment',
  wave: 'Welle: Wasser, Meer, Segeln, Übergang zu Wasserbildern',
  sail: 'Segelwischer: Segel, Wind, Fahrt unter Segeln',
  porthole: 'Bullauge: Blick von Bord, unter Deck, Kabine, Pantry',
  binoculars: 'Fernglas: Ausguck, Land in Sicht, Tiere wie Delfine, das Ziel taucht auf',
  lighthouse: 'Leuchtturm: Hafen, Küste, Ansteuerung, Abend und Nacht',
  compass: 'Kompass: Navigation, Kurs, Karte, Routenkarte',
  spray: 'Gischt: sportliche Fahrt, Wellen, Krängung, Spritzwasser',
  dive: 'Eintauchen: Baden, Schnorcheln, Unterwasser, Sprung ins Meer',
  shatter: 'Glas zerspringt: großer Wow-Moment, Überraschung, Höhepunkt des Tages (sparsam, höchstens einmal)',
  cube: '3D-Würfel: Szenenwechsel, Ortswechsel, von Hafen zu See, modern',
  whirlpool: 'Strudel: Wirbel, Strömung, Wasser von oben, Drohnenbild',
  drop: 'Wassertropfen: ruhiges Wasser, Bucht, Spiegelung, Badestopp',
  flag: 'Flagge im Wind: Wind, Segeln, Abfahrt, Gastlandflagge, Hafen',
  sand: 'Sand und Gischt: Strand, Wind, Gischt, Abschied am Ende',
  cloud: 'Wolkenflug: Flug durch die Wolken, Drohnenbild, Himmel, Weite, Ankunft von oben, Tageswechsel',
  watercolor: 'Aquarell: künstlerisch, verträumt, Landschaft, Bucht, Küste, Farben, ruhiger Moment',
  ink: 'Tusche im Wasser: künstlerisch, geheimnisvoll, Abend, Dämmerung, Nacht, Stimmungswechsel',
  brush: 'Pinselstrich: künstlerisch, lebendig, Farbe, neuer Ort, Landschaft wird gemalt',
  tear: 'Papier reißen: künstlerisch, Überraschung, Aufbruch, Kontrast, etwas ganz Neues',
  oil: 'Ölgemälde: künstlerisch, wie ein Gemälde, Sonnenuntergang, Himmel, Höhepunkt des Tages',
};

export interface FilmElement {
  /** z. B. „Titel“, „Route“, „Aufnahme 3“, „Schluss“ */
  label: string;
  /** Beschreibung für Titel, Route und Schluss; Bildunterschrift bei Aufnahmen */
  text: string;
  image: ImagePart | null;
}

export interface TransitionPick {
  id: string;
  why: string;
}

/**
 * Wählt für jeden Schnitt zwischen zwei Elementen des Tagesfilms einen der vorhandenen Übergänge,
 * passend zu Bildinhalt und Stimmung. Gibt genau elements.length - 1 Einträge zurück (ungültige werden ersetzt).
 */
export async function suggestTransitions(opts: {
  elements: FilmElement[];
  ids: string[];
  names: Record<string, string>;
  facts: DayFacts;
  keywords: string;
  styleName: string;
  toernId: string | null;
}): Promise<{ cuts: TransitionPick[]; costUsd: number }> {
  const { elements, ids } = opts;
  const n = elements.length - 1;
  const Schema = z.object({
    cuts: z.array(z.object({ cut: z.number().int(), id: z.enum(ids as [string, ...string[]]), why: z.string() })),
  });
  const catalog = ids.map((id) => `- ${id}: ${TRANSITION_MOODS[id] ?? opts.names[id] ?? id}`).join('\n');
  const content: (string | ImagePart)[] = [
    `Fakten zum Tag:\n${factsText(opts.facts)}`,
    `Stichworte des Skippers: ${opts.keywords.trim() || '(keine)'}`,
    `Verfügbare Übergänge (nur diese ids verwenden):\n${catalog}`,
    'Elemente des Films in Reihenfolge:',
  ];
  elements.forEach((e, k) => {
    content.push(`Element ${k + 1} (${e.label})${e.text ? `: ${e.text}` : ''}`);
    if (e.image) content.push(e.image);
  });
  content.push(
    `Wähle für jeden der ${n} Schnitte einen Übergang. Schnitt k liegt zwischen Element k und Element k+1 (k = 1 bis ${n}). ` +
      'Der Übergang soll zu beiden Bildern und zur Stimmung passen, zum Beispiel Wasser zu Wasser mit Welle, Baden mit Eintauchen, Crewfoto mit Polaroid. ' +
      'Nimm nie zweimal hintereinander denselben Übergang und nutze möglichst viele verschiedene. ' +
      `Der Skipper hat den Stil „${opts.styleName}“ eingestellt, nimm das als leichten Hinweis. ` +
      'why ist ein kurzer Grund auf Deutsch, höchstens 8 Wörter.',
  );
  const { data, costUsd } = await ask({ system: SYSTEM_BASE, content, schema: Schema, maxTokens: 4000, toernId: opts.toernId });
  const raw: TransitionPick[] = [];
  for (let k = 1; k <= n; k++) {
    const c = data.cuts.find((x) => x.cut === k) ?? data.cuts[k - 1];
    raw.push({ id: c && ids.includes(c.id) ? c.id : 'fade', why: c?.why.trim() ?? '' });
  }
  const out: TransitionPick[] = [];
  raw.forEach((c, k) => {
    const prev = out[k - 1]?.id;
    if (c.id !== prev) return out.push(c);
    // direkte Wiederholung vermeiden: ersten Übergang nehmen, der weder vorher noch nachher vorkommt
    const alt = ids.find((x) => x !== prev && x !== raw[k + 1]?.id) ?? 'fade';
    out.push({ id: alt, why: 'Abwechslung' });
  });
  return { cuts: out, costUsd };
}
