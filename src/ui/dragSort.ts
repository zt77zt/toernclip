/**
 * Einträge einer Liste mit dem Finger am Griff verschieben. Die Liste selbst bleibt beim Ziehen
 * unverändert (nur verschoben gezeichnet), erst beim Loslassen kommt onMove.
 */
const EDGE = 110;
const MAX_SCROLL = 14;

export function dragSort(list: HTMLElement, handle: string, onMove: (from: number, to: number) => void, onActive: (active: boolean) => void): void {
  list.addEventListener('pointerdown', (e) => {
    const grip = (e.target as HTMLElement).closest<HTMLButtonElement>(handle);
    const li = grip?.closest<HTMLElement>('li');
    if (!grip || !li || grip.disabled || !e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    const rows = [...list.children] as HTMLElement[];
    const from = rows.indexOf(li);
    // Lage im Dokument, damit Scrollen beim Ziehen nichts verschiebt
    const box = rows.map((r) => {
      const b = r.getBoundingClientRect();
      return { top: b.top + window.scrollY, height: b.height };
    });
    const gap = rows.length > 1 ? box[1].top - box[0].top - box[0].height : 0;
    const step = box[from].height + gap;
    const startY = e.clientY + window.scrollY;
    const last = box[box.length - 1];
    const minDy = box[0].top - box[from].top;
    const maxDy = last.top + last.height - box[from].top - box[from].height;
    let y = e.clientY;
    let to = from;
    let raf = 0;

    const draw = () => {
      const dy = Math.max(minDy, Math.min(maxDy, y + window.scrollY - startY));
      const top = box[from].top + dy;
      const bottom = top + box[from].height;
      to = from;
      for (let i = 0; i < from; i++) if (top < box[i].top + box[i].height / 2) to = Math.min(to, i);
      for (let i = from + 1; i < rows.length; i++) if (bottom > box[i].top + box[i].height / 2) to = i;
      rows.forEach((r, i) => {
        const shift = i === from ? dy : i > from && i <= to ? -step : i < from && i >= to ? step : 0;
        r.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const tick = () => {
      const over = y < EDGE ? y - EDGE : y > window.innerHeight - EDGE ? y - window.innerHeight + EDGE : 0;
      if (over) {
        window.scrollBy(0, (Math.max(-EDGE, Math.min(EDGE, over)) / EDGE) * MAX_SCROLL);
        draw();
      }
      raf = requestAnimationFrame(tick);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      y = ev.clientY;
      draw();
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      cancelAnimationFrame(raf);
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', end);
      grip.removeEventListener('pointercancel', end);
      list.classList.remove('sorting');
      li.classList.remove('dragging');
      for (const r of rows) r.style.transform = '';
      onActive(false);
      if (ev.type === 'pointerup' && to !== from) onMove(from, to);
    };
    grip.setPointerCapture(e.pointerId);
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
    list.classList.add('sorting');
    li.classList.add('dragging');
    onActive(true);
    raf = requestAnimationFrame(tick);
  });
}
