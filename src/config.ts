/** Feste Videoparameter (Projektvorgabe: 9:16, 1080x1920, ca. 30 s, ohne Ton). */
export const VIDEO = {
  width: 1080,
  height: 1920,
  fps: 30,
  /** Maximale Gesamtlänge in Sekunden. */
  durationSec: 30,
  /** Höchstens so lange wird ein Foto gezeigt; bei wenigen Fotos wird das Video kürzer. */
  maxPhotoSec: 3,
  /** Ziel-Bitrate in bit/s. 8 Mbit/s ergibt bei 30 s etwa 30 MB. */
  bitrate: 8_000_000,
  /** Abstand der Keyframes in Sekunden. */
  keyFrameIntervalSec: 2,
} as const;

/** Längste Kante, auf die Fotos beim Laden verkleinert werden (spart Speicher auf dem Handy). */
export const MAX_PHOTO_EDGE = 2400;

export const MAX_ITEMS = 10;
