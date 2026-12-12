import { canvasesToPdf } from '../certificate/pdf';
import { f, GOLD, GREY, LINE, M, NAVY, page, PH, PW } from '../certificate/logbook';
import { loadImage } from '../certificate/certificate';
import type { Lang } from '../i18n';
import type { SkipperSettings } from '../skipper';
import type { MilesRow, MilesTotals } from './account';

const T = {
  de: {
    title: 'Meilenkonto', sub: 'Übersicht aller Törns', skipper: 'Skipper', licence: 'Lizenz', year: 'Jahr', all: 'alle Jahre',
    cols: ['Törn', 'Zeitraum', 'Tage', 'Seemeilen', 'Unterwegs', 'Nachts'], total: 'Summe', carry: 'Übertrag aus früheren Törns',
    nm: 'sm', note: 'Seemeilen und Zeiten aus den GPX-Aufzeichnungen der einzelnen Tage. Tage ohne GPX zählen als Tag, aber ohne Meilen.',
    foot: 'Erstellt mit Törnclip', placeDate: 'Ort, Datum', signature: 'Unterschrift Skipper', page: 'Seite', noGpx: 'ohne GPX',
  },
  pl: {
    title: 'Konto mil', sub: 'Zestawienie wszystkich rejsów', skipper: 'Skipper', licence: 'Patent', year: 'Rok', all: 'wszystkie lata',
    cols: ['Rejs', 'Okres', 'Dni', 'Mile morskie', 'W rejsie', 'W nocy'], total: 'Razem', carry: 'Przeniesienie z wcześniejszych rejsów',
    nm: 'Mm', note: 'Mile i czasy z zapisów GPX poszczególnych dni. Dni bez GPX liczą się jako dzień, ale bez mil.',
    foot: 'Utworzono w Törnclip', placeDate: 'Miejsce, data', signature: 'Podpis skippera', page: 'Strona', noGpx: 'bez GPX',
  },
  en: {
    title: 'Mileage log', sub: 'Summary of all trips', skipper: 'Skipper', licence: 'Licence', year: 'Year', all: 'all years',
    cols: ['Trip', 'Period', 'Days', 'Nautical miles', 'Under way', 'At night'], total: 'Total', carry: 'Carried over from earlier trips',
    nm: 'nm', note: 'Miles and times from the GPX tracks of each day. Days without GPX count as a day, but without miles.',
    foot: 'Created with Törnclip', placeDate: 'Place, date', signature: "Skipper's signature", page: 'Page', noGpx: 'no GPX',
  },
};
const LOCALE: Record<Lang, string> = { de: 'de-DE', pl: 'pl-PL', en: 'en-GB' };

export interface MilesPdfData {
  lang: Lang;
  year: number | null;
  rows: MilesRow[];
  totals: MilesTotals;
  carryNm: number;
  skipper: SkipperSettings;
  place: string;
  fileBase: string;
}

export async function makeMilesPdf(d: MilesPdfData): Promise<File> {
  const t = T[d.lang];
  const loc = LOCALE[d.lang];
  const num = (n: number) => n.toLocaleString(loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const dateFmt = new Intl.DateTimeFormat(loc, { day: '2-digit', month: '2-digit', year: 'numeric' });
  const iso = (s: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return m ? dateFmt.format(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : s;
  };
  const h = (x: number) => (x > 0 ? `${Math.round(x)} h` : '–');
  const sig = d.skipper.signature ? await loadImage(d.skipper.signature) : null;

  const colW = [420, 360, 100, 200, 160, 154];
  const colX = colW.map((_, i) => M + colW.slice(0, i).reduce((a, b) => a + b, 0));
  const rowH = 64;
  const first = 760;
  const sigTop = PH - 520;
  // Zeilen pro Seite: erste Seite ab „first“, Folgeseiten ab 260; die letzte braucht Platz für Summe und Unterschrift
  const lines: (MilesRow | 'carry')[] = [...d.rows, ...(d.carryNm > 0 ? (['carry'] as const) : [])];
  const pagesRows: (MilesRow | 'carry')[][] = [];
  let rest = lines.slice();
  let top = first;
  while (true) {
    const lastCap = Math.floor((sigTop - 160 - top - 70) / rowH);
    if (rest.length <= lastCap) {
      pagesRows.push(rest);
      break;
    }
    const cap = Math.floor((PH - 200 - top - 70) / rowH);
    pagesRows.push(rest.slice(0, cap));
    rest = rest.slice(cap);
    top = 260;
  }

  const canvases: HTMLCanvasElement[] = [];
  pagesRows.forEach((rows, pi) => {
    const [c, ctx] = page();
    let y: number;
    if (pi === 0) {
      ctx.fillStyle = NAVY;
      ctx.fillRect(0, 0, PW, 16);
      ctx.fillStyle = GOLD;
      ctx.font = f(700, 30);
      ctx.fillText(t.sub.toUpperCase(), M, 120);
      ctx.fillStyle = NAVY;
      ctx.font = f(800, 84);
      ctx.fillText(`${t.title} ${d.year ?? ''}`.trim(), M, 165);
      ctx.font = f(500, 34);
      ctx.fillStyle = '#1d2733';
      const sk = d.skipper;
      const lic = [sk.licence.trim(), sk.licenceNo.trim()].filter(Boolean);
      const licText = lic.length === 2 && lic[1].toUpperCase().startsWith(lic[0].toUpperCase()) ? lic[1] : lic.join(' ');
      ctx.fillText(`${t.skipper}: ${sk.fullName.trim() || sk.name.trim()}`, M, 290);
      if (licText) ctx.fillText(`${t.licence}: ${licText}`, M, 340);
      ctx.fillStyle = GREY;
      ctx.fillText(`${t.year}: ${d.year ?? t.all}`, M, licText ? 390 : 340);
      // große Zahlen
      const boxes: [string, string][] = [
        [t.cols[3], `${num(d.totals.nm)} ${t.nm}`],
        [t.cols[2], String(d.totals.days)],
        [t.cols[4], h(d.totals.hours)],
        [t.cols[5], h(d.totals.nightHours)],
      ];
      const gap = 24;
      const bw = (PW - 2 * M - gap * 3) / 4;
      boxes.forEach(([label, value], i) => {
        const x = M + i * (bw + gap);
        ctx.fillStyle = '#f2f5f8';
        ctx.beginPath();
        ctx.roundRect(x, 480, bw, 170, 18);
        ctx.fill();
        ctx.fillStyle = GREY;
        ctx.font = f(500, 28);
        ctx.fillText(label, x + 24, 504, bw - 48);
        ctx.fillStyle = NAVY;
        ctx.font = f(800, 56);
        ctx.fillText(value, x + 24, 552, bw - 48);
      });
      y = first;
    } else {
      ctx.fillStyle = NAVY;
      ctx.font = f(700, 44);
      ctx.fillText(`${t.title} ${d.year ?? ''}`.trim(), M, 150);
      y = 260;
    }
    // Kopf
    ctx.fillStyle = NAVY;
    ctx.fillRect(M, y, PW - 2 * M, 60);
    ctx.fillStyle = '#fff';
    ctx.font = f(700, 26);
    t.cols.forEach((col, i) => {
      ctx.textAlign = i >= 2 ? 'right' : 'left';
      ctx.fillText(col, i >= 2 ? colX[i] + colW[i] - 16 : colX[i] + 16, y + 17, colW[i] - 24);
    });
    y += 70;
    for (const [k, r] of rows.entries()) {
      if (k % 2) {
        ctx.fillStyle = '#f5f7fa';
        ctx.fillRect(M, y - 8, PW - 2 * M, rowH);
      }
      ctx.fillStyle = '#1d2733';
      ctx.font = f(500, 28);
      const cells =
        r === 'carry'
          ? [t.carry, '', '', `${num(d.carryNm)}`, '', '']
          : [
              r.name,
              r.from === r.to ? iso(r.from) : `${iso(r.from)} – ${iso(r.to)}`,
              String(r.days),
              r.gpxDays ? num(r.nm) : t.noGpx,
              h(r.hours),
              h(r.nightHours),
            ];
      cells.forEach((cell, i) => {
        ctx.textAlign = i >= 2 ? 'right' : 'left';
        if (r === 'carry') ctx.font = f(500, 28, true);
        ctx.fillText(cell, i >= 2 ? colX[i] + colW[i] - 16 : colX[i] + 16, y + 10, r === 'carry' && i === 0 ? colW[0] + colW[1] - 24 : colW[i] - 24);
      });
      y += rowH;
    }
    ctx.textAlign = 'left';
    if (pi === pagesRows.length - 1) {
      ctx.strokeStyle = NAVY;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(M, y);
      ctx.lineTo(PW - M, y);
      ctx.stroke();
      y += 16;
      ctx.font = f(800, 30);
      ctx.fillStyle = NAVY;
      const sums = [t.total, '', String(d.totals.days), num(d.totals.nm), h(d.totals.hours), h(d.totals.nightHours)];
      sums.forEach((cell, i) => {
        ctx.textAlign = i >= 2 ? 'right' : 'left';
        ctx.fillText(cell, i >= 2 ? colX[i] + colW[i] - 16 : colX[i] + 16, y);
      });
      ctx.textAlign = 'left';
      y += 80;
      ctx.font = f(400, 26, true);
      ctx.fillStyle = GREY;
      ctx.fillText(t.note, M, y, PW - 2 * M);
      // Unterschrift
      const lineY = sigTop + 190;
      const half = (PW - 2 * M - 80) / 2;
      ctx.font = f(500, 32);
      ctx.fillStyle = '#1d2733';
      ctx.fillText([d.place.trim(), dateFmt.format(new Date())].filter(Boolean).join(', '), M, lineY - 50, half);
      const sx = M + half + 80;
      if (sig) {
        const sh = 170;
        const sw = Math.min(half, (sig.width / sig.height) * sh);
        ctx.drawImage(sig, sx + (half - sw) / 2, lineY - sh + 20, sw, sh);
      }
      ctx.strokeStyle = '#1d2733';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(M, lineY);
      ctx.lineTo(M + half, lineY);
      ctx.moveTo(sx, lineY);
      ctx.lineTo(sx + half, lineY);
      ctx.stroke();
      ctx.font = f(500, 24);
      ctx.fillStyle = GREY;
      ctx.fillText(t.placeDate, M, lineY + 16);
      ctx.fillText(t.signature, sx, lineY + 16);
    }
    // Fuß
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(M, PH - 130);
    ctx.lineTo(PW - M, PH - 130);
    ctx.stroke();
    ctx.font = f(400, 24);
    ctx.fillStyle = GREY;
    ctx.fillText(t.foot, M, PH - 105);
    ctx.textAlign = 'right';
    ctx.fillText(`${t.page} ${pi + 1}/${pagesRows.length}`, PW - M, PH - 105);
    ctx.textAlign = 'left';
    canvases.push(c);
  });
  const blob = await canvasesToPdf(canvases, `${t.title}${d.year ? ' ' + d.year : ''}`, 0.9);
  return new File([blob], `${d.fileBase}.pdf`, { type: 'application/pdf' });
}
