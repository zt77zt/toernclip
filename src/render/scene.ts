import type { VideoSample } from 'mediabunny';
import { VIDEO } from '../config';
import type { ClipReader } from '../media/clip';
import type { PreparedPhoto } from '../media/photo';
import { drawClipFrame } from './drawClip';
import { drawPhoto } from './drawPhoto';
import { activeAt, buildTimeline, totalSeconds, type Segment } from './timeline';

export type SceneItem = { kind: 'photo'; photo: PreparedPhoto } | { kind: 'clip'; clip: ClipReader };

/**
 * Zeichnet das Bild zur Zeit t. draw() muss mit aufsteigendem t aufgerufen werden,
 * weil Clips nur vorwärts gelesen werden.
 */
export class Scene {
  private readonly segs: Segment[];
  /** Länge des Videos in Sekunden. */
  readonly duration: number;

  constructor(private readonly items: SceneItem[]) {
    this.segs = buildTimeline(items.map((it) => (it.kind === 'clip' ? { kind: 'clip', duration: it.clip.duration } : { kind: 'photo' })));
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
      if (it.kind === 'photo') {
        drawPhoto(ctx, it.photo, a.progress, a.index);
      } else {
        const f = frames[k];
        if (f) drawClipFrame(ctx, f, it.clip.width, it.clip.height, it.clip.fillsFrame);
      }
    });
    ctx.globalAlpha = 1;
  }
}
