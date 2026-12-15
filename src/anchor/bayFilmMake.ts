/**
 * Baut den Buchtenfilm eines Platzes aus Steckbrief und freigegebenen Aufnahmen und kodiert ihn als MP4.
 */
import { VIDEO } from '../config';
import { FilmText, loadDefaultLangs } from '../i18n';
import { ClipReader, clipStill } from '../media/clip';
import { preparePhoto } from '../media/photo';
import {
  BAY_CLIP_MAX, BAY_END_SEC, BAY_MAP_SEC, BAY_MAX_SEC, BayMap, ROUND_MAP_SEC, RoundMap, approachTail, bayCards, bayShareText, clipWindow,
  keyCard, kindText, lineCard, locationLabel, roundShareText, roundTitle, slotsFor, spreadCards, stopCard, stopsText, visitDates, type BayCard,
} from '../render/bayFilm';
import { TITLE_SEC } from '../render/cards';
import { exportMp4, pickCodec, type ExportProgress } from '../render/exportMp4';
import { fitMusic } from '../media/music';
import { Scene, type SceneItem } from '../render/scene';
import { DEFAULT_TITLE_STYLE, TitleLook } from '../render/titleLook';
import type { DayFilm, Toern } from '../store/db';
import { transitionSeconds, type StyleId } from '../transitions';
import { emptyPlan, ensureCuts } from '../transitions/plan';
import { aiForFilm, factForFilm, posText, roundAiForFilm, type Anchorage, type Visit } from './anchorage';
import type { Weather } from '../weather';
import type { BayShot } from './bayShots';

export interface BayFilmInput {
  place: Anchorage;
  shots: BayShot[];
  visits: Visit[];
  days: DayFilm[];
  toerns: Toern[];
  website: string;
  style: StyleId;
  /** optionale Musik (sonst stumm); wird an die Filmlänge angepasst */
  music?: File | null;
}

export interface BayFilmResult {
  file: File;
  durationSec: number;
  renderSec: number;
  shareText: string;
}

/** Wie lange ein Clip im Buchtenfilm läuft: 8 s, bei vielen Aufnahmen weniger (mind. 5 s), damit es unter einer Minute bleibt */
export function bayClipMax(shots: BayShot[]): number {
  const clips = shots.filter((b) => b.kind === 'clip').length;
  if (!clips) return BAY_CLIP_MAX;
  const fixed = TITLE_SEC + BAY_MAP_SEC + BAY_END_SEC + shots.filter((b) => b.kind === 'photo').length * VIDEO.photoSec;
  return Math.max(5, Math.min(BAY_CLIP_MAX, (BAY_MAX_SEC - fixed) / clips));
}

/** Ungefähre Filmlänge (ohne Überblendungen) */
export function bayFilmSeconds(shots: BayShot[]): number {
  const max = bayClipMax(shots);
  return TITLE_SEC + BAY_MAP_SEC + BAY_END_SEC + shots.reduce((s, b) => s + (b.kind === 'photo' ? VIDEO.photoSec : Math.min(max, b.duration ?? max)), 0);
}

export interface BayContext {
  ft: FilmText;
  lastDay: DayFilm | null;
  wind: Weather | null;
  /** Besuchsdaten für „Besucht am“ (Übernachtungen, sonst Starts) */
  dates: string[];
  pos: string;
}

/** Sprache (vom Törn des letzten Besuchs), Wind beim Besuch und Besuchsdaten eines Platzes */
export function bayContext(a: Anchorage, visits: Visit[], days: DayFilm[], toerns: Toern[]): BayContext {
  const byId = new Map(days.map((d) => [d.id, d]));
  const stays = visits.filter((v) => !v.start);
  const lastDay = (stays[0] && byId.get(stays[0].dayId)) || (visits[0] && byId.get(visits[0].dayId)) || null;
  const toern = lastDay ? toerns.find((t) => t.id === lastDay.toernId) : undefined;
  const ft = new FilmText(toern?.langs ?? loadDefaultLangs());
  const wind = visits.map((v) => (v.start ? undefined : byId.get(v.dayId)?.weather)).find((w) => w && (w.bft != null || w.dir)) ?? null;
  const dates = stays.map((v) => v.date).concat(visits.every((v) => v.start) ? visits.map((v) => v.date) : []);
  const pos = ft.langs.primary === 'de' ? posText(a.lat, a.lon) : posText(a.lat, a.lon).replace(/ O$/, ' E');
  return { ft, lastDay, wind, dates, pos };
}

export async function makeBayFilm(
  inp: BayFilmInput,
  onStep: (text: string, p?: ExportProgress, total?: number) => void,
  opts: { preview?: boolean; signal?: AbortSignal } = {},
): Promise<BayFilmResult> {
  if (!(await pickCodec())) throw new Error('Dieses Gerät/dieser Browser kann kein Video kodieren. Bitte aktuelles Chrome verwenden.');
  const a = inp.place;
  const { ft, lastDay, wind, dates, pos } = bayContext(a, inp.visits, inp.days, inp.toerns);
  const ai = aiForFilm(a, ft.langs);
  const cards = bayCards(a, wind, ft, ai.cards, factForFilm(a, ft.langs));
  const visited = visitDates(dates, ft);
  const clipMax = bayClipMax(inp.shots);
  const groups = spreadCards(cards, inp.shots.map((b) => slotsFor(b.kind, b.kind === 'clip' ? Math.min(clipMax, b.duration ?? clipMax) : VIDEO.photoSec)));

  const items: SceneItem[] = [];
  try {
    // Titel über dem ersten Bild
    onStep('Titelbild wird vorbereitet …');
    const first = inp.shots[0];
    let still: (CanvasImageSource & { width: number; height: number }) | null = null;
    if (first?.kind === 'photo') still = (await preparePhoto(first.blob)).image;
    else if (first) still = await clipStill(first.blob, first.trim, 0.5, 2160).catch(() => null);
    const look = new TitleLook(still, DEFAULT_TITLE_STYLE, a.name.length * 7 + 3);
    if (still && 'close' in still) (still as ImageBitmap).close();
    const kind = kindText(a.kind, ft).join(' · ');
    // Einleitungssatz des KI-Helfers statt der Position (die steht auf der Karte), nur Hauptsprache
    const intro = ai.intro ? (ft.own(ai.intro)[0] ?? '') : '';
    items.push({ kind: 'bayTitle', look, top: [a.stars ? `${kind}  ${'★'.repeat(a.stars)}` : kind], name: a.name, sub: intro || pos });

    // Lage
    onStep('Karte wird vorbereitet …');
    const tail = approachTail(lastDay?.route, a);
    items.push({ kind: 'bayMap', map: await BayMap.create(a, tail, a.name, locationLabel(ft, pos)) });

    // Aufnahmen mit Infos
    for (const [i, b] of inp.shots.entries()) {
      onStep(`Aufnahme ${i + 1} von ${inp.shots.length} wird vorbereitet …`);
      const head = ai.captions[b.id]?.trim() || undefined;
      if (b.kind === 'photo') items.push({ kind: 'photo', photo: await preparePhoto(b.blob), caption: b.caption, info: groups[i], head });
      else {
        const clip = await ClipReader.open(b.blob, clipWindow(b.duration ?? 0, b.trim, clipMax) ?? b.trim);
        // gespeicherte Länge kann fehlen: dann hier kürzen
        const win = clip.duration > clipMax + 0.05 ? clipWindow(clip.duration, b.trim, clipMax) : null;
        if (win) {
          await clip.close();
          items.push({ kind: 'clip', clip: await ClipReader.open(b.blob, win), caption: b.caption, fit: 'pan', info: groups[i], head });
        } else items.push({ kind: 'clip', clip, caption: b.caption, fit: 'pan', info: groups[i], head });
      }
    }

    // Schluss
    items.push({ kind: 'bayEnd', info: { name: a.name, stars: a.stars, visited, website: inp.website } });

    const plan = ensureCuts(emptyPlan(inp.style), items.length - 1);
    const cuts = plan.cuts.slice(0, items.length - 1).map((c) => ({ transition: c.id, seconds: transitionSeconds(c.id, inp.style) }));
    const scene = new Scene(items, cuts, ft);
    let audio: AudioBuffer | null = null;
    if (inp.music && !opts.preview) {
      onStep('Musik wird angepasst …');
      audio = await fitMusic(inp.music, scene.duration);
    }
    const res = await exportMp4(scene, (p) => onStep('', p, scene.duration), { signal: opts.signal, preview: opts.preview, audio });
    const safe = a.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'Bucht';
    const file = new File([res.blob], `Buchtenfilm-${safe}${opts.preview ? '-vorschau' : ''}.mp4`, { type: 'video/mp4' });
    return { file, durationSec: scene.duration, renderSec: res.seconds, shareText: ai.share || bayShareText(a, cards, visited, pos, ft) };
  } finally {
    for (const it of items) {
      if (it.kind === 'photo') it.photo.image.close();
      else if (it.kind === 'clip') await it.clip.close();
    }
  }
}

// ---------- Buchten-Runde eines Törns ----------

/** Clips je Bucht in der Runde */
const ROUND_CLIP_SEC = 6;

/** Ausschnitt einer Bucht für die Runde: ein Clip oder bis zu zwei Fotos */
function stopShots(shots: BayShot[]): BayShot[] {
  if (!shots.length) return [];
  if (shots[0].kind === 'clip') return [shots[0]];
  const photos = shots.filter((b) => b.kind === 'photo');
  return photos.slice(0, 2);
}

function stopSeconds(b: BayShot): number {
  return b.kind === 'photo' ? VIDEO.photoSec : Math.min(ROUND_CLIP_SEC, b.duration ?? ROUND_CLIP_SEC);
}

export function roundFilmSeconds(shotsPerStop: BayShot[][]): number {
  return TITLE_SEC + ROUND_MAP_SEC + BAY_END_SEC + shotsPerStop.reduce((s, l) => s + stopShots(l).reduce((t, b) => t + stopSeconds(b), 0), 0);
}

export interface RoundFilmInput {
  toern: Toern;
  /** Plätze in Besuchsreihenfolge mit ihren Aufnahmen */
  stops: { a: Anchorage; visits: Visit[]; shots: BayShot[] }[];
  days: DayFilm[];
  website: string;
  style: StyleId;
  music?: File | null;
}

export async function makeRoundFilm(
  inp: RoundFilmInput,
  onStep: (text: string, p?: ExportProgress, total?: number) => void,
  opts: { preview?: boolean; signal?: AbortSignal } = {},
): Promise<BayFilmResult> {
  if (!(await pickCodec())) throw new Error('Dieses Gerät/dieser Browser kann kein Video kodieren. Bitte aktuelles Chrome verwenden.');
  const ft = new FilmText(inp.toern.langs ?? loadDefaultLangs());
  const dates = inp.days.filter((d) => d.toernId === inp.toern.id).map((d) => d.date).filter(Boolean).sort();
  const range = dates.length ? ft.dateRange(dates[0], dates[dates.length - 1]) : [];
  const stops = inp.stops.filter((s) => s.shots.length);
  const items: SceneItem[] = [];
  try {
    onStep('Titelbild wird vorbereitet …');
    const first = stops[0]?.shots[0];
    let still: (CanvasImageSource & { width: number; height: number }) | null = null;
    if (first?.kind === 'photo') still = (await preparePhoto(first.blob)).image;
    else if (first) still = await clipStill(first.blob, first.trim, 0.5, 2160).catch(() => null);
    const look = new TitleLook(still, DEFAULT_TITLE_STYLE, inp.toern.name.length * 5 + 1);
    if (still && 'close' in still) (still as ImageBitmap).close();
    const ai = roundAiForFilm(inp.toern.roundAi, ft.langs);
    const intro = ai.intro ? (ft.own(ai.intro)[0] ?? '') : '';
    items.push({ kind: 'bayTitle', look, top: range as string[], name: inp.toern.name, sub: intro || `${roundTitle(ft)[0]} · ${stopsText(stops.length, ft)[0]}` });

    onStep('Übersichtskarte wird vorbereitet …');
    const head = [roundTitle(ft).join(' · '), stopsText(stops.length, ft)[0]].join('  ·  ');
    items.push({ kind: 'bayMap', map: await RoundMap.create(stops.map((s) => s.a), head), seconds: ROUND_MAP_SEC });

    const keys: { a: Anchorage; key: BayCard | null }[] = [];
    for (const [i, st] of stops.entries()) {
      onStep(`Bucht ${i + 1} von ${stops.length} wird vorbereitet …`);
      const key = keyCard(st.a, ft);
      keys.push({ a: st.a, key });
      const shots = stopShots(st.shots);
      const line = ai.lines[st.a.id] ? lineCard(ai.lines[st.a.id], ft) : null;
      // mit eigener Zeile nur noch die Windrose dazu, sonst wiederholt sich die Notiz
      const extra = line && !key?.rose ? null : key;
      const cards = [stopCard(i + 1, st.a, ft), ...(line ? [line] : []), ...(extra ? [extra] : [])];
      const groups = spreadCards(cards, shots.map((b) => slotsFor(b.kind, stopSeconds(b))));
      for (const [k, b] of shots.entries()) {
        if (b.kind === 'photo') items.push({ kind: 'photo', photo: await preparePhoto(b.blob), info: groups[k] });
        else {
          const probe = await ClipReader.open(b.blob, b.trim);
          const win = clipWindow(probe.duration, b.trim, ROUND_CLIP_SEC);
          await probe.close();
          items.push({ kind: 'clip', clip: await ClipReader.open(b.blob, win ?? b.trim), fit: 'pan', info: groups[k] });
        }
      }
    }

    items.push({ kind: 'bayEnd', info: { name: inp.toern.name, stars: 0, visited: (range.length ? range : ['']) as [string] | [string, string], website: inp.website } });

    const plan = ensureCuts(emptyPlan(inp.style), items.length - 1);
    const cuts = plan.cuts.slice(0, items.length - 1).map((c) => ({ transition: c.id, seconds: transitionSeconds(c.id, inp.style) }));
    const scene = new Scene(items, cuts, ft);
    let audio: AudioBuffer | null = null;
    if (inp.music && !opts.preview) {
      onStep('Musik wird angepasst …');
      audio = await fitMusic(inp.music, scene.duration);
    }
    const res = await exportMp4(scene, (p) => onStep('', p, scene.duration), { signal: opts.signal, preview: opts.preview, audio });
    const safe = inp.toern.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'Toern';
    const file = new File([res.blob], `Buchten-Runde-${safe}${opts.preview ? '-vorschau' : ''}.mp4`, { type: 'video/mp4' });
    return { file, durationSec: scene.duration, renderSec: res.seconds, shareText: ai.share || roundShareText(inp.toern.name, keys, range.length ? (range as [string]) : [''], ft) };
  } finally {
    for (const it of items) {
      if (it.kind === 'photo') it.photo.image.close();
      else if (it.kind === 'clip') await it.clip.close();
    }
  }
}
