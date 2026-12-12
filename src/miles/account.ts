import type { DayFilm, Toern } from '../store/db';

/** Eine Zeile im Meilenkonto: ein Törn (nur die Tage im gewählten Jahr). */
export interface MilesRow {
  toernId: string;
  name: string;
  from: string;
  to: string;
  days: number;
  /** Tage mit GPX-Route (nur die zählen Meilen) */
  gpxDays: number;
  nm: number;
  hours: number;
  nightHours: number;
  yacht: string;
}

export interface MilesTotals {
  toerns: number;
  days: number;
  nm: number;
  hours: number;
  nightHours: number;
}

export function milesRows(list: { toern: Toern; days: DayFilm[] }[], year: number | null): MilesRow[] {
  const rows: MilesRow[] = [];
  for (const { toern, days } of list) {
    const ds = days.filter((d) => d.date && (year === null || d.date.startsWith(String(year)))).sort((a, b) => a.date.localeCompare(b.date));
    if (!ds.length) continue;
    const r: MilesRow = {
      toernId: toern.id,
      name: toern.name,
      from: ds[0].date,
      to: ds[ds.length - 1].date,
      days: ds.length,
      gpxDays: 0,
      nm: 0,
      hours: 0,
      nightHours: 0,
      yacht: [toern.yacht?.name, toern.yacht?.type].filter(Boolean).join(', '),
    };
    for (const d of ds) {
      if (d.route) r.gpxDays++;
      r.nm += d.route?.distanceNm ?? 0;
      r.hours += (d.route?.durationSec ?? 0) / 3600;
      r.nightHours += (d.route?.nightSec ?? 0) / 3600;
    }
    rows.push(r);
  }
  return rows.sort((a, b) => b.from.localeCompare(a.from));
}

export function milesTotals(rows: MilesRow[], carryNm = 0): MilesTotals {
  return rows.reduce(
    (s, r) => ({ toerns: s.toerns + 1, days: s.days + r.days, nm: s.nm + r.nm, hours: s.hours + r.hours, nightHours: s.nightHours + r.nightHours }),
    { toerns: 0, days: 0, nm: carryNm, hours: 0, nightHours: 0 },
  );
}

export function milesYears(list: { days: DayFilm[] }[]): number[] {
  const ys = new Set<number>();
  for (const c of list) for (const d of c.days) if (/^\d{4}/.test(d.date)) ys.add(Number(d.date.slice(0, 4)));
  return [...ys].sort((a, b) => b - a);
}

export const CARRY_KEY = 'toernclip.milesCarry';
export function loadCarry(): number {
  const v = Number(localStorage.getItem(CARRY_KEY));
  return Number.isFinite(v) && v > 0 ? v : 0;
}
