/**
 * KI-Texte für den Buchtenfilm (optional, wie Schritt 7): Einleitungssatz, kurze Einblendungen aus den
 * eigenen Notizen, Übersetzung in die zweite Filmsprache und Text für Instagram oder YouTube.
 * Mit Bildern zusätzlich Bildunterschriften, Personen-Hinweis und Reihenfolge-Vorschlag.
 * Gesendet werden Name, Position und Steckbrief der Bucht, auf Wunsch kleine Vorschaubilder der
 * freigegebenen Aufnahmen (bei Clips ein Standbild); keine GPX-Punkte und keine Videos.
 */
import { z } from 'zod';
import type { FilmLangs } from '../i18n';
import { aiLangsKey, aiSrcKey, type Anchorage, type BayAi, type RoundAi } from '../anchor/anchorage';
import { ask, TONES, type ImagePart, type Tone } from './haiku';
import { clip, LANG_FULL, langRule } from './dayTexts';

const SYSTEM =
  'Du hilfst einem Skipper, Texte für einen kurzen Infofilm über einen Ankerplatz, ein Bojenfeld oder eine Marina zu schreiben ' +
  '(Instagram, YouTube Shorts). Der Film zeigt Drohnenbilder der Bucht mit Info-Tafeln. ' +
  'Erfinde nichts: keine Tiefen, Grundarten, Einrichtungen, Restaurants, Preise, Tiere oder Geschichte, die nicht in den Angaben stehen. ' +
  'Ortsnamen bleiben unübersetzt. Keine Anführungszeichen um den ganzen Text. Keine Empfehlung zur Navigation.';

const Base = {
  intro: z.string(),
  notes: z.array(z.string()),
  resto: z.string(),
  youtubeTitle: z.string(),
  post: z.string(),
  hashtags: z.array(z.string()),
};
const Schema = z.object(Base);
const ShotSchema = z.object({
  ...Base,
  shots: z.array(z.object({ shot: z.number().int(), caption: z.string(), people: z.boolean(), peopleNote: z.string() })),
  order: z.array(z.number().int()),
});

/** Aufnahme mit kleinem Vorschaubild für den KI-Helfer */
export interface BayTextShot {
  id: string;
  kind: 'photo' | 'clip';
  image: ImagePart;
}

export interface BayTextInput {
  place: Anchorage;
  /** Art des Platzes, Steckbrief-Angaben und Besuche als deutsche Zeilen („Grund: Sand“) */
  facts: string[];
  langs: FilmLangs;
  tone: Tone;
  /** Schluss des Teilen-Texts (Position, Hinweis „Keine Navigationsgrundlage“), kommt von der App */
  footer: string;
  /** Aufnahmen in Filmreihenfolge, nur mit „Bilder mitschicken“ */
  shots?: BayTextShot[];
  toernId?: string | null;
}

function tagOf(s: string): string {
  return s.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]+/gu, '');
}

export async function suggestBayTexts(i: BayTextInput): Promise<BayAi> {
  const a = i.place;
  const tone = TONES.find((t) => t.id === i.tone)?.prompt ?? TONES[0].prompt;
  const main = LANG_FULL[i.langs.primary];
  const hasNotes = a.notes.trim().length > 0;
  const shots = i.shots ?? [];
  const content: (string | ImagePart)[] = [
    `Angaben zum Platz:\nName: ${a.name}\n${i.facts.join('\n')}`,
    `Eigene Notizen des Skippers: ${a.notes.trim() || '(keine)'}`,
    `Restaurant laut Skipper: ${a.resto.trim() || '(keins)'}`,
  ];
  shots.forEach((b, k) => content.push(`Aufnahme ${k + 1} (${b.kind === 'photo' ? 'Foto' : 'Drohnen- oder Videoclip, Standbild'}):`, b.image));
  const shotRules = shots.length
    ? `- shots: genau ${shots.length} Einträge, einer pro Aufnahme (shot = Nummer 1 bis ${shots.length}). ` +
      `caption: kurze Bildunterschrift oben im Bild, 2 bis 6 Wörter, nur was wirklich zu sehen ist und für Segler interessant ist ` +
      `(Wasser, Grund, Strand, Felsen, Boote, Ufer). ${langRule(i.langs, 40)} ` +
      'people: true, wenn auf dem Bild ein Mensch zu sehen ist oder zu sehen sein könnte (Gesicht, Körper, auch klein am Strand oder an Bord), sonst false. ' +
      'Im Zweifel true. peopleNote: wo, höchstens 6 Wörter auf Deutsch, sonst leer.\n' +
      `- order: alle Aufnahme-Nummern 1 bis ${shots.length} in der besten Reihenfolge für den Film: ` +
      'erst der Überblick (Drohne hoch oben, ganze Bucht), dann näher heran, Details, Strand oder Restaurant zum Schluss.\n'
    : '';
  const { data, costUsd } = await ask({
    system: SYSTEM,
    content: [
      ...content,
      'Schreibe:\n' +
        `- intro: ein Satz, der den Platz den Zuschauern vorstellt, nur aus den Angaben und Notizen. ${langRule(i.langs, 70)}\n` +
        `- notes: ${hasNotes ? '1 bis 3' : '0'} kurze Einblendungen für die Info-Tafeln im Film, nur aus den eigenen Notizen. ` +
        'Grund, Tiefe, Halt, Schwell, Windschutz und Wind zeigt der Film schon, nicht wiederholen. ' +
        `${langRule(i.langs, 45)} Leere Liste, wenn es keine Notizen gibt.\n` +
        `- resto: das Restaurant kurz (Name und höchstens zwei Wörter dazu). ${langRule(i.langs, 40)} Leer, wenn keins genannt ist.\n` +
        `- youtubeTitle: Titel für YouTube auf ${main}, höchstens 70 Zeichen, mit dem Namen des Platzes.\n` +
        `- post: Beschreibung für Instagram oder YouTube auf ${main}, 3 bis 6 kurze Zeilen mit den wichtigsten Angaben für andere Segler ` +
        'und ein paar passenden Emojis. Ohne Hashtags, ohne Position, ohne Hinweis zur Navigation (das fügt die App an).\n' +
        `- hashtags: 6 bis 10 Hashtags ohne #, auf ${main} und Englisch, mit dem Namen des Platzes; die Region nur, wenn du sie sicher kennst.\n` +
        shotRules +
        `Ton: ${tone}.`,
    ],
    schema: (shots.length ? ShotSchema : Schema) as z.ZodType<z.infer<typeof Schema> & Partial<z.infer<typeof ShotSchema>>>,
    maxTokens: shots.length ? 6000 : 4000,
    toernId: i.toernId,
  });
  const captions: Record<string, string> = {};
  const people: Record<string, string> = {};
  for (const x of data.shots ?? []) {
    const b = shots[x.shot - 1];
    if (!b) continue;
    if (x.caption.trim()) captions[b.id] = clip(x.caption.trim(), 100);
    if (x.people) people[b.id] = clip(x.peopleNote.trim() || 'Person im Bild', 60);
  }
  const seen = new Set<string>();
  const order: string[] = [];
  for (const n of data.order ?? []) {
    const b = shots[n - 1];
    if (b && !seen.has(b.id)) {
      seen.add(b.id);
      order.push(b.id);
    }
  }
  for (const b of shots) if (!seen.has(b.id)) order.push(b.id);
  const tags = [...new Set(data.hashtags.map(tagOf).filter((t) => t.length > 1))].slice(0, 12).map((t) => `#${t}`);
  const share = [clip(data.youtubeTitle.trim(), 100), '', clip(data.post.trim(), 900), '', i.footer, '', tags.join(' ')]
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const notes = hasNotes ? data.notes.map((n) => clip(n.trim(), 120)).filter(Boolean).slice(0, 3) : [];
  return {
    intro: clip(data.intro.trim(), 180),
    useIntro: true,
    notes,
    resto: a.resto.trim() ? clip(data.resto.trim(), 100) : '',
    useCards: notes.length > 0 || a.resto.trim().length > 0,
    share,
    useShare: true,
    langs: aiLangsKey(i.langs),
    src: aiSrcKey(a),
    tone: i.tone,
    costUsd,
    at: Date.now(),
    ...(shots.length ? { captions, useCaptions: true, people, order } : {}),
  };
}

// ---------- Buchten-Runde eines Törns ----------

const RoundSchema = z.object({
  intro: z.string(),
  lines: z.array(z.object({ stop: z.number().int(), line: z.string() })),
  youtubeTitle: z.string(),
  post: z.string(),
  hashtags: z.array(z.string()),
});

export interface RoundTextInput {
  toernName: string;
  /** „9.–16. Oktober 2026“ */
  dates: string;
  /** Plätze in Besuchsreihenfolge mit ihren Angaben als deutsche Zeilen */
  stops: { place: Anchorage; facts: string[] }[];
  langs: FilmLangs;
  tone: Tone;
  /** Schluss des Teilen-Texts, kommt von der App */
  footer: string;
  toernId?: string | null;
}

export async function suggestRoundTexts(i: RoundTextInput): Promise<RoundAi> {
  const tone = TONES.find((t) => t.id === i.tone)?.prompt ?? TONES[0].prompt;
  const main = LANG_FULL[i.langs.primary];
  const n = i.stops.length;
  const list = i.stops
    .map(({ place: a, facts }, k) =>
      [`Platz ${k + 1}: ${a.name}`, ...facts, a.notes.trim() ? `Notizen: ${a.notes.trim()}` : '', a.resto.trim() ? `Restaurant: ${a.resto.trim()}` : '']
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n\n');
  const { data, costUsd } = await ask({
    system: SYSTEM,
    content: [
      `Törn: ${i.toernName}${i.dates ? ` (${i.dates})` : ''}\nDer Film zeigt die ${n} Ankerplätze und Häfen dieses Törns nacheinander, mit Übersichtskarte.`,
      list,
      'Schreibe:\n' +
        `- intro: ein Satz unter dem Törnnamen im Titelbild, der die Runde vorstellt. ${langRule(i.langs, 70)}\n` +
        `- lines: genau ${n} Einträge (stop = Nummer 1 bis ${n}), je eine kurze Zeile, was diesen Platz besonders macht, nur aus seinen Angaben und Notizen. ` +
        `Nicht den Namen wiederholen. ${langRule(i.langs, 45)}\n` +
        `- youtubeTitle: Titel für YouTube auf ${main}, höchstens 70 Zeichen.\n` +
        `- post: Beschreibung für Instagram oder YouTube auf ${main}: ein Einleitungssatz, dann je Platz eine Zeile mit Nummer, Name und dem Wichtigsten, ` +
        'ein paar passende Emojis. Ohne Hashtags, ohne Positionen, ohne Hinweis zur Navigation (das fügt die App an).\n' +
        `- hashtags: 6 bis 10 Hashtags ohne #, auf ${main} und Englisch; die Region nur, wenn du sie sicher kennst.\n` +
        `Ton: ${tone}.`,
    ],
    schema: RoundSchema,
    maxTokens: 6000,
    toernId: i.toernId,
  });
  const lines: Record<string, string> = {};
  for (const x of data.lines) {
    const st = i.stops[x.stop - 1];
    if (st && x.line.trim()) lines[st.place.id] = clip(x.line.trim(), 120);
  }
  const tags = [...new Set(data.hashtags.map(tagOf).filter((t) => t.length > 1))].slice(0, 12).map((t) => `#${t}`);
  const share = [clip(data.youtubeTitle.trim(), 100), '', clip(data.post.trim(), 1500), '', i.footer, '', tags.join(' ')]
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return {
    intro: clip(data.intro.trim(), 180),
    useIntro: true,
    lines,
    useLines: true,
    share,
    useShare: true,
    langs: aiLangsKey(i.langs),
    tone: i.tone,
    costUsd,
    at: Date.now(),
  };
}
