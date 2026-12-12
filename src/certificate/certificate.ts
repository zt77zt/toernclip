/**
 * Meilennachweis als PDF: eine A4-Seite (bei vielen Tagen mehrere), gezeichnet auf Canvas.
 * Sprache Deutsch, Polnisch oder Englisch. Alles offline.
 */
import type { Lang } from '../i18n';
import { FilmText } from '../i18n';
import type { RouteData } from '../route/gpx';
import { drawRouteCard, prepareRouteMap, type MapStyle } from '../render/routeCard';
import type { DayInfo } from '../render/cards';
import { VIDEO } from '../config';
import type { SkipperSettings } from '../skipper';
import { canvasesToPdf } from './pdf';
import type { BoatKind } from '../render/boat';

export type CrewFunction = 'crew' | 'coskipper' | 'watch' | 'navigator';
export const CREW_FUNCTIONS: CrewFunction[] = ['crew', 'coskipper', 'watch', 'navigator'];

export interface Yacht {
  name: string;
  type: string;
  length: string;
  flag: string;
  port: string;
}
export const EMPTY_YACHT: Yacht = { name: '', type: '', length: '', flag: '', port: '' };

export interface CertDay {
  date: string;
  from: string;
  to: string;
  nm: number | null;
  underwaySec: number | null;
  nightSec: number | null;
  route: RouteData | null;
}

export interface CertData {
  lang: Lang;
  crewName: string;
  fn: CrewFunction;
  toernName: string;
  days: CertDay[];
  yacht: Yacht;
  skipper: SkipperSettings;
  place: string;
  issued: Date;
  /** Gesamtroute der gewählten Tage (für die kleine Karte) */
  route: RouteData | null;
  dayEnds: number[];
  boat?: BoatKind;
  mapStyle?: MapStyle;
}

const T = {
  de: {
    title: 'Meilennachweis',
    intro1: 'Hiermit bestätige ich als verantwortlicher Skipper, dass',
    intro2: (fn: string) => `an dem unten beschriebenen Törn in der Funktion „${fn}“ an Bord war und dabei die aufgeführten Seemeilen zurückgelegt hat.`,
    fn: { crew: 'Crewmitglied', coskipper: 'Co-Skipper', watch: 'Wachführer', navigator: 'Navigator' },
    voyage: 'Törn',
    period: 'Zeitraum',
    yacht: 'Yacht',
    type: 'Typ',
    length: 'Länge',
    flag: 'Flagge',
    port: 'Heimathafen',
    cols: ['Datum', 'Von', 'Nach', 'sm', 'Std. unter Fahrt', 'davon Nacht'],
    total: 'Gesamt',
    summary: (nm: string, d: number, h: string, n: string) =>
      `Insgesamt ${nm} an ${d} ${d === 1 ? 'Tag' : 'Tagen'} an Bord, ${h} Std. unter Fahrt, davon ${n} Std. bei Nacht.`,
    placeDate: 'Ort, Datum',
    signature: 'Unterschrift Skipper',
    licence: 'Lizenz',
    no: 'Nr.',
    note: 'Seemeilen und Fahrzeiten aus GPS-Aufzeichnungen (GPX), gemessen entlang des Tracks. Nachtstunden: zwischen Sonnenuntergang und Sonnenaufgang.',
    page: (i: number, n: number) => `Seite ${i} von ${n}`,
    file: 'Meilennachweis',
  },
  pl: {
    title: 'Potwierdzenie przebytych mil morskich',
    intro1: 'Niniejszym potwierdzam jako odpowiedzialny skipper, że',
    intro2: (fn: string) => `brał(a) udział w opisanym poniżej rejsie w funkcji „${fn}” i przepłynął(-ęła) wymienione mile morskie.`,
    fn: { crew: 'Członek załogi', coskipper: 'Zastępca skippera', watch: 'Oficer wachtowy', navigator: 'Nawigator' },
    voyage: 'Rejs',
    period: 'Okres',
    yacht: 'Jacht',
    type: 'Typ',
    length: 'Długość',
    flag: 'Bandera',
    port: 'Port macierzysty',
    cols: ['Data', 'Z', 'Do', 'Mm', 'Godz. żeglugi', 'w tym nocą'],
    total: 'Razem',
    summary: (nm: string, d: number, h: string, n: string) =>
      `Razem ${nm}, ${d} ${d === 1 ? 'dzień' : 'dni'} na jachcie, ${h} godz. żeglugi, w tym ${n} godz. nocą.`,
    placeDate: 'Miejsce, data',
    signature: 'Podpis skippera',
    licence: 'Patent',
    no: 'nr',
    note: 'Mile i czas żeglugi według zapisu GPS (GPX), mierzone wzdłuż śladu. Godziny nocne: od zachodu do wschodu słońca.',
    page: (i: number, n: number) => `Strona ${i} z ${n}`,
    file: 'Potwierdzenie-mil',
  },
  en: {
    title: 'Sea Miles Certificate',
    intro1: 'I hereby confirm, as the responsible skipper, that',
    intro2: (fn: string) => `was on board during the voyage described below as ${fn} and sailed the sea miles listed.`,
    fn: { crew: 'crew member', coskipper: 'co-skipper', watch: 'watch leader', navigator: 'navigator' },
    voyage: 'Voyage',
    period: 'Period',
    yacht: 'Yacht',
    type: 'Type',
    length: 'Length',
    flag: 'Flag',
    port: 'Home port',
    cols: ['Date', 'From', 'To', 'nm', 'Hours under way', 'thereof night'],
    total: 'Total',
    summary: (nm: string, d: number, h: string, n: string) =>
      `In total ${nm} on ${d} ${d === 1 ? 'day' : 'days'} on board, ${h} hours under way, thereof ${n} hours at night.`,
    placeDate: 'Place, date',
    signature: "Skipper's signature",
    licence: 'Licence',
    no: 'no.',
    note: 'Sea miles and times from GPS recordings (GPX), measured along the track. Night hours: between sunset and sunrise.',
    page: (i: number, n: number) => `Page ${i} of ${n}`,
    file: 'Sea-miles-certificate',
  },
};

export function functionName(lang: Lang, fn: CrewFunction): string {
  return T[lang].fn[fn];
}

const LOCALE: Record<Lang, string> = { de: 'de-DE', pl: 'pl-PL', en: 'en-GB' };

// Seite: A4 bei 200 dpi
const PW = 1654;
const PH = 2339;
const M = 140;
const NAVY = '#0b2545';
const GOLD = '#c8962e';
const GREY = '#5b6b7b';
const LINE = '#c9d2db';
const FONT = 'system-ui, Roboto, "Segoe UI", sans-serif';
const f = (w: number, s: number, italic = false) => `${italic ? 'italic ' : ''}${w} ${s}px ${FONT}`;

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > maxW && line) {
      out.push(line);
      line = w;
    } else line = t;
  }
  if (line) out.push(line);
  return out;
}

function fitOne(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s + '…';
}

function hm(sec: number | null): string {
  if (sec === null) return '–';
  const m = Math.round(sec / 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

/** Kartenausschnitt der Gesamtroute (aus der Routenkarte des Films). */
async function mapImage(data: CertData): Promise<HTMLCanvasElement | null> {
  if (!data.route || data.route.points.length < 2) return null;
  const mapStyle = data.mapStyle ?? 'seekarte';
  await prepareRouteMap(data.route, mapStyle).catch(() => false);
  const c = Object.assign(document.createElement('canvas'), { width: VIDEO.width, height: VIDEO.height });
  const ctx = c.getContext('2d')!;
  const info: DayInfo = { date: '', start: '', dest: '', bay: '', dayText: '' };
  const first = data.days[0];
  const last = data.days[data.days.length - 1];
  drawRouteCard(
    ctx,
    data.route,
    info,
    99,
    { headline: '', startLabel: first?.from ?? '', endLabel: last?.to ?? '', statsSub: [], dayEnds: data.dayEnds, drawSec: 1, boat: data.boat ? { kind: data.boat, view: 'top' } : null, mapStyle },
    new FilmText({ primary: data.lang, second: null }),
  );
  const crop = Object.assign(document.createElement('canvas'), { width: 1000, height: 1180 });
  crop.getContext('2d')!.drawImage(c, 40, 280, 1000, 1180, 0, 0, 1000, 1180);
  return crop;
}

export async function makeCertificate(data: CertData): Promise<File> {
  const t = T[data.lang];
  const loc = LOCALE[data.lang];
  const ft = new FilmText({ primary: data.lang, second: null });
  const dateFmt = new Intl.DateTimeFormat(loc, { day: '2-digit', month: '2-digit', year: 'numeric' });
  const iso = (s: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return m ? dateFmt.format(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : s;
  };
  const num = (n: number) => n.toLocaleString(loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const days = data.days;
  const totalNm = days.reduce((n, d) => n + (d.nm ?? 0), 0);
  const totalUw = days.some((d) => d.underwaySec !== null) ? days.reduce((n, d) => n + (d.underwaySec ?? 0), 0) : null;
  const totalNight = days.some((d) => d.nightSec !== null) ? days.reduce((n, d) => n + (d.nightSec ?? 0), 0) : null;
  const map = await mapImage(data);
  const sig = data.skipper.signature ? await loadImage(data.skipper.signature) : null;
  const period = ft.dateRange(days[0]?.date ?? '', days[days.length - 1]?.date ?? '')[0] ?? '';

  // Tabellenspalten
  const colW = [220, 290, 290, 140, 230, 204];
  const colX = colW.map((_, i) => M + colW.slice(0, i).reduce((a, b) => a + b, 0));
  const rowH = 44;
  const headH = 60;
  const sigTop = PH - 500;
  const tableTop1 = 1020;

  // Seitenaufteilung: alles auf einer Seite, wenn es passt; sonst Tabelle fortsetzen
  const tailH = rowH + 20 + 90; // Summenzeile + Text
  const fitOnePage = Math.floor((sigTop + 20 - tableTop1 - headH - tailH) / rowH);
  const pages: CertDay[][] = [];
  if (days.length <= fitOnePage) pages.push(days);
  else {
    const firstCap = Math.floor((PH - 220 - tableTop1 - headH) / rowH);
    pages.push(days.slice(0, firstCap));
    let rest = days.slice(firstCap);
    const contCap = Math.floor((sigTop + 20 - 260 - headH - tailH) / rowH);
    while (rest.length > contCap) {
      const fullCap = Math.floor((PH - 220 - 260 - headH) / rowH);
      pages.push(rest.slice(0, fullCap));
      rest = rest.slice(fullCap);
    }
    // die letzte Seite soll mindestens eine Zeile vor der Summe haben
    if (rest.length === 0) rest = pages[pages.length - 1].splice(-1);
    pages.push(rest);
  }

  const canvases: HTMLCanvasElement[] = [];
  for (let pi = 0; pi < pages.length; pi++) {
    const c = Object.assign(document.createElement('canvas'), { width: PW, height: PH });
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, PW, PH);
    ctx.textBaseline = 'alphabetic';
    const isLast = pi === pages.length - 1;
    let y: number;

    if (pi === 0) {
      ctx.fillStyle = NAVY;
      ctx.font = f(800, data.lang === 'pl' ? 58 : 70);
      ctx.fillText(fitOne(ctx, t.title, PW - 2 * M), M, 240);
      ctx.fillStyle = GOLD;
      ctx.fillRect(M, 272, 220, 7);

      ctx.font = f(400, 34);
      ctx.fillStyle = '#1d2733';
      y = 350;
      for (const l of wrap(ctx, t.intro1, PW - 2 * M)) {
        ctx.fillText(l, M, y);
        y += 48;
      }
      ctx.font = f(800, 62);
      ctx.fillStyle = NAVY;
      ctx.fillText(fitOne(ctx, data.crewName, PW - 2 * M), M, y + 46);
      y += 110;
      ctx.font = f(400, 34);
      ctx.fillStyle = '#1d2733';
      for (const l of wrap(ctx, t.intro2(t.fn[data.fn]), PW - 2 * M)) {
        ctx.fillText(l, M, y);
        y += 48;
      }

      // Kasten mit Törn und Yacht, rechts die Karte
      const boxTop = 650;
      const mapW = map ? 400 : 0;
      const boxH = 330;
      const boxW = PW - 2 * M - (map ? mapW + 30 : 0);
      ctx.fillStyle = '#f3f6f9';
      ctx.beginPath();
      ctx.roundRect(M, boxTop, boxW, boxH, 18);
      ctx.fill();
      const rows: [string, string][] = [
        [t.voyage, data.toernName],
        [t.period, period],
        [t.yacht, data.yacht.name],
        [t.type, data.yacht.type],
        [t.length, data.yacht.length],
        [t.flag, data.yacht.flag],
        [t.port, data.yacht.port],
      ];
      rows.forEach(([k, v], i) => {
        const ry = boxTop + 56 + i * 42;
        ctx.font = f(500, 28);
        ctx.fillStyle = GREY;
        ctx.fillText(k, M + 30, ry);
        ctx.font = f(i < 3 ? 700 : 500, 30);
        ctx.fillStyle = '#1d2733';
        ctx.fillText(fitOne(ctx, v.trim() || '–', boxW - 330), M + 300, ry);
      });
      if (map) {
        const mx = PW - M - mapW;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(mx, boxTop, mapW, boxH, 18);
        ctx.clip();
        const s = Math.max(mapW / map.width, boxH / map.height);
        ctx.drawImage(map, mx + (mapW - map.width * s) / 2, boxTop + (boxH - map.height * s) / 2, map.width * s, map.height * s);
        ctx.restore();
        ctx.font = f(400, 16);
        ctx.fillStyle = GREY;
        ctx.textAlign = 'right';
        ctx.fillText(ft.t('map')[0], PW - M, boxTop + boxH + 24);
        ctx.textAlign = 'left';
      }
      y = tableTop1;
    } else {
      ctx.font = f(700, 34);
      ctx.fillStyle = NAVY;
      ctx.fillText(`${t.title} – ${data.crewName}`, M, 200);
      y = 260;
    }

    // Tabelle
    ctx.fillStyle = NAVY;
    ctx.fillRect(M, y, PW - 2 * M, headH);
    ctx.font = f(700, 23);
    ctx.fillStyle = '#ffffff';
    t.cols.forEach((h, i) => {
      const right = i >= 3;
      ctx.textAlign = right ? 'right' : 'left';
      ctx.fillText(fitOne(ctx, h, colW[i] - 24), right ? colX[i] + colW[i] - 14 : colX[i] + 14, y + 39);
    });
    y += headH;
    pages[pi].forEach((d, r) => {
      if (r % 2 === 1) {
        ctx.fillStyle = '#f3f6f9';
        ctx.fillRect(M, y, PW - 2 * M, rowH);
      }
      const cells = [iso(d.date), d.from || '–', d.to || '–', d.nm !== null ? num(d.nm) : '–', hm(d.underwaySec), hm(d.nightSec)];
      ctx.font = f(400, 26);
      ctx.fillStyle = '#1d2733';
      cells.forEach((v, i) => {
        const right = i >= 3;
        ctx.textAlign = right ? 'right' : 'left';
        ctx.fillText(fitOne(ctx, v, colW[i] - 24), right ? colX[i] + colW[i] - 14 : colX[i] + 14, y + 30);
      });
      y += rowH;
    });
    ctx.textAlign = 'left';

    if (isLast) {
      ctx.strokeStyle = NAVY;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(M, y);
      ctx.lineTo(PW - M, y);
      ctx.stroke();
      ctx.font = f(800, 28);
      ctx.fillStyle = NAVY;
      ctx.fillText(t.total, colX[0] + 14, y + 32);
      ctx.textAlign = 'right';
      ctx.fillText(num(totalNm), colX[3] + colW[3] - 14, y + 32);
      ctx.fillText(hm(totalUw), colX[4] + colW[4] - 14, y + 32);
      ctx.fillText(hm(totalNight), colX[5] + colW[5] - 14, y + 32);
      ctx.textAlign = 'left';
      y += rowH + 30;
      ctx.font = f(600, 30);
      ctx.fillStyle = '#1d2733';
      const sum = t.summary(ft.nm(totalNm), days.length, hm(totalUw), hm(totalNight));
      for (const l of wrap(ctx, sum, PW - 2 * M)) {
        ctx.fillText(l, M, y + 10);
        y += 44;
      }

      // Unterschriftsblock
      const lineY = sigTop + 190;
      const half = (PW - 2 * M - 80) / 2;
      ctx.font = f(500, 32);
      ctx.fillStyle = '#1d2733';
      ctx.fillText(fitOne(ctx, [data.place.trim(), dateFmt.format(data.issued)].filter(Boolean).join(', '), half), M, lineY - 18);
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
      ctx.fillText(t.placeDate, M, lineY + 36);
      ctx.fillText(t.signature, sx, lineY + 36);
      const sk = data.skipper;
      // „SHS-013266-E“ enthält die Lizenz schon, dann nur die Nummer zeigen
      const licNo = sk.licenceNo.trim();
      const licName = sk.licence.trim();
      const licText = licNo && licName && licNo.toUpperCase().startsWith(licName.toUpperCase()) ? licNo : [licName, licNo && `${t.no} ${licNo}`].filter(Boolean).join(' ');
      const lic = licText ? `${t.licence}: ${licText}` : '';
      ctx.font = f(700, 30);
      ctx.fillStyle = '#1d2733';
      ctx.fillText(fitOne(ctx, `${sk.fullName.trim() || sk.name.trim()} · Skipper`, half), sx, lineY + 84);
      ctx.font = f(400, 26);
      if (lic) ctx.fillText(fitOne(ctx, lic, half), sx, lineY + 122);
      const contact = [sk.email.trim(), sk.website.trim()].filter(Boolean).join(' · ');
      if (contact) ctx.fillText(fitOne(ctx, contact, half), sx, lineY + (lic ? 158 : 122));
    }

    // Fußzeile
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(M, PH - 130);
    ctx.lineTo(PW - M, PH - 130);
    ctx.stroke();
    ctx.font = f(400, 21);
    ctx.fillStyle = GREY;
    wrap(ctx, t.note, PW - 2 * M - (pages.length > 1 ? 240 : 0)).slice(0, 2).forEach((l, i) => ctx.fillText(l, M, PH - 92 + i * 30));
    if (pages.length > 1) {
      ctx.textAlign = 'right';
      ctx.fillText(t.page(pi + 1, pages.length), PW - M, PH - 92);
      ctx.textAlign = 'left';
    }
    canvases.push(c);
  }

  const pdf = await canvasesToPdf(canvases, `${t.title} – ${data.crewName}`);
  const safe = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return new File([pdf], `${t.file}-${safe(data.crewName) || 'Crew'}-${safe(data.toernName) || 'Toern'}.pdf`, { type: 'application/pdf' });
}

export function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
