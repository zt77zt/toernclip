/**
 * Unterschriftsfeld: mit dem Finger zeichnen oder ein Foto laden.
 * Gespeichert wird ein PNG mit durchsichtigem Hintergrund und dunkelblauer Tinte.
 */
const INK = '#14295c';

export class SignaturePad {
  private readonly ctx: CanvasRenderingContext2D;
  private drawing = false;
  private last: { x: number; y: number } | null = null;
  private empty = true;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    clearBtn: HTMLButtonElement,
    fileInput: HTMLInputElement,
    initial: string,
    private readonly onChange: (dataUrl: string) => void,
  ) {
    this.ctx = canvas.getContext('2d')!;
    if (initial) this.load(initial);
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      this.drawing = true;
      this.last = this.pos(e);
      this.dot(this.last);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.drawing || !this.last) return;
      const p = this.pos(e);
      const c = this.ctx;
      c.strokeStyle = INK;
      c.lineWidth = 7;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(this.last.x, this.last.y);
      c.lineTo(p.x, p.y);
      c.stroke();
      this.last = p;
      this.empty = false;
    });
    const end = () => {
      if (!this.drawing) return;
      this.drawing = false;
      this.last = null;
      this.save();
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    clearBtn.addEventListener('click', () => {
      this.ctx.clearRect(0, 0, canvas.width, canvas.height);
      this.empty = true;
      this.onChange('');
    });
    fileInput.addEventListener('change', async () => {
      const f = fileInput.files?.[0];
      fileInput.value = '';
      if (f) await this.fromPhoto(f);
    });
  }

  private pos(e: PointerEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * this.canvas.width, y: ((e.clientY - r.top) / r.height) * this.canvas.height };
  }

  private dot(p: { x: number; y: number }): void {
    this.ctx.fillStyle = INK;
    this.ctx.beginPath();
    this.ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    this.ctx.fill();
    this.empty = false;
  }

  private save(): void {
    this.onChange(this.empty ? '' : this.canvas.toDataURL('image/png'));
  }

  private load(dataUrl: string): void {
    const img = new Image();
    img.onload = () => {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.drawImage(img, 0, 0, this.canvas.width, this.canvas.height);
      this.empty = false;
    };
    img.src = dataUrl;
  }

  /** Foto der Unterschrift: Papier wird durchsichtig, dunkle Striche werden zu Tinte. */
  private async fromPhoto(file: File): Promise<void> {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const { width: W, height: H } = this.canvas;
    const s = Math.min(W / bmp.width, H / bmp.height);
    const w = bmp.width * s;
    const h = bmp.height * s;
    const tmp = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const t = tmp.getContext('2d', { willReadFrequently: true })!;
    t.fillStyle = '#fff';
    t.fillRect(0, 0, W, H);
    t.drawImage(bmp, (W - w) / 2, (H - h) / 2, w, h);
    bmp.close();
    const img = t.getImageData(0, 0, W, H);
    const d = img.data;
    // Helligkeit -> Deckkraft, mit Schwelle aus dem hellsten Bereich (Papier)
    let paper = 0;
    for (let i = 0; i < d.length; i += 4) paper = Math.max(paper, 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]);
    const hi = paper * 0.82;
    const lo = paper * 0.45;
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
      const a = l >= hi ? 0 : l <= lo ? 255 : Math.round(((hi - l) / (hi - lo)) * 255);
      d[i] = 0x14;
      d[i + 1] = 0x29;
      d[i + 2] = 0x5c;
      d[i + 3] = a;
    }
    this.ctx.clearRect(0, 0, W, H);
    this.ctx.putImageData(img, 0, 0);
    this.empty = false;
    this.save();
  }
}
