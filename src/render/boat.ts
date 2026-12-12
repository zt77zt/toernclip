/**
 * Kleines Boot auf der Routenkarte: Segelboot (Einrumpfer) oder Katamaran,
 * von oben (dreht mit dem Kurs) oder von der Seite (schaut nach links oder rechts).
 */
export type BoatKind = 'mono' | 'cat';
export type BoatView = 'top' | 'side';

const HULL = '#ffffff';
const DECK = '#e9eef3';
const LINE = '#0b1f33';
const SAIL = '#fdfbf4';
const ACCENT = '#ffb547';

/** Heckwelle: zwei auslaufende Linien und etwas Schaum am Heck (in Boots-Einheiten, Heck bei x). */
function wake(ctx: CanvasRenderingContext2D, x: number, halfW: number, u: number): void {
  for (const side of [-1, 1]) {
    const g = ctx.createLinearGradient(x, 0, x - 70, 0);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.7)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 2.6 / u;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, side * halfW);
    ctx.quadraticCurveTo(x - 30, side * (halfW + 6), x - 70, side * (halfW + 22));
    ctx.stroke();
  }
  const f = ctx.createRadialGradient(x - 2, 0, 0, x - 2, 0, halfW * 1.1);
  f.addColorStop(0, 'rgba(255, 255, 255, 0.3)');
  f.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = f;
  ctx.beginPath();
  ctx.ellipse(x - 6, 0, halfW * 1.2, halfW * 0.9, 0, 0, Math.PI * 2);
  ctx.fill();
}

function hullGradient(ctx: CanvasRenderingContext2D, y0: number, y1: number): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.55, '#f4f7fa');
  g.addColorStop(1, '#cfd9e2');
  return g;
}

/** Großsegel von oben: gebauchte Fläche vom Mast zum Baumende, mit leichtem Schatten. */
function mainsail(ctx: CanvasRenderingContext2D, mx: number, ex: number, ey: number, belly: number, u: number): void {
  const sail = new Path2D();
  sail.moveTo(mx, 0);
  sail.quadraticCurveTo((mx + ex) / 2, ey + belly, ex, ey);
  sail.quadraticCurveTo((mx + ex) / 2, ey * 0.55, mx, 0);
  sail.closePath();
  const g = ctx.createLinearGradient(mx, 0, ex, ey);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(1, '#e6ebf0');
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = g;
  ctx.fill(sail);
  ctx.restore();
  // Baum
  ctx.strokeStyle = 'rgba(30, 40, 52, 0.8)';
  ctx.lineWidth = 1.6 / u;
  ctx.beginPath();
  ctx.moveTo(mx, 0);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  // Mast
  ctx.fillStyle = '#26323f';
  ctx.beginPath();
  ctx.arc(mx, 0, 2.6, 0, Math.PI * 2);
  ctx.fill();
}

/** Draufsicht. angle: Kurs in Bildkoordinaten (0 = nach rechts). L: Länge in px. */
export function drawBoatTop(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, kind: BoatKind, L = 124): void {
  const u = L / 100; // gezeichnet in Einheiten: Boot 100 lang, Bug bei +50
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(u, u);
  ctx.lineJoin = 'round';
  const edge = 'rgba(20, 35, 50, 0.55)';
  if (kind === 'mono') {
    const hull = new Path2D();
    hull.moveTo(50, 0);
    hull.bezierCurveTo(36, -14.5, 6, -17.5, -44, -13.5);
    hull.quadraticCurveTo(-48, 0, -44, 13.5);
    hull.bezierCurveTo(6, 17.5, 36, 14.5, 50, 0);
    hull.closePath();
    wake(ctx, -46, 12, u);
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = hullGradient(ctx, -17, 17);
    ctx.fill(hull);
    ctx.restore();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1.4 / u;
    ctx.stroke(hull);
    // Teakdeck innerhalb der Reling
    ctx.save();
    ctx.translate(-1.5, 0);
    ctx.scale(0.86, 0.8);
    const teak = ctx.createLinearGradient(0, -15, 0, 15);
    teak.addColorStop(0, '#d8b583');
    teak.addColorStop(1, '#b88d58');
    ctx.fillStyle = teak;
    ctx.fill(hull);
    ctx.restore();
    // Decksplanken andeuten
    ctx.strokeStyle = 'rgba(120, 85, 45, 0.35)';
    ctx.lineWidth = 0.8 / u;
    for (const py of [-6, 0, 6]) {
      ctx.beginPath();
      ctx.moveTo(-38, py);
      ctx.lineTo(36 - Math.abs(py) * 1.6, py);
      ctx.stroke();
    }
    // Kajütaufbau mit Fenstern
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.3)';
    ctx.shadowBlur = 4;
    ctx.fillStyle = '#fbfcfd';
    ctx.beginPath();
    ctx.roundRect(-16, -8.5, 34, 17, 7);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#2e4258';
    for (const wy of [-8.2, 6.6]) {
      ctx.beginPath();
      ctx.roundRect(-10, wy, 18, 1.6, 0.8);
      ctx.fill();
    }
    // Cockpit
    ctx.fillStyle = '#9c7444';
    ctx.beginPath();
    ctx.roundRect(-40, -7, 21, 14, 4);
    ctx.fill();
    ctx.fillStyle = '#26323f';
    ctx.beginPath();
    ctx.arc(-36, 0, 2.6, 0, Math.PI * 2); // Steuerrad
    ctx.fill();
    // Vorsegel und Großsegel nach Lee
    const jib = new Path2D();
    jib.moveTo(45, 0);
    jib.quadraticCurveTo(30, 9, 14, 5);
    jib.lineTo(12, 0);
    jib.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.3)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 2;
    ctx.fill(jib);
    ctx.restore();
    mainsail(ctx, 12, -38, 14, 9, u);
  } else {
    // Katamaran: zwei schlanke Rümpfe, Netz vorn, Brückendeck mit Salon
    const c = 19;
    const hullAt = (cy: number) => {
      const p = new Path2D();
      p.moveTo(50, cy);
      p.bezierCurveTo(38, cy - 7.5, 0, cy - 8, -46, cy - 6.5);
      p.quadraticCurveTo(-49, cy, -46, cy + 6.5);
      p.bezierCurveTo(0, cy + 8, 38, cy + 7.5, 50, cy);
      p.closePath();
      return p;
    };
    const hulls = [hullAt(-c), hullAt(c)];
    wake(ctx, -47, c + 2, u);
    // Netz
    ctx.fillStyle = 'rgba(25, 45, 65, 0.55)';
    ctx.fillRect(14, -c, 26, 2 * c);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 0.7 / u;
    ctx.beginPath();
    for (let gx = 17; gx < 40; gx += 4) {
      ctx.moveTo(gx, -c);
      ctx.lineTo(gx, c);
    }
    for (let gy = -c + 3; gy < c; gy += 4) {
      ctx.moveTo(14, gy);
      ctx.lineTo(40, gy);
    }
    ctx.stroke();
    // Rümpfe und Brückendeck
    const deck = new Path2D();
    deck.moveTo(-44, -c);
    deck.lineTo(10, -c);
    deck.quadraticCurveTo(17, -c, 17, -c + 6);
    deck.lineTo(17, c - 6);
    deck.quadraticCurveTo(17, c, 10, c);
    deck.lineTo(-44, c);
    deck.closePath();
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 4;
    for (const h of hulls) {
      ctx.fillStyle = hullGradient(ctx, -c - 8, c + 8);
      ctx.fill(h);
    }
    ctx.fillStyle = hullGradient(ctx, -c, c);
    ctx.fill(deck);
    ctx.restore();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1.4 / u;
    for (const h of hulls) ctx.stroke(h);
    // Salon mit dunklem Fensterband vorn
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.3)';
    ctx.shadowBlur = 4;
    ctx.fillStyle = '#fbfcfd';
    ctx.beginPath();
    ctx.roundRect(-30, -13, 42, 26, 8);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#2e4258';
    ctx.beginPath();
    ctx.roundRect(5, -10.5, 4.5, 21, 2);
    ctx.fill();
    for (const wy of [-12.6, 11]) {
      ctx.beginPath();
      ctx.roundRect(-22, wy, 22, 1.6, 0.8);
      ctx.fill();
    }
    // Cockpit hinten (Teak)
    ctx.fillStyle = '#b88d58';
    ctx.beginPath();
    ctx.roundRect(-43, -13, 11, 26, 3);
    ctx.fill();
    mainsail(ctx, 12, -40, 15, 10, u);
  }
  ctx.restore();
}

/** Seitenansicht: Wasserlinie bei y, Boot schaut nach rechts (dir = 1) oder links (dir = -1). L: Länge in px. */
export function drawBoatSide(ctx: CanvasRenderingContext2D, x: number, y: number, dir: 1 | -1, kind: BoatKind, L = 112): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir, 1);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = LINE;
  const mastH = L * 1.05;
  if (kind === 'mono') {
    const hull = new Path2D();
    hull.moveTo(-L * 0.48, -L * 0.12);
    hull.lineTo(L * 0.52, -L * 0.14);
    hull.quadraticCurveTo(L * 0.3, L * 0.06, L * 0.15, L * 0.07);
    hull.lineTo(-L * 0.42, L * 0.05);
    hull.closePath();
    // Mast und Segel
    const mx = L * 0.08;
    const main = new Path2D();
    main.moveTo(mx - 2, -L * 0.16);
    main.lineTo(mx - 2, -mastH);
    main.quadraticCurveTo(-L * 0.1, -L * 0.55, -L * 0.42, -L * 0.2);
    main.closePath();
    const jib = new Path2D();
    jib.moveTo(mx + 3, -mastH * 0.9);
    jib.quadraticCurveTo(L * 0.4, -L * 0.5, L * 0.5, -L * 0.18);
    jib.lineTo(mx + 3, -L * 0.2);
    jib.closePath();
    ctx.fillStyle = SAIL;
    ctx.fill(main);
    ctx.fill(jib);
    ctx.fillStyle = HULL;
    ctx.fill(hull);
    ctx.shadowColor = 'transparent';
    ctx.stroke(main);
    ctx.stroke(jib);
    ctx.stroke(hull);
    // Wasserpass
    ctx.strokeStyle = ACCENT;
    ctx.beginPath();
    ctx.moveTo(-L * 0.44, -L * 0.03);
    ctx.lineTo(L * 0.36, -L * 0.04);
    ctx.stroke();
  } else {
    // Katamaran: flacher Rumpf mit Aufbau, breites Segel
    const hull = new Path2D();
    hull.moveTo(-L * 0.5, -L * 0.16);
    hull.lineTo(L * 0.5, -L * 0.16);
    hull.lineTo(L * 0.44, L * 0.06);
    hull.lineTo(-L * 0.5, L * 0.06);
    hull.closePath();
    const cabin = new Path2D();
    cabin.moveTo(-L * 0.38, -L * 0.16);
    cabin.lineTo(-L * 0.32, -L * 0.3);
    cabin.lineTo(L * 0.12, -L * 0.3);
    cabin.lineTo(L * 0.24, -L * 0.16);
    cabin.closePath();
    const mx = L * 0.0;
    const main = new Path2D();
    main.moveTo(mx, -L * 0.32);
    main.lineTo(mx, -mastH);
    main.quadraticCurveTo(-L * 0.24, -L * 0.62, -L * 0.46, -L * 0.36);
    main.closePath();
    const jib = new Path2D();
    jib.moveTo(mx + 4, -mastH * 0.88);
    jib.quadraticCurveTo(L * 0.36, -L * 0.55, L * 0.46, -L * 0.2);
    jib.lineTo(mx + 4, -L * 0.32);
    jib.closePath();
    ctx.fillStyle = SAIL;
    ctx.fill(main);
    ctx.fill(jib);
    ctx.fillStyle = HULL;
    ctx.fill(hull);
    ctx.fillStyle = DECK;
    ctx.fill(cabin);
    ctx.shadowColor = 'transparent';
    ctx.stroke(main);
    ctx.stroke(jib);
    ctx.stroke(cabin);
    ctx.stroke(hull);
    // Fenster
    ctx.fillStyle = LINE;
    ctx.fillRect(-L * 0.26, -L * 0.25, L * 0.3, L * 0.05);
    ctx.strokeStyle = ACCENT;
    ctx.beginPath();
    ctx.moveTo(-L * 0.48, -L * 0.02);
    ctx.lineTo(L * 0.45, -L * 0.02);
    ctx.stroke();
  }
  ctx.restore();
}
