import { z } from 'zod';
import { ask, type ImagePart } from './haiku';
import { TITLE_EFFECTS, TITLE_LEVELS, TITLE_MOODS, type TitleStyle } from '../render/titleLook';

const Schema = z.object({
  photo: z.number().int(),
  mood: z.enum(TITLE_MOODS.map((m) => m.id) as [string, ...string[]]),
  effect: z.enum(TITLE_EFFECTS.map((m) => m.id) as [string, ...string[]]),
  level: z.enum(TITLE_LEVELS.map((m) => m.id) as [string, ...string[]]),
  reason: z.string(),
});

export interface TitleSuggestion {
  /** 0 = ohne Foto, sonst Nummer des Bildes (ab 1) */
  photo: number;
  style: TitleStyle;
  reason: string;
}

/**
 * Optional: Haiku schlägt Titelbild, Stimmung und Effekt vor. Die Werte werden gegen die
 * erlaubten Knöpfe geprüft; alles bleibt danach von Hand änderbar.
 */
export async function suggestTitle(o: { images: ImagePart[]; info: string; toernId: string | null }): Promise<{ s: TitleSuggestion; costUsd: number }> {
  const content: (string | ImagePart)[] = [
    `Angaben: ${o.info || '(keine)'}`,
    'Stimmungen: natural = Natürlich (Farben unverändert), morning = Morgenblau (kühl, klar), turquoise = Türkis (Mittelmeer, Buchten), sunset = Sonnenuntergang (warm, Abendlicht), storm = Sturmgrau (entsättigt, rau).',
    'Effekte: none = keiner, sparkle = Glitzern auf dem Wasser (Sonne), gulls = Möwen am Himmel, rain = Regen. Stärke: light, medium, strong.',
  ];
  o.images.forEach((img, k) => content.push(`Bild ${k + 1}:`, img));
  const { data, costUsd } = await ask({
    system:
      'Du richtest das Titelbild eines kurzen Erinnerungsfilms von einem Segeltag ein (Hochformat 9:16, Text im unteren Drittel). ' +
      'Wähle das eindrucksvollste Bild als Titelbild (photo = Nummer ab 1, 0 nur wenn kein Bild taugt), dazu die passende Stimmung und einen dezenten Effekt, der zum Bild passt ' +
      '(Glitzern nur bei Sonne auf dem Wasser, Regen nur bei schlechtem Wetter, sonst lieber none oder gulls). ' +
      'reason: ein kurzer deutscher Satz (höchstens 20 Wörter), warum.',
    content,
    schema: Schema,
    maxTokens: 600,
    toernId: o.toernId,
  });
  const n = o.images.length;
  const photo = Number.isInteger(data.photo) && data.photo >= 0 && data.photo <= n ? data.photo : 1;
  return {
    s: {
      photo: n === 0 ? 0 : photo,
      style: { mood: data.mood as TitleStyle['mood'], effect: data.effect as TitleStyle['effect'], level: data.level as TitleStyle['level'] },
      reason: data.reason.trim(),
    },
    costUsd,
  };
}
