import type { VideoSample } from 'mediabunny';
import { VIDEO } from '../config';
import type { ClipReader } from '../media/clip';
import type { PreparedPhoto } from '../media/photo';
import { getTransition, type TransitionDef } from '../transitions';
import { drawCaption } from './caption';
import { drawEndCard, drawTitleCard, drawTitleText, endSeconds, routeLabel, TITLE_SEC, type DayInfo } from './cards';
import { drawCinemaText, type TitleLook } from './titleLook';
import { drawThanksCard, THANKS_SEC } from './thanksCard';
import { crewSeconds, drawCrewCard, type CrewMember } from './crewCard';
import type { SkipperSettings } from '../skipper';
import { drawClipFrame, type ClipFit } from './drawClip';
import { drawPhoto } from './drawPhoto';
import { drawRouteCard, ROUTE_SEC, type RouteCardOptions } from './routeCard';
import type { RouteData } from '../route/gpx';
import { FilmText } from '../i18n';
import { activeSlot, BAY_END_SEC, BAY_MAP_SEC, drawBayEnd, drawBayHead, drawBayInfo, type BayCard, type BayEndInfo } from './bayFilm';
import { activeAt, buildTimeline, textAlpha, totalSeconds, type Active, type Segment, type TimelineItem } from './timeline';

export type SceneItem =
  | { kind: 'photo'; photo: PreparedPhoto; caption?: string; info?: BayCard[][]; head?: string }
  | { kind: 'clip'; clip: ClipReader; caption?: string; fit?: ClipFit; info?: BayCard[][]; head?: string }
  | { kind: 'bayTitle'; look: TitleLook; top: string[]; name: string; sub: string }
  | { kind: 'bayMap'; map: { draw(ctx: CanvasRenderingContext2D, local: number): void }; seconds?: number }
  | { kind: 'bayEnd'; info: BayEndInfo }
  | { kind: 'title'; info: DayInfo; look?: TitleLook }
  | { kind: 'titleText'; top: string[]; main: string; look?: TitleLook }
  | { kind: 'route'; route: RouteData; info: DayInfo; opts?: RouteCardOptions; seconds?: number }
  | { kind: 'end'; info: DayInfo; contact?: string }
  | { kind: 'thanks'; skipper: SkipperSettings }
  | { kind: 'crew'; skipperName: string; crew: CrewMember[] };

export interface SceneCut {
  /** Kennung aus der Übergangsbibliothek. */
  transition: string;
  /** gewünschte Dauer in Sekunden */
  seconds: number;
}

export const photoTime = (): TimelineItem => ({ kind: 'still', duration: VIDEO.photoSec, range: VIDEO.photoBeatSec });
export const titleTime = (): TimelineItem => ({ kind: 'still', duration: TITLE_SEC, range: { min: TITLE_SEC, max: TITLE_SEC + 1 } });
/** Die Route wird immer zu Ende gezeichnet und darf danach etwas länger stehen. */
export const routeTime = (sec: number): TimelineItem => ({ kind: 'still', duration: sec, range: { min: sec, max: sec + 1.5 } });

export function timelineItem(it: SceneItem): TimelineItem {
  switch (it.kind) {
    case 'photo':
      return photoTime();
    case 'clip':
      return { kind: 'clip', duration: it.clip.duration };
    case 'title':
      return titleTime();
    case 'titleText':
    case 'bayTitle':
      return { kind: 'still', duration: TITLE_SEC };
    case 'bayMap':
      return { kind: 'still', duration: it.seconds ?? BAY_MAP_SEC };
    case 'bayEnd':
      return { kind: 'still', duration: BAY_END_SEC };
    case 'route':
      return routeTime(it.seconds ?? ROUTE_SEC);
    case 'thanks':
      return { kind: 'still', duration: THANKS_SEC };
    case 'crew':
      return { kind: 'still', duration: crewSeconds(it.crew.length + 1) };
    case 'end':
      return { kind: 'still', duration: endSeconds(it.info) };
  }
}

function makeLayer(): CanvasRenderingContext2D {
  const c = Object.assign(document.createElement('canvas'), { width: VIDEO.width, height: VIDEO.height });
  return c.getContext('2d', { alpha: false })!;
}

/**
 * Zeichnet das Bild zur Zeit t. draw() muss mit aufsteigendem t aufgerufen werden,
 * weil Clips nur vorwärts gelesen werden.
 *
 * Außerhalb von Schnitten wird direkt gezeichnet. Während eines Schnitts werden altes und neues
 * Element in je eine Ebene gezeichnet und vom Übergang (Bild A, Bild B, Fortschritt) zusammengesetzt.
 */
export class Scene {
  private readonly segs: Segment[];
  private readonly transitions: TransitionDef[];
  private layerA: CanvasRenderingContext2D | null = null;
  private layerB: CanvasRenderingContext2D | null = null;
  /** Länge des Videos in Sekunden. */
  readonly duration: number;
  /** laufende Nummer jedes Clips, damit der Schwenk abwechselnd links bzw. rechts beginnt */
  private readonly clipNo: number[];

  constructor(
    private readonly items: SceneItem[],
    cuts: SceneCut[] = [],
    private readonly ft: FilmText = new FilmText(),
    /** Dauer je Element, wenn die Schnitte auf den Takt gelegt sind (planToBeats) */
    durations: number[] | null = null,
  ) {
    this.segs = buildTimeline(
      items.map((it, i) => ({ ...timelineItem(it), ...(durations && { duration: durations[i] }) })),
      cuts.map((c) => c.seconds),
    );
    this.transitions = cuts.map((c) => getTransition(c.transition));
    this.duration = totalSeconds(this.segs);
    let n = 0;
    this.clipNo = items.map((it) => (it.kind === 'clip' ? n++ : -1));
  }

  /** Platz eines Elements im Film */
  segment(i: number): Segment {
    return this.segs[i];
  }

  async draw(ctx: CanvasRenderingContext2D, t: number): Promise<void> {
    const active = activeAt(this.segs, t);
    // Erst alle Clipbilder holen (asynchron), dann in einem Zug zeichnen.
    const frames: (VideoSample | null)[] = await Promise.all(
      active.map((a) => {
        const it = this.items[a.index];
        return it.kind === 'clip' ? it.clip.frameAt(a.local) : Promise.resolve(null);
      }),
    );

    ctx.globalAlpha = 1;
    if (active.length >= 2) {
      // Schnitt: die beiden jüngsten Elemente (A = älter, B = neuer)
      const ia = active.length - 2;
      const ib = active.length - 1;
      const a = active[ia];
      const b = active[ib];
      // Ebenen immer in voller Größe, damit die Übergänge auch in der Vorschau genau gleich aussehen
      this.layerA ??= makeLayer();
      this.layerB ??= makeLayer();
      this.drawItem(this.layerA, a, frames[ia]);
      this.drawItem(this.layerB, b, frames[ib]);
      const p = b.segment.fadeIn > 0 ? Math.min(1, b.local / b.segment.fadeIn) : 1;
      const tr = this.transitions[a.index] ?? getTransition('fade');
      ctx.save();
      tr.fn(ctx, this.layerA.canvas, this.layerB.canvas, p, VIDEO.width, VIDEO.height);
      ctx.restore();
    } else if (active.length === 1) {
      this.drawItem(ctx, active[0], frames[0]);
    }
    ctx.globalAlpha = 1;
  }

  private drawItem(ctx: CanvasRenderingContext2D, a: Active, frame: VideoSample | null): void {
    const it = this.items[a.index];
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, VIDEO.width, VIDEO.height);
    switch (it.kind) {
      case 'photo':
        drawPhoto(ctx, it.photo, a.progress, a.index);
        break;
      case 'clip':
        if (frame) {
          const d = it.clip.duration;
          drawClipFrame(ctx, frame, it.clip.width, it.clip.height, it.clip.fillsFrame, it.fit ?? 'full', d > 0 ? a.local / d : 0, d, this.clipNo[a.index] % 2 === 1);
        }
        break;
      case 'title':
        if (it.look) {
          it.look.draw(ctx, a.local);
          drawCinemaText(ctx, this.ft.date(it.info.date), routeLabel(it.info), '', a.local);
        } else {
          drawTitleCard(ctx, it.info, a.local, this.ft);
        }
        break;
      case 'titleText':
        {
          const main = this.ft.own(it.main);
          if (it.look) {
            it.look.draw(ctx, a.local);
            drawCinemaText(ctx, it.top, main[0] ?? '', main[1] ?? '', a.local, true);
          } else {
            drawTitleText(ctx, it.top, main[0] ?? '', a.local, main[1] ?? '', true);
          }
        }
        break;
      case 'route':
        drawRouteCard(ctx, it.route, it.info, a.local, it.opts, this.ft);
        break;
      case 'thanks':
        drawThanksCard(ctx, it.skipper, a.local, this.ft);
        break;
      case 'crew':
        drawCrewCard(ctx, it.skipperName, it.crew, a.local, this.ft);
        break;
      case 'end':
        drawEndCard(ctx, it.info, a.local, it.contact, this.ft);
        break;
      case 'bayTitle':
        it.look.draw(ctx, a.local);
        drawCinemaText(ctx, it.top, it.name, it.sub, a.local);
        break;
      case 'bayMap':
        it.map.draw(ctx, a.local);
        break;
      case 'bayEnd':
        drawBayEnd(ctx, it.info, a.local, this.ft);
        break;
    }
    if ((it.kind === 'photo' || it.kind === 'clip') && it.info?.length) {
      // Einblendungen nacheinander, zwischen Ein- und Ausblendung des Elements
      const s = a.segment;
      const slot = activeSlot(it.info.length, a.local, s.fadeIn, s.end - s.start - s.fadeOut);
      drawBayInfo(ctx, it.info[slot.k], slot.alpha);
    } else if ((it.kind === 'photo' || it.kind === 'clip') && it.caption && !it.head) {
      drawCaption(ctx, this.ft.own(it.caption), textAlpha(a));
    }
    if ((it.kind === 'photo' || it.kind === 'clip') && it.head) {
      const head = this.ft.own(it.head);
      if (head.length) drawBayHead(ctx, head, textAlpha(a));
    }
    ctx.globalAlpha = 1;
  }
}
