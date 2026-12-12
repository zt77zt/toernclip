/**
 * Sehr kleiner PDF-Schreiber: jede Seite ist ein JPEG-Bild in A4.
 * Reicht für den Meilennachweis und braucht keine Bibliothek und keine eingebettete Schrift
 * (die Schrift kommt vom Handy, damit gehen auch ą, ł, ż usw.).
 */
const A4_W = 595.28;
const A4_H = 841.89;

function toJpeg(c: HTMLCanvasElement, quality: number): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) =>
    c.toBlob(
      (b) => (b ? b.arrayBuffer().then((ab) => resolve(new Uint8Array(ab)), reject) : reject(new Error('JPEG fehlgeschlagen'))),
      'image/jpeg',
      quality,
    ),
  );
}

export async function canvasesToPdf(pages: HTMLCanvasElement[], title: string, quality = 0.9): Promise<Blob> {
  const enc = new TextEncoder();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const offsets: number[] = [];
  let pos = 0;
  const push = (x: string | Uint8Array<ArrayBuffer>) => {
    const b = typeof x === 'string' ? enc.encode(x) : x;
    parts.push(b);
    pos += b.length;
  };
  const obj = (n: number, body: () => void) => {
    offsets[n] = pos;
    push(`${n} 0 obj\n`);
    body();
    push('\nendobj\n');
  };
  // PDF-Text als UTF-16BE mit BOM (für Umlaute im Titel)
  const pdfString = (s: string) => {
    let hex = 'FEFF';
    for (const ch of s) {
      const cp = ch.codePointAt(0)!;
      if (cp > 0xffff) {
        const v = cp - 0x10000;
        hex += (0xd800 + (v >> 10)).toString(16).padStart(4, '0') + (0xdc00 + (v & 0x3ff)).toString(16).padStart(4, '0');
      } else hex += cp.toString(16).padStart(4, '0');
    }
    return `<${hex.toUpperCase()}>`;
  };

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = pages.length;
  // 1 Katalog, 2 Seitenbaum, 3 Info, dann je Seite: Seite, Inhalt, Bild
  const pageObj = (i: number) => 4 + i * 3;
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] >>`));
  obj(3, () => push(`<< /Title ${pdfString(title)} /Producer (Toernclip) >>`));
  for (let i = 0; i < n; i++) {
    const c = pages[i];
    const jpg = await toJpeg(c, quality);
    const po = pageObj(i);
    // Querformat, wenn die Seite breiter als hoch ist
    const [pw, ph] = c.width > c.height ? [A4_H, A4_W] : [A4_W, A4_H];
    obj(po, () =>
      push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im${i} ${po + 2} 0 R >> >> /Contents ${po + 1} 0 R >>`,
      ),
    );
    const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im${i} Do Q`;
    obj(po + 1, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    obj(po + 2, () => {
      push(
        `<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`,
      );
      push(jpg);
      push('\nendstream');
    });
  }
  const total = 4 + n * 3;
  const xref = pos;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) x += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  push(x);
  push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
