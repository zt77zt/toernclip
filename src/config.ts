/** Feste Videoparameter (Projektvorgabe: 9:16, 1080x1920). */
export const VIDEO = {
  width: 1080,
  height: 1920,
  fps: 30,
  /** So lange wird ein Foto gezeigt. Clips laufen in voller Länge, eine Obergrenze gibt es nicht. */
  photoSec: 3,
  /** Mit Lied des Tages: so lange steht ein Foto, je nachdem, wann der betonte Schlag kommt. */
  photoBeatSec: { min: 3, max: 5 },
  /** Ziel-Bitrate in bit/s. 8 Mbit/s ergibt etwa 1 MB pro Sekunde Video. */
  bitrate: 8_000_000,
  /** Abstand der Keyframes in Sekunden. */
  keyFrameIntervalSec: 2,
} as const;

/** Längste Kante, auf die Fotos beim Laden verkleinert werden (spart Speicher auf dem Handy). */
export const MAX_PHOTO_EDGE = 2400;

export const MAX_ITEMS = 10;

/**
 * Ab diesem Seitenverhältnis (Breite/Höhe) wird eine Aufnahme nicht mehr auf 9:16 beschnitten,
 * sondern vollständig auf unscharfem Hintergrund gezeigt. 9:16 = 0,5625, 3:4 = 0,75.
 */
export const FILL_MAX_ASPECT = 0.8;
