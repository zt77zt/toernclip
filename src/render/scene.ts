import { VIDEO } from '../config';
import type { PreparedPhoto } from '../media/photo';
import { drawPhoto } from './drawPhoto';
import { activeAt, buildTimeline, totalSeconds, type Segment } from './timeline';

/** Zeichnet das Bild zur Zeit t. Unabhängig vom Export, damit später auch eine Vorschau möglich ist. */
export class Scene {
  private readonly segs: Segment[];
  /** Länge des Videos in Sekunden. */
  readonly duration: number;

  constructor(private readonly photos: PreparedPhoto[]) {
    this.segs = buildTimeline(photos.length);
    this.duration = totalSeconds(photos.length);
  }

  draw(ctx: CanvasRenderingContext2D, t: number): void {
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, VIDEO.width, VIDEO.height);
    for (const a of activeAt(this.segs, t)) {
      ctx.globalAlpha = a.alpha;
      drawPhoto(ctx, this.photos[a.index], a.local, a.index);
    }
    ctx.globalAlpha = 1;
  }
}
