import type { VideoSample } from 'mediabunny';
import { VIDEO } from '../config';
import type { ClipReader } from '../media/clip';
import type { PreparedPhoto } from '../media/photo';
import { drawCaption } from './caption';
import { drawEndCard, drawTitleCard, endSeconds, TITLE_SEC, type DayInfo } from './cards';
import { drawClipFrame } from './drawClip';
import { drawPhoto } from './drawPhoto';
import { activeAt, buildTimeline, textAlpha, totalSeconds, type Segment, type TimelineItem } from './timeline';

export type SceneItem =
  | { kind: 'photo'; photo: PreparedPhoto; caption?: string }
  | { kind: 'clip'; clip: ClipReader; caption?: string }
  | { kind: 'title'; info: DayInfo }
  | { kind: 'end'; info: DayInfo };

export function timelineItem(it: SceneItem): TimelineItem {
  switch (it.kind) {
    case 'photo':
      return { kind: 'still', duration: VIDEO.photoSec };
    case 'clip':
      return { kind: 'clip', duration: it.clip.duration };
    case 'title':
      return { kind: 'still', duration: TITLE_SEC };
    case 'end':
      return { kind: 'still', duration: endSeconds(it.info) };
  }
}

/**
 * Zeichnet das Bild zur Zeit t. draw() muss mit aufsteigendem t aufgerufen werden,
 * weil Clips nur vorwärts gelesen werden.
 */
export class Scene {
  private readonly segs: Segment[];
  /** Länge des Videos in Sekunden. */
  readonly duration: number;

  constructor(private readonly items: SceneItem[]) {
    this.segs = buildTimeline(items.map(timelineItem));
    this.duration = totalSeconds(this.segs);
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
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, VIDEO.width, VIDEO.height);
    active.forEach((a, k) => {
      const it = this.items[a.index];
      ctx.globalAlpha = a.alpha;
      switch (it.kind) {
        case 'photo':
          drawPhoto(ctx, it.photo, a.progress, a.index);
          break;
        case 'clip': {
          const f = frames[k];
          if (f) drawClipFrame(ctx, f, it.clip.width, it.clip.height, it.clip.fillsFrame);
          break;
        }
        case 'title':
          drawTitleCard(ctx, it.info, a.local);
          break;
        case 'end':
          drawEndCard(ctx, it.info, a.local);
          break;
      }
      if ((it.kind === 'photo' || it.kind === 'clip') && it.caption) {
        drawCaption(ctx, it.caption, textAlpha(a));
      }
    });
    ctx.globalAlpha = 1;
  }
}
