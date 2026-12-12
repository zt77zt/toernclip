/**
 * Ein Übergang zeichnet aus Bild A (alt) und Bild B (neu) das Zwischenbild zum Fortschritt p (0..1).
 * A und B sind vollflächige Ebenen in Videogröße (w x h). Der Übergang muss die ganze Fläche bedecken.
 */
export type TransitionFn = (
  ctx: CanvasRenderingContext2D,
  a: CanvasImageSource,
  b: CanvasImageSource,
  p: number,
  w: number,
  h: number,
) => void;

export type TransitionCategory = 'klassisch' | 'maritim' | 'wow';

export interface TransitionDef {
  /** Stabile Kennung, wird pro Tag gespeichert. Nie umbenennen. */
  id: string;
  /** Anzeigename in der App. */
  name: string;
  category: TransitionCategory;
  /** Standarddauer in Sekunden. */
  duration: number;
  fn: TransitionFn;
}
