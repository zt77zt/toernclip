/** Angaben des Skippers für Abspann, Dankeseite und Kontakthinweis. Auf dem Gerät änderbar. */
export interface SkipperSettings {
  name: string;
  email: string;
  website: string;
  /** paypal.me-Name, z. B. "tomzimi" */
  paypalMe: string;
  /** Adresse der Dankeseite, auf die der QR-Code im Abspann zeigt. */
  thanksUrl: string;
  /** Kleiner Kontakthinweis auf dem Schlussbild der Tagesfilme. */
  contactInDayFilms: boolean;
  /** Dankeschön-Abspann im Gesamtfilm. */
  thanksInToernFilm: boolean;
  /** Vollständiger Name für den Meilennachweis. */
  fullName: string;
  /** Höchste Lizenz für den Meilennachweis, z. B. "SHS". */
  licence: string;
  /** Nummer der Lizenz (optional). */
  licenceNo: string;
  /** Hinterlegte Unterschrift als PNG-Data-URL (nur auf dem Gerät). */
  signature: string;
  /** Eigene Packliste fürs Crew-Briefing, ein Eintrag pro Zeile */
  packList: string;
  /** Eigene Bordregeln und Sicherheitspunkte, ein Eintrag pro Zeile */
  boardRules: string;
  /** KI darf Packliste und Bordregeln ergänzen */
  briefingAiExtras: boolean;
}

export const DEFAULT_SKIPPER: SkipperSettings = {
  name: 'Tomek',
  email: 'zt@online.de',
  website: 'www.tomzimi.eu',
  paypalMe: 'tomzimi',
  thanksUrl: 'https://zt77zt.github.io/toernclip/danke/',
  contactInDayFilms: false,
  thanksInToernFilm: true,
  fullName: 'Tomasz Ziemiakowski',
  licence: 'SHS',
  licenceNo: 'SHS-013266-E',
  signature: '',
  packList: '',
  boardRules: '',
  briefingAiExtras: true,
};

const KEY = 'toernclip.skipper';

export function loadSkipper(): SkipperSettings {
  try {
    const s = { ...DEFAULT_SKIPPER, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SkipperSettings>) };
    // leere Felder für den Meilennachweis mit Tomeks Angaben füllen
    if (!s.fullName.trim()) s.fullName = DEFAULT_SKIPPER.fullName;
    if (!s.licenceNo.trim()) s.licenceNo = DEFAULT_SKIPPER.licenceNo;
    return s;
  } catch {
    return { ...DEFAULT_SKIPPER };
  }
}

export function saveSkipper(s: SkipperSettings): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}

/** Zeilen einer Liste, ohne Leerzeilen und Aufzählungszeichen */
export function listLines(text: string): string[] {
  return text
    .split(/\n+/)
    .map((l) => l.replace(/^\s*([-•*☐]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 60);
}

/** "zt@online.de · www.tomzimi.eu" */
export function contactLine(s: SkipperSettings): string {
  return [s.email.trim(), s.website.trim()].filter(Boolean).join(' · ');
}
