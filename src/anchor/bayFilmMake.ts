/**
 * Baut den Buchtenfilm eines Platzes aus Steckbrief und freigegebenen Aufnahmen und kodiert ihn als MP4.
 */
import { VIDEO } from '../config';
import { FilmText, loadDefaultLangs } from '../i18n';
import { ClipReader, clipStill } from '../media/clip';
import { preparePhoto } from '../media/photo';
import {
  BAY_CLIP_MAX, BAY_END_SEC, BAY_MAP_SEC, BAY_MAX_SEC, BayMap, approachTail, bayCards, bayShareText, clipWindow, kindText,
  locationLabel, slotsFor, spreadCards, visitDates,
} from '../render/bayFilm';
import { TITLE_SEC } from '../render/cards';
import { exportMp4, pickCodec, type ExportProgress } from '../render/exportMp4';
import { fitMusic } from '../media/music';
import { Scene, type SceneItem } from '../render/scene';
import { DEFAULT_TITLE_STYLE, TitleLook } from '../render/titleLook';
import type { DayFilm, Toern } from '../store/db';
import { transitionSeconds, type StyleId } from '../transitions';
import { emptyPlan, ensureCuts } from '../transitions/plan';
import { posText, type Anchorage, type Visit } from './anchorage';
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

function context(inp: BayFilmInput): { ft: FilmText; lastDay: DayFilm | null } {
  const byId = new Map(inp.days.map((d) => [d.id, d]));
  const stays = inp.visits.filter((v) => !v.start);
  const lastDay = (stays[0] && byId.get(stays[0].dayId)) || (inp.visits[0] && byId.get(inp.visits[0].dayId)) || null;
  const toern = lastDay ? inp.toerns.find((t) => t.id === lastDay.toernId) : undefined;
  return { ft: new FilmText(toern?.langs ?? loadDefaultLangs()), lastDay };
}

export async function makeBayFilm(
  inp: BayFilmInput,
  onStep: (text: string, p?: ExportProgress, total?: number) => void,
  opts: { preview?: boolean; signal?: AbortSignal } = {},
): Promise<BayFilmResult> {
  if (!(await pickCodec())) throw new Error('Dieses Gerät/dieser Browser kann kein Video kodieren. Bitte aktuelles Chrome verwenden.');
  const a = inp.place;
  const { ft, lastDay } = context(inp);
  const pos = ft.langs.primary === 'de' ? posText(a.lat, a.lon) : posText(a.lat, a.lon).replace(/ O$/, ' E');
  const wind = inp.visits.map((v) => inp.days.find((d) => d.id === v.dayId && !v.start)?.weather).find((w) => w && (w.bft != null || w.dir)) ?? null;
  const cards = bayCards(a, wind, ft);
  const visited = visitDates(inp.visits.filter((v) => !v.start).map((v) => v.date).concat(inp.visits.every((v) => v.start) ? inp.visits.map((v) => v.date) : []), ft);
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
    items.push({ kind: 'bayTitle', look, top: [a.stars ? `${kind}  ${'★'.repeat(a.stars)}` : kind], name: a.name, sub: pos });

    // Lage
    onStep('Karte wird vorbereitet …');
    const tail = approachTail(lastDay?.route, a);
    items.push({ kind: 'bayMap', map: await BayMap.create(a, tail, a.name, locationLabel(ft, pos)) });

    // Aufnahmen mit Infos
    for (const [i, b] of inp.shots.entries()) {
      onStep(`Aufnahme ${i + 1} von ${inp.shots.length} wird vorbereitet …`);
      if (b.kind === 'photo') items.push({ kind: 'photo', photo: await preparePhoto(b.blob), caption: b.caption, info: groups[i] });
      else {
        const clip = await ClipReader.open(b.blob, clipWindow(b.duration ?? 0, b.trim, clipMax) ?? b.trim);
        // gespeicherte Länge kann fehlen: dann hier kürzen
        const win = clip.duration > clipMax + 0.05 ? clipWindow(clip.duration, b.trim, clipMax) : null;
        if (win) {
          await clip.close();
          items.push({ kind: 'clip', clip: await ClipReader.open(b.blob, win), caption: b.caption, fit: 'pan', info: groups[i] });
        } else items.push({ kind: 'clip', clip, caption: b.caption, fit: 'pan', info: groups[i] });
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
    return { file, durationSec: scene.duration, renderSec: res.seconds, shareText: bayShareText(a, cards, visited, pos, ft) };
  } finally {
    for (const it of items) {
      if (it.kind === 'photo') it.photo.image.close();
      else if (it.kind === 'clip') await it.clip.close();
    }
  }
}
