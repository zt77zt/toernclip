import { clamp01, easeInOutCubic, smooth } from './easing';
import type { TransitionDef } from './types';

/** Zeichnet ein Bild um die Mitte skaliert. */
function drawScaled(ctx: CanvasRenderingContext2D, img: CanvasImageSource, s: number, w: number, h: number): void {
  const sw = w * s;
  const sh = h * s;
  ctx.drawImage(img, (w - sw) / 2, (h - sh) / 2, sw, sh);
}

export const fade: TransitionDef = {
  id: 'fade',
  name: 'Überblenden',
  category: 'klassisch',
  duration: 0.8,
  fn(ctx, a, b, p, w, h) {
    ctx.drawImage(a, 0, 0, w, h);
    ctx.globalAlpha = smooth(p);
    ctx.drawImage(b, 0, 0, w, h);
    ctx.globalAlpha = 1;
  },
};

export const slideLeft: TransitionDef = {
  id: 'slide-left',
  name: 'Schieben ←',
  category: 'klassisch',
  duration: 0.7,
  fn(ctx, a, b, p, w, h) {
    const x = easeInOutCubic(p) * w;
    ctx.drawImage(a, -x, 0, w, h);
    ctx.drawImage(b, w - x, 0, w, h);
  },
};

export const slideUp: TransitionDef = {
  id: 'slide-up',
  name: 'Schieben ↑',
  category: 'klassisch',
  duration: 0.7,
  fn(ctx, a, b, p, w, h) {
    const y = easeInOutCubic(p) * h;
    ctx.drawImage(a, 0, -y, w, h);
    ctx.drawImage(b, 0, h - y, w, h);
  },
};

export const zoom: TransitionDef = {
  id: 'zoom',
  name: 'Zoom',
  category: 'klassisch',
  duration: 0.8,
  fn(ctx, a, b, p, w, h) {
    const e = easeInOutCubic(p);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    drawScaled(ctx, a, 1 + 0.35 * e, w, h);
    ctx.globalAlpha = smooth(p * 1.25 - 0.1);
    drawScaled(ctx, b, 1.35 - 0.35 * e, w, h);
    ctx.globalAlpha = 1;
  },
};

/**
 * Umblättern: Bild A wird wie eine Albumseite von der rechten unteren Ecke umgeblättert.
 * Die umgeschlagene Rückseite ist hell wie Papier, darunter liegt Bild B.
 */
export const pageTurn: TransitionDef = {
  id: 'page-turn',
  name: 'Umblättern',
  category: 'klassisch',
  duration: 1.2,
  fn(ctx, a, b, p, w, h) {
    const e = easeInOutCubic(p);
    if (e <= 0.001) {
      ctx.drawImage(a, 0, 0, w, h);
      return;
    }
    ctx.drawImage(b, 0, 0, w, h);
    if (e >= 0.999) return;
    // Ecke C wandert entlang D; die Knickkante ist die Mittelsenkrechte zwischen C und der neuen Eckposition.
    const Cx = w;
    const Cy = h;
    const Dx = -w;
    const Dy = -0.3 * h;
    const dd = Dx * Dx + Dy * Dy;
    const tEnd = (-2 * (Cx * Dx + Cy * Dy)) / dd + 0.06; // so weit, dass auch die linke obere Ecke frei ist
    const t = e * tEnd;
    const Mx = Cx + (t * Dx) / 2;
    const My = Cy + (t * Dy) / 2;
    const len = Math.sqrt(dd);
    const nx = -Dx / len; // Normale zeigt zur Ecke C (umgeblätterte Seite)
    const ny = -Dy / len;
    const ux = -ny;
    const uy = nx;
    const L = 4 * (w + h);
    const halfPlane = (side: 1 | -1) => {
      const path = new Path2D();
      path.moveTo(Mx + ux * L, My + uy * L);
      path.lineTo(Mx - ux * L, My - uy * L);
      path.lineTo(Mx - ux * L + side * nx * L, My - uy * L + side * ny * L);
      path.lineTo(Mx + ux * L + side * nx * L, My + uy * L + side * ny * L);
      path.closePath();
      return path;
    };
    const keep = halfPlane(-1); // Teil der Seite, der noch liegt
    const lifted = halfPlane(1);

    // Schatten der Seite auf Bild B
    ctx.save();
    ctx.clip(lifted);
    const sh = ctx.createLinearGradient(Mx, My, Mx + nx * 140, My + ny * 140);
    sh.addColorStop(0, 'rgba(0, 0, 0, 0.45)');
    sh.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = sh;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // liegender Teil von A
    ctx.save();
    ctx.clip(keep);
    ctx.drawImage(a, 0, 0, w, h);
    ctx.restore();

    // umgeschlagene Rückseite: Spiegelung des angehobenen Teils an der Knickkante
    const md = Mx * nx + My * ny;
    ctx.save();
    ctx.clip(keep);
    ctx.transform(1 - 2 * nx * nx, -2 * nx * ny, -2 * nx * ny, 1 - 2 * ny * ny, 2 * md * nx, 2 * md * ny);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    ctx.clip(lifted);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
    ctx.shadowBlur = 30;
    ctx.fillStyle = '#f2ede2';
    ctx.fillRect(0, 0, w, h);
    ctx.shadowColor = 'transparent';
    ctx.globalAlpha = 0.12; // Bild scheint leicht durchs Papier
    ctx.drawImage(a, 0, 0, w, h);
    ctx.globalAlpha = 1;
    // Wölbung: zur Knickkante hin heller
    const g = ctx.createLinearGradient(Mx, My, Mx + nx * 260, My + ny * 260);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.5)');
    g.addColorStop(0.4, 'rgba(255, 255, 255, 0)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
    ctx.fillStyle = g;
    ctx.fillRect(-w, -h, 3 * w, 3 * h);
    ctx.restore();
  },
};

/**
 * Polaroid: Bild B fällt als Sofortbild mit weißem Rand leicht gedreht ins Bild,
 * „entwickelt“ sich dabei und wächst dann auf volle Größe.
 */
export const polaroid: TransitionDef = {
  id: 'polaroid',
  name: 'Polaroid',
  category: 'klassisch',
  duration: 1.6,
  fn(ctx, a, b, p, w, h) {
    const drop = clamp01(p / 0.45);
    const grow = easeInOutCubic((p - 0.55) / 0.45);
    // A tritt etwas zurück und wird dunkler
    const back = smooth(p / 0.4);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1 - 0.35 * back;
    drawScaled(ctx, a, 1 + 0.04 * back, w, h);
    ctx.globalAlpha = 1;

    // Fallen mit kleinem Nachfedern
    const c1 = 1.70158;
    const c3 = c1 + 1;
    const outBack = drop <= 0 ? 0 : 1 + c3 * Math.pow(drop - 1, 3) + c1 * Math.pow(drop - 1, 2);
    const s = 0.5 + 0.5 * grow; // Größe des Bildes im Rahmen
    const cy = -h * 0.55 + outBack * (h * 0.5 + h * 0.55);
    const rot = (-0.14 + 0.05 * outBack) * (1 - grow);
    const iw = w * s;
    const ih = h * s;
    const side = 36 * s;
    const bottom = 150 * s;

    ctx.save();
    ctx.translate(w / 2, cy + (h / 2 - cy) * grow);
    ctx.rotate(rot);
    // Rahmen mit Schatten
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 16;
    ctx.fillStyle = '#fbfaf6';
    ctx.fillRect(-iw / 2 - side, -ih / 2 - side, iw + 2 * side, ih + side + bottom);
    ctx.shadowColor = 'transparent';
    ctx.drawImage(b, -iw / 2, -ih / 2, iw, ih);
    // entwickeln: anfangs blass
    const dev = 1 - smooth((p - 0.1) / 0.5);
    if (dev > 0) {
      ctx.fillStyle = `rgba(235, 238, 225, ${0.8 * dev})`;
      ctx.fillRect(-iw / 2, -ih / 2, iw, ih);
    }
    ctx.restore();
  },
};

/**
 * Kacheln: das Bild teilt sich in Kacheln, die sich nacheinander (von links oben nach rechts unten)
 * wie Karten umdrehen und Bild B zeigen.
 */
export const tiles: TransitionDef = {
  id: 'tiles',
  name: 'Kacheln',
  category: 'klassisch',
  duration: 1.3,
  fn(ctx, a, b, p, w, h) {
    const cols = 4;
    const rows = 7;
    const tw = w / cols;
    const th = h / rows;
    const flip = 0.4;
    ctx.fillStyle = '#0b1d2e';
    ctx.fillRect(0, 0, w, h);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const delay = ((c + r) / (cols + rows - 2)) * (1 - flip);
        const k = smooth((p - delay) / flip);
        const sx = Math.abs(Math.cos(Math.PI * k));
        const img = k < 0.5 ? a : b;
        const x = c * tw;
        const y = r * th;
        const dw = tw * sx;
        const gap = 3 * Math.sin(Math.PI * k); // kleine Fuge während des Drehens
        if (dw < 0.5) continue;
        ctx.drawImage(img, x, y, tw, th, x + (tw - dw) / 2, y + gap, dw, th - 2 * gap);
        const shade = 0.45 * (1 - sx);
        if (shade > 0.01) {
          ctx.fillStyle = `rgba(0, 0, 0, ${shade})`;
          ctx.fillRect(x + (tw - dw) / 2, y + gap, dw, th - 2 * gap);
        }
      }
    }
  },
};

/**
 * Kamerablitz: kurzer weißer Blitz wie beim Auslösen, danach steht Bild B da.
 */
export const flash: TransitionDef = {
  id: 'flash',
  name: 'Kamerablitz',
  category: 'klassisch',
  duration: 0.6,
  fn(ctx, a, b, p, w, h) {
    const peak = 0.3;
    if (p < peak) {
      drawScaled(ctx, a, 1 + 0.02 * (p / peak), w, h);
    } else {
      drawScaled(ctx, b, 1.04 - 0.04 * smooth((p - peak) / (1 - peak)), w, h);
    }
    const f = p < peak ? Math.pow(p / peak, 2) : Math.exp(-((p - peak) / (1 - peak)) * 5) * (1 - smooth((p - 0.9) / 0.1));
    if (f > 0.002) {
      ctx.fillStyle = `rgba(255, 255, 255, ${f})`;
      ctx.fillRect(0, 0, w, h);
    }
  },
};

// ---------------------------------------------------------------- Zoom-Slide

let zsBg: CanvasRenderingContext2D | null = null;
/** Kleine Fläche für den unscharfen Hintergrund (Bild klein zeichnen und groß aufziehen = billige Unschärfe). */
function zsBackground(w: number, h: number): CanvasRenderingContext2D {
  const bw = Math.max(8, Math.round(w / 24));
  const bh = Math.max(8, Math.round(h / 24));
  if (!zsBg || zsBg.canvas.width !== bw || zsBg.canvas.height !== bh) {
    zsBg = Object.assign(document.createElement('canvas'), { width: bw, height: bh }).getContext('2d')!;
  }
  return zsBg;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Karte mit abgerundeten Ecken; r = 0 zeichnet das Bild ohne Rahmen. */
function card(ctx: CanvasRenderingContext2D, img: CanvasImageSource, x: number, y: number, cw: number, ch: number, r: number): void {
  if (r < 0.5) {
    ctx.drawImage(img, x, y, cw, ch);
    return;
  }
  ctx.save();
  roundRectPath(ctx, x, y, cw, ch, r);
  ctx.clip();
  ctx.drawImage(img, x, y, cw, ch);
  ctx.restore();
}

/**
 * Zoom-Slide: Bild A zieht sich zur Karte zusammen, die Karten gleiten mit Bewegungsunschärfe nach links,
 * Bild B zoomt wieder auf volle Größe. Dahinter ein unscharfer, abgedunkelter Hintergrund aus beiden Bildern.
 */
export const zoomSlide: TransitionDef = {
  id: 'zoom-slide',
  name: 'Zoom-Slide',
  category: 'klassisch',
  duration: 1.2,
  fn(ctx, a, b, p, w, h) {
    // Verkleinern 0..0,3, Gleiten 0,18..0,82, Vergrößern 0,7..1 (überlappend, damit es fließt)
    const shrink = smooth(p / 0.3) * (1 - smooth((p - 0.7) / 0.3));
    const s = 1 - 0.2 * shrink;
    const t = clamp01((p - 0.18) / 0.64);
    const e = easeInOutCubic(t);
    // Geschwindigkeit (Ableitung von easeInOutCubic), für die Bewegungsunschärfe
    const v = t > 0 && t < 1 ? (t < 0.5 ? 12 * t * t : 3 * Math.pow(-2 * t + 2, 2)) / 3 : 0;

    const cw = w * s;
    const ch = h * s;
    const gap = w * 0.05;
    const pitch = cw + gap;
    const y = (h - ch) / 2;
    const ax = (w - cw) / 2 - e * pitch;
    const bx = ax + pitch;
    const r = 44 * shrink;

    // Hintergrund: unscharf, dunkel, wandert mit
    const g = zsBackground(w, h);
    g.globalAlpha = 1;
    g.drawImage(a, 0, 0, g.canvas.width, g.canvas.height);
    g.globalAlpha = e;
    g.drawImage(b, 0, 0, g.canvas.width, g.canvas.height);
    g.globalAlpha = 1;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(g.canvas, -w * 0.05, -h * 0.05, w * 1.1, h * 1.1);
    ctx.fillStyle = `rgba(0, 0, 0, ${0.5 * shrink})`;
    ctx.fillRect(0, 0, w, h);

    // Schatten unter den Karten
    if (shrink > 0.01) {
      ctx.save();
      ctx.shadowColor = `rgba(0, 0, 0, ${0.55 * shrink})`;
      ctx.shadowBlur = 50;
      ctx.shadowOffsetY = 18;
      ctx.fillStyle = '#000';
      for (const x of [ax, bx]) {
        if (x + cw < 0 || x > w) continue;
        roundRectPath(ctx, x, y, cw, ch, r);
        ctx.fill();
      }
      ctx.restore();
    }

    // Bewegungsunschärfe: abgeschwächte Kopien hinter der Bewegungsrichtung
    const blur = v * pitch * 0.045;
    if (blur > 1) {
      const n = 4;
      for (let k = n; k >= 1; k--) {
        ctx.globalAlpha = 0.22;
        const off = (k / n) * blur;
        if (ax + off < w) card(ctx, a, ax + off, y, cw, ch, r);
        if (bx + off < w) card(ctx, b, bx + off, y, cw, ch, r);
      }
      ctx.globalAlpha = 1;
    }
    if (ax + cw > 0) card(ctx, a, ax, y, cw, ch, r);
    if (bx < w) card(ctx, b, bx, y, cw, ch, r);
  },
};
