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
}

export const DEFAULT_SKIPPER: SkipperSettings = {
  name: 'Tomek',
  email: 'zt@online.de',
  website: 'www.tomzimi.eu',
  paypalMe: 'tomzimi',
  thanksUrl: 'https://zt77zt.github.io/toernclip/danke/',
  contactInDayFilms: false,
  thanksInToernFilm: true,
};

const KEY = 'toernclip.skipper';

export function loadSkipper(): SkipperSettings {
  try {
    return { ...DEFAULT_SKIPPER, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SkipperSettings>) };
  } catch {
    return { ...DEFAULT_SKIPPER };
  }
}

export function saveSkipper(s: SkipperSettings): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}

/** "zt@online.de · www.tomzimi.eu" */
export function contactLine(s: SkipperSettings): string {
  return [s.email.trim(), s.website.trim()].filter(Boolean).join(' · ');
}

/** Text für die Teilen-Nachricht des Gesamtfilms. */
export function toernShareText(s: SkipperSettings, toernName: string): string {
  const lines = [`${toernName} – unser Törnfilm ⛵`];
  if (s.thanksInToernFilm && s.thanksUrl.trim()) {
    lines.push('', `Danke für den Törn! Wer dem Skipper ein Dankeschön geben mag: ${s.thanksUrl.trim()}`);
  }
  return lines.join('\n');
}
