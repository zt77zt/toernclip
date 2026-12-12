/**
 * Crew-Briefing als PDF (vor dem Törn): Kopf mit Törn, Yacht, Skipper und Crew,
 * danach die Abschnitte der KI als Stichpunkte und die Packliste zum Abhaken.
 * Volle Namen stehen nur hier im PDF auf dem Handy, an die KI gehen nur Vornamen.
 */
import type { Briefing } from '../ai/toernTexts';
import type { Lang } from '../i18n';
import { functionName, type CrewFunction, type Yacht } from './certificate';
import { f, GOLD, GREY, LINE, M, NAVY, page, PH, PW, wrap } from './logbook';
import { canvasesToPdf } from './pdf';

export interface BriefingData {
  lang: Lang;
  briefing: Briefing;
  toernName: string;
  yacht: Yacht | null;
  skipper: string;
  crew: { name: string; fn: CrewFunction }[];
  fileBase: string;
}

const T = {
  de: { head: 'Crew-Briefing', yacht: 'Yacht', skipper: 'Skipper', crew: 'Crew', packing: 'Packliste', page: 'Seite', foot: 'Erstellt mit Törnclip.' },
  pl: { head: 'Odprawa załogi', yacht: 'Jacht', skipper: 'Skipper', crew: 'Załoga', packing: 'Lista rzeczy', page: 'Strona', foot: 'Utworzono w Törnclip.' },
  en: { head: 'Crew briefing', yacht: 'Yacht', skipper: 'Skipper', crew: 'Crew', packing: 'Packing list', page: 'Page', foot: 'Made with Törnclip.' },
};

const BOTTOM = PH - 170;

export async function makeBriefing(d: BriefingData): Promise<File> {
  const t = T[d.lang];
  const b = d.briefing;
  const pages: HTMLCanvasElement[] = [];
  let [c, ctx] = page();
  pages.push(c);
  let y = M;
  const W = PW - 2 * M;

  const newPage = () => {
    [c, ctx] = page();
    pages.push(c);
    y = M;
  };
  /** Platz für h Pixel sicherstellen, sonst neue Seite */
  const need = (h: number) => {
    if (y + h > BOTTOM) newPage();
  };
  const para = (text: string, size: number, color: string, weight = 400, gap = 14, x = M, w = W) => {
    ctx.font = f(weight, size);
    ctx.fillStyle = color;
    for (const line of wrap(ctx, text, w)) {
      need(size * 1.4);
      ctx.font = f(weight, size);
      ctx.fillStyle = color;
      ctx.fillText(line, x, y);
      y += size * 1.4;
    }
    y += gap;
  };

  // Kopf
  ctx.fillStyle = GOLD;
  ctx.font = f(700, 40);
  ctx.fillText(`🧭 ${t.head}`, M, y);
  y += 70;
  para(b.title || d.toernName, 76, NAVY, 800, 10);
  if (b.title && b.title !== d.toernName) para(d.toernName, 36, GREY, 500, 18);
  const yacht = [d.yacht?.name, d.yacht?.type, d.yacht?.length].filter(Boolean).join(' · ');
  if (yacht) para(`${t.yacht}: ${yacht}`, 34, NAVY, 400, 4);
  para(`${t.skipper}: ${d.skipper}`, 34, NAVY, 400, 4);
  if (d.crew.length) para(`${t.crew}: ${d.crew.map((m) => `${m.name} (${functionName(d.lang, m.fn)})`).join(', ')}`, 34, NAVY, 400, 4);
  y += 20;
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(M, y);
  ctx.lineTo(PW - M, y);
  ctx.stroke();
  y += 40;

  para(b.intro, 38, NAVY, 400, 30);

  // Abschnitte
  for (const s of b.sections) {
    need(60 + 60);
    ctx.fillStyle = GOLD;
    ctx.fillRect(M, y + 8, 10, 44);
    para(s.heading, 44, NAVY, 800, 8, M + 30, W - 30);
    for (const item of s.bullets) {
      ctx.font = f(400, 34);
      const lines = wrap(ctx, item, W - 70);
      need(lines.length * 48);
      ctx.fillStyle = GOLD;
      ctx.beginPath();
      ctx.arc(M + 40, y + 20, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = NAVY;
      ctx.font = f(400, 34);
      for (const line of lines) {
        ctx.fillText(line, M + 70, y);
        y += 48;
      }
      y += 6;
    }
    y += 26;
  }

  // Packliste in zwei Spalten zum Abhaken
  if (b.packing.length) {
    // passt die ganze Liste auf eine neue Seite, dann nicht zerteilen
    const full = 76 + Math.ceil(b.packing.length / 2) * 56;
    if (y + full > BOTTOM && full < BOTTOM - M) newPage();
    else need(60 + 4 * 56);
    ctx.fillStyle = GOLD;
    ctx.fillRect(M, y + 8, 10, 44);
    para(`🎒 ${t.packing}`, 44, NAVY, 800, 16, M + 30, W - 30);
    const colW = (W - 40) / 2;
    const rows = Math.ceil(b.packing.length / 2);
    let i = 0;
    while (i < b.packing.length) {
      const fit = Math.max(1, Math.floor((BOTTOM - y) / 56));
      const take = Math.min(b.packing.length - i, fit * 2, rows * 2);
      const half = Math.ceil(take / 2);
      for (let k = 0; k < take; k++) {
        const col = k < half ? 0 : 1;
        const row = k < half ? k : k - half;
        const x = M + col * (colW + 40);
        const yy = y + row * 56;
        ctx.strokeStyle = NAVY;
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 6, yy + 6, 30, 30);
        ctx.fillStyle = NAVY;
        ctx.font = f(400, 32);
        ctx.fillText(b.packing[i + k], x + 56, yy + 2, colW - 60);
      }
      y += half * 56 + 20;
      i += take;
      if (i < b.packing.length) newPage();
    }
    y += 20;
  }

  if (b.closing) para(b.closing, 38, NAVY, 600, 10);

  // Fußzeilen
  pages.forEach((p, n) => {
    const x = p.getContext('2d')!;
    x.strokeStyle = LINE;
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(M, PH - 120);
    x.lineTo(PW - M, PH - 120);
    x.stroke();
    x.font = f(400, 26);
    x.fillStyle = GREY;
    x.textAlign = 'left';
    x.fillText(`${d.toernName} · ${t.foot}`, M, PH - 100, PW - 2 * M - 220);
    x.textAlign = 'right';
    x.fillText(`${t.page} ${n + 1}/${pages.length}`, PW - M, PH - 100);
    x.textAlign = 'left';
  });

  const blob = await canvasesToPdf(pages, `${t.head} – ${d.toernName}`, 0.88);
  return new File([blob], `${d.fileBase}.pdf`, { type: 'application/pdf' });
}
