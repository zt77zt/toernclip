import { buildRoute, formatDurationHm, formatNm, parseGpx, type GpxDay, type RouteData } from '../route/gpx';
import { formatDateDe } from '../render/cards';

const KEY = 'toernclip.route';

/** GPX laden, Tag wählen, Vorschau. Die gewählte Route bleibt auf dem Gerät gespeichert. */
export class RoutePanel {
  private days: GpxDay[] = [];
  private route: RouteData | null = null;
  private fileName = '';

  constructor(
    private readonly els: {
      input: HTMLInputElement;
      /** großer Knopf „GPX-Datei laden“, nur ohne Route sichtbar */
      pick: HTMLElement;
      box: HTMLElement;
      preview: HTMLCanvasElement;
      summary: HTMLElement;
      daySelect: HTMLSelectElement;
      dateBtn: HTMLButtonElement;
      removeBtn: HTMLButtonElement;
      error: HTMLElement;
      status: HTMLElement;
    },
    private readonly getDate: () => string,
    private readonly setDate: (iso: string) => void,
    private readonly onChange: () => void,
    /** Wird nach dem Laden eines GPX-Tages aufgerufen (nicht beim Wiederherstellen). */
    private readonly onRouteLoaded: (route: RouteData) => void = () => {},
  ) {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { route: RouteData; fileName: string };
        this.route = saved.route;
        this.fileName = saved.fileName;
      }
    } catch {
      this.route = null;
    }
    els.input.addEventListener('change', () => {
      const f = els.input.files?.[0];
      els.input.value = '';
      if (f) void this.load(f);
    });
    els.daySelect.addEventListener('change', () => this.useDay(els.daySelect.value));
    els.dateBtn.addEventListener('click', () => this.route && this.setDate(this.route.date));
    els.removeBtn.addEventListener('click', () => this.clear());
    this.render();
  }

  /** Route entfernen (✕ oder „Neuer Tag“). */
  clear(): void {
    this.days = [];
    this.route = null;
    this.fileName = '';
    localStorage.removeItem(KEY);
    this.els.error.hidden = true;
    this.render();
    this.onChange();
  }

  getRoute(): RouteData | null {
    return this.route && this.route.points.length >= 2 ? this.route : null;
  }

  setDisabled(b: boolean): void {
    this.els.input.disabled = b;
    this.els.daySelect.disabled = b;
    this.els.dateBtn.disabled = b;
    this.els.removeBtn.disabled = b;
  }

  /** Nach Datumswechsel von Hand: passenden Tag aus der geladenen Datei nehmen, falls vorhanden. */
  dateChanged(): void {
    const d = this.getDate();
    if (this.days.some((x) => x.date === d) && this.route?.date !== d) this.useDay(d);
    else this.render();
  }

  async load(file: File): Promise<void> {
    this.els.error.hidden = true;
    this.els.status.hidden = false;
    this.els.status.textContent = 'GPX wird gelesen …';
    try {
      const text = await file.text();
      // kurz Luft lassen, damit der Hinweis erscheint
      await new Promise((r) => setTimeout(r, 0));
      this.days = parseGpx(text);
      this.fileName = file.name;
      const d = this.getDate();
      const match = this.days.find((x) => x.date === d);
      const pick = match ?? this.days.reduce((a, b) => (b.points.length > a.points.length ? b : a));
      this.useDay(pick.date);
    } catch (err) {
      this.els.error.textContent = err instanceof Error ? err.message : String(err);
      this.els.error.hidden = false;
    } finally {
      this.els.status.hidden = true;
    }
  }

  private useDay(date: string): void {
    const day = this.days.find((x) => x.date === date);
    if (!day) return;
    this.route = buildRoute(day);
    try {
      localStorage.setItem(KEY, JSON.stringify({ route: this.route, fileName: this.fileName }));
    } catch {
      /* Speicher voll: Route gilt nur bis zum Schließen */
    }
    // Datum kommt aus der GPX-Datei (Tomeks Wunsch): GPX steht oben, die Angaben folgen daraus.
    if (this.route.date && this.route.date !== this.getDate()) this.setDate(this.route.date);
    this.render();
    this.onChange();
    this.onRouteLoaded(this.route);
  }

  private render(): void {
    const { box, summary, daySelect, dateBtn, preview } = this.els;
    const r = this.route;
    box.hidden = !r;
    this.els.pick.hidden = !!r;
    if (!r) return;

    const parts = [formatNm(r.distanceNm)];
    if (r.durationSec) parts.push(formatDurationHm(r.durationSec));
    summary.textContent = `${r.date ? formatDateDe(r.date) : 'ohne Datum'} · ${parts.join(' · ')}`;

    // Tagesauswahl nur, wenn die Datei mehrere Tage enthält (und noch geladen ist)
    daySelect.hidden = this.days.length < 2;
    if (!daySelect.hidden) {
      daySelect.replaceChildren(
        ...this.days.map((d) => {
          const o = document.createElement('option');
          o.value = d.date;
          o.textContent = d.date ? formatDateDe(d.date) : 'ohne Datum';
          return o;
        }),
      );
      daySelect.value = r.date;
    }
    dateBtn.hidden = !r.date || r.date === this.getDate();
    if (!dateBtn.hidden) dateBtn.textContent = `Datum übernehmen (${formatDateDe(r.date)})`;

    // kleine Vorschau
    const ctx = preview.getContext('2d')!;
    const w = preview.width;
    const h = preview.height;
    ctx.fillStyle = '#0b1f33';
    ctx.fillRect(0, 0, w, h);
    const lons = r.points.map((p) => p[0]);
    const lats = r.points.map((p) => p[1]);
    const kx = Math.cos((((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI) / 180);
    const minX = Math.min(...lons) * kx, maxX = Math.max(...lons) * kx;
    const minY = Math.min(...lats), maxY = Math.max(...lats);
    const s = Math.min((w - 16) / (maxX - minX || 1e-6), (h - 16) / (maxY - minY || 1e-6));
    const ox = (w - (maxX - minX) * s) / 2;
    const oy = (h - (maxY - minY) * s) / 2;
    ctx.strokeStyle = '#ffb547';
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    r.points.forEach(([lon, lat], i) => {
      const x = ox + (lon * kx - minX) * s;
      const y = oy + (maxY - lat) * s;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.stroke();
  }
}
