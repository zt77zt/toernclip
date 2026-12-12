import { fade, flash, pageTurn, polaroid, slideLeft, slideUp, tiles, zoom } from './classic';
import { binoculars, compass, dive, lighthouse, porthole, sail, spray, wave } from './maritime';
import type { TransitionDef } from './types';
import { cube, drop, flag, sand, shatter, whirlpool } from './wow';

export type { TransitionDef, TransitionFn } from './types';

/**
 * Alle Übergänge. Neuer Übergang: Funktion in classic.ts oder maritime.ts schreiben und hier eintragen,
 * danach bei Bedarf in STYLES einem Stil zuordnen.
 */
export const TRANSITIONS: TransitionDef[] = [
  fade,
  slideLeft,
  slideUp,
  zoom,
  pageTurn,
  polaroid,
  tiles,
  flash,
  wave,
  sail,
  porthole,
  binoculars,
  lighthouse,
  compass,
  spray,
  dive,
  shatter,
  cube,
  whirlpool,
  drop,
  flag,
  sand,
];

const byId = new Map(TRANSITIONS.map((t) => [t.id, t]));

export function getTransition(id: string): TransitionDef {
  return byId.get(id) ?? fade;
}

export type StyleId = 'mix' | 'ruhig' | 'maritim' | 'dynamisch';

export interface StyleDef {
  id: StyleId;
  name: string;
  /** Übergänge mit Gewicht (höher = häufiger). */
  pool: Record<string, number>;
  /** Faktor auf die Standarddauer. */
  speed: number;
}

export const STYLES: StyleDef[] = [
  { id: 'mix', name: 'Gemischt', pool: Object.fromEntries(TRANSITIONS.map((t) => [t.id, 1])), speed: 1 },
  { id: 'ruhig', name: 'Ruhig', pool: { fade: 3, zoom: 1, wave: 1, lighthouse: 1, dive: 1, 'page-turn': 1, polaroid: 1 }, speed: 1.2 },
  { id: 'maritim', name: 'Maritim', pool: { wave: 2, sail: 2, porthole: 2, binoculars: 2, lighthouse: 2, compass: 2, spray: 2, dive: 2, fade: 1, whirlpool: 1, drop: 2, flag: 1 }, speed: 1 },
  { id: 'dynamisch', name: 'Dynamisch', pool: { 'slide-left': 2, 'slide-up': 2, zoom: 2, sail: 1, porthole: 1, compass: 1, spray: 1, flash: 2, tiles: 1, shatter: 1, cube: 2, sand: 1 }, speed: 0.75 },
];

export function getStyle(id: string): StyleDef {
  return STYLES.find((s) => s.id === id) ?? STYLES[0];
}

export function transitionSeconds(id: string, style: StyleId): number {
  return getTransition(id).duration * getStyle(style).speed;
}
