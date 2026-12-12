/**
 * Optionaler KI-Helfer (Schritt 7) mit Claude Haiku 5.5.
 * Nur mit eigenem API-Schlüssel und Netz. Der Schlüssel bleibt im localStorage dieses Handys
 * und geht nur an api.anthropic.com. Das SDK wird erst beim ersten Aufruf geladen.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';

export const MODEL = 'claude-haiku-5-5';
/** Preise Haiku 5.5 in US-Dollar pro Token (Eingaben bis 100K Tokens). */
const PRICE_IN = 0.1 / 1e6;
const PRICE_OUT = 0.5 / 1e6;

export type Tone = 'locker' | 'poetisch' | 'knapp';
export const TONES: { id: Tone; label: string; prompt: string }[] = [
  { id: 'locker', label: '😄 Locker', prompt: 'locker, herzlich und ein bisschen humorvoll, wie unter Freunden an Bord' },
  { id: 'poetisch', label: '🌅 Poetisch', prompt: 'stimmungsvoll und bildhaft, aber nicht kitschig' },
  { id: 'knapp', label: '✂️ Knapp', prompt: 'kurz und sachlich, wie ein guter Logbucheintrag' },
];

export interface AiSettings {
  key: string;
  tone: Tone;
  /** Bisherige Kosten in US-Dollar, gesamt */
  spentUsd: number;
  /** Kosten pro Törn-Kennung */
  perToern: Record<string, number>;
}

const KEY = 'toernclip.ai';

export function loadAiSettings(): AiSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<AiSettings>;
    return {
      key: typeof s.key === 'string' ? s.key : '',
      tone: s.tone === 'poetisch' || s.tone === 'knapp' ? s.tone : 'locker',
      spentUsd: typeof s.spentUsd === 'number' ? s.spentUsd : 0,
      perToern: s.perToern && typeof s.perToern === 'object' ? s.perToern : {},
    };
  } catch {
    return { key: '', tone: 'locker', spentUsd: 0, perToern: {} };
  }
}

export function saveAiSettings(s: AiSettings): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}

export function aiAvailable(): boolean {
  return loadAiSettings().key.trim().length > 0;
}

/** „0,04 Cent“, „1,2 Cent“, „0,34 $“ */
export function formatCost(usd: number): string {
  if (usd < 1) {
    const cent = usd * 100;
    return `${cent.toLocaleString('de-DE', { maximumFractionDigits: cent < 0.1 ? 3 : cent < 1 ? 2 : 1 })} Cent`;
  }
  return `${usd.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
}

/** Fehler mit einer verständlichen deutschen Meldung */
export class AiError extends Error {}

let clientPromise: Promise<{ client: Anthropic; mod: typeof import('@anthropic-ai/sdk') }> | null = null;
let clientKey = '';

async function getClient(key: string) {
  if (!clientPromise || clientKey !== key) {
    clientKey = key;
    clientPromise = import('@anthropic-ai/sdk').then((mod) => ({
      mod,
      // Im Browser nötig: der Schlüssel ist dein eigener und liegt nur auf deinem Handy.
      client: new mod.default({ apiKey: key, dangerouslyAllowBrowser: true, maxRetries: 2 }),
    }));
  }
  return clientPromise;
}

function explain(mod: typeof import('@anthropic-ai/sdk'), err: unknown): AiError {
  if (err instanceof AiError) return err;
  const A = mod.default;
  if (err instanceof A.AuthenticationError) return new AiError('Der API-Schlüssel wird nicht akzeptiert. Bitte in den Einstellungen prüfen.');
  if (err instanceof A.PermissionDeniedError) return new AiError('Der Schlüssel darf dieses Modell nicht nutzen.');
  if (err instanceof A.RateLimitError) return new AiError('Zu viele Anfragen gerade. Bitte in einer Minute noch einmal.');
  if (err instanceof A.BadRequestError) {
    const m = String((err as Error).message);
    if (/credit|balance|billing/i.test(m)) return new AiError('Kein Guthaben mehr im Anthropic-Konto, oder das Ausgabelimit ist erreicht.');
    return new AiError(`Anfrage abgelehnt: ${m}`);
  }
  if (err instanceof A.APIConnectionError) return new AiError('Keine Verbindung. Der KI-Helfer braucht Internet.');
  if (err instanceof A.APIError) return new AiError(`Fehler beim KI-Dienst (${err.status ?? '?'}). Bitte später noch einmal.`);
  return new AiError(err instanceof Error ? err.message : String(err));
}

export type ImagePart = { type: 'image'; source: { type: 'base64'; media_type: 'image/jpeg'; data: string } };

export interface AskOptions<T> {
  system: string;
  /** Inhalt der Nutzernachricht: Text und optional Bilder */
  content: (string | ImagePart)[];
  schema: z.ZodType<T>;
  maxTokens?: number;
  /** Törn-Kennung für die Kostenanzeige */
  toernId?: string | null;
}

export interface AskResult<T> {
  data: T;
  costUsd: number;
}

/** Ein Aufruf mit fester JSON-Antwort (Structured Outputs). */
export async function ask<T>(o: AskOptions<T>): Promise<AskResult<T>> {
  const s = loadAiSettings();
  if (!s.key.trim()) throw new AiError('Kein API-Schlüssel hinterlegt (Einstellungen → KI-Helfer).');
  if (!navigator.onLine) throw new AiError('Keine Verbindung. Der KI-Helfer braucht Internet.');
  const { client, mod } = await getClient(s.key.trim());
  const { zodOutputFormat } = await import('@anthropic-ai/sdk/helpers/zod');
  let res;
  try {
    res = await client.messages.parse({
      model: MODEL,
      max_tokens: o.maxTokens ?? 8000,
      system: o.system,
      output_config: { effort: 'low', format: zodOutputFormat(o.schema) },
      messages: [
        {
          role: 'user',
          content: o.content.map((c) => (typeof c === 'string' ? { type: 'text' as const, text: c } : c)),
        },
      ],
    });
  } catch (err) {
    throw explain(mod, err);
  }
  const costUsd = res.usage.input_tokens * PRICE_IN + res.usage.output_tokens * PRICE_OUT;
  addCost(costUsd, o.toernId ?? null);
  if (res.stop_reason === 'refusal') throw new AiError('Der KI-Helfer hat diese Anfrage abgelehnt. Formuliere die Stichworte bitte anders.');
  if (res.stop_reason === 'max_tokens') throw new AiError('Die Antwort war zu lang und wurde abgeschnitten. Bitte noch einmal versuchen.');
  if (res.parsed_output == null) throw new AiError('Die Antwort war unvollständig. Bitte noch einmal versuchen.');
  return { data: res.parsed_output as T, costUsd };
}

function addCost(usd: number, toernId: string | null): void {
  const s = loadAiSettings();
  s.spentUsd += usd;
  if (toernId) s.perToern[toernId] = (s.perToern[toernId] ?? 0) + usd;
  saveAiSettings(s);
}

/** Verkleinert ein Bild auf höchstens maxSide Pixel und gibt es als JPEG-Base64 zurück. */
export async function imagePart(src: Blob | string, maxSide = 768): Promise<ImagePart> {
  const bmp =
    typeof src === 'string'
      ? await new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error('Bild konnte nicht gelesen werden'));
          img.src = src;
        })
      : await createImageBitmap(src, { imageOrientation: 'from-image' });
  const w = bmp.width;
  const h = bmp.height;
  const k = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  if ('close' in bmp) bmp.close();
  const data = c.toDataURL('image/jpeg', 0.8).split(',')[1];
  return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } };
}
