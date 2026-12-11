/** Systemschrift; auf Android ist das Roboto. */
export const FONT_FAMILY = 'system-ui, Roboto, "Segoe UI", sans-serif';

export function font(weight: number, size: number): string {
  return `${weight} ${size}px ${FONT_FAMILY}`;
}

/** Bricht Text an Wortgrenzen um. Zeilenumbrüche im Text bleiben erhalten. */
export function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      out.push('');
      continue;
    }
    let line = '';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width <= maxWidth || !line) {
        line = test;
      } else {
        out.push(line);
        line = w;
      }
    }
    out.push(line);
  }
  // Leere Zeilen am Ende entfernen
  while (out.length && out[out.length - 1] === '') out.pop();
  return out;
}

/**
 * Sucht die größte Schrift zwischen maxSize und minSize, bei der der Text in maxLines Zeilen passt.
 * Passt er auch bei minSize nicht, wird mit "…" gekürzt.
 */
export function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  maxWidth: number,
  maxLines: number,
  maxSize: number,
  minSize: number,
): { lines: string[]; size: number } {
  for (let size = maxSize; size >= minSize; size -= 2) {
    ctx.font = font(weight, size);
    const lines = wrapLines(ctx, text, maxWidth);
    if (lines.length <= maxLines) return { lines, size };
  }
  ctx.font = font(weight, minSize);
  const lines = wrapLines(ctx, text, maxWidth).slice(0, maxLines);
  lines[lines.length - 1] = lines[lines.length - 1].replace(/\s*\S*$/, '') + ' …';
  return { lines, size: minSize };
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
