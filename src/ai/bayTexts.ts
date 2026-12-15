/**
 * KI-Texte für den Buchtenfilm (optional, wie Schritt 7): Einleitungssatz, kurze Einblendungen aus den
 * eigenen Notizen, Übersetzung in die zweite Filmsprache und Text für Instagram oder YouTube.
 * Gesendet werden nur Name, Position und Steckbrief der Bucht, keine GPX-Punkte, Bilder oder Videos.
 */
import { z } from 'zod';
import type { FilmLangs } from '../i18n';
import { aiLangsKey, aiSrcKey, type Anchorage, type BayAi } from '../anchor/anchorage';
import { ask, TONES, type Tone } from './haiku';
import { clip, LANG_FULL, langRule } from './dayTexts';

const SYSTEM =
  'Du hilfst einem Skipper, Texte für einen kurzen Infofilm über einen Ankerplatz, ein Bojenfeld oder eine Marina zu schreiben ' +
  '(Instagram, YouTube Shorts). Der Film zeigt Drohnenbilder der Bucht mit Info-Tafeln. ' +
  'Erfinde nichts: keine Tiefen, Grundarten, Einrichtungen, Restaurants, Preise, Tiere oder Geschichte, die nicht in den Angaben stehen. ' +
  'Ortsnamen bleiben unübersetzt. Keine Anführungszeichen um den ganzen Text. Keine Empfehlung zur Navigation.';

const Schema = z.object({
  intro: z.string(),
  notes: z.array(z.string()),
  resto: z.string(),
  youtubeTitle: z.string(),
  post: z.string(),
  hashtags: z.array(z.string()),
});

export interface BayTextInput {
  place: Anchorage;
  /** Art des Platzes, Steckbrief-Angaben und Besuche als deutsche Zeilen („Grund: Sand“) */
  facts: string[];
  langs: FilmLangs;
  tone: Tone;
  /** Schluss des Teilen-Texts (Position, Hinweis „Keine Navigationsgrundlage“), kommt von der App */
  footer: string;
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
  const { data, costUsd } = await ask({
    system: SYSTEM,
    content: [
      `Angaben zum Platz:\nName: ${a.name}\n${i.facts.join('\n')}`,
      `Eigene Notizen des Skippers: ${a.notes.trim() || '(keine)'}`,
      `Restaurant laut Skipper: ${a.resto.trim() || '(keins)'}`,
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
        `Ton: ${tone}.`,
    ],
    schema: Schema,
    maxTokens: 4000,
    toernId: i.toernId,
  });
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
  };
}
