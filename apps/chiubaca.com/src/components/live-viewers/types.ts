export interface Reader {
  id: string;
  name: string;
}

export interface ChatMessage {
  id: string;
  readerId: string;
  name: string;
  text: string;
  sentAt: number;
}

export type ConnectionStatus = "idle" | "connecting" | "open" | "reconnecting";

export const MAX_MESSAGE_LENGTH = 240;

/** Minimum and maximum cloud float duration so short greetings and full sentences are both comfortable to read. */
export const CLOUD_DURATION_MIN_MS = 8200;
export const CLOUD_DURATION_MAX_MS = 13500;
export const CLOUD_CLEANUP_BUFFER_MS = 350;

/** Number of distinct ink/chalk hues reserved for other readers (tone 0 is reserved for your own words). */
export const READER_TONE_COUNT = 7;

const hashString = (value: string): number => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

/**
 * Deterministic colour tone per reader:
 * - `0` for your own messages
 * - `1..READER_TONE_COUNT` for other readers, so each person floats in their own colour.
 */
export const readerToneIndex = (readerId: string, own: boolean): number =>
  own ? 0 : 1 + (hashString(readerId) % READER_TONE_COUNT);

/**
 * Assigns each currently-present reader a stable, distinct colour tone
 * (tone 0 for you, tones 1..READER_TONE_COUNT for other readers without collisions
 * when fewer than READER_TONE_COUNT others are present).
 */
export const readerToneMap = (
  readers: ReadonlyArray<Reader>,
  ownId: string | null,
): Map<string, number> => {
  const tones = new Map<string, number>();
  const used = new Set<number>();
  const others = readers
    .filter((reader) => reader.id !== ownId)
    .toSorted((a, b) => a.id.localeCompare(b.id));

  for (const reader of others) {
    let tone = readerToneIndex(reader.id, false);
    for (let step = 0; step < READER_TONE_COUNT; step += 1) {
      if (!used.has(tone)) break;
      tone = (tone % READER_TONE_COUNT) + 1;
    }
    used.add(tone);
    tones.set(reader.id, tone);
  }
  if (ownId) tones.set(ownId, 0);
  return tones;
};

/** Reading-friendly animation duration based on message length. */
export const cloudDurationMs = (text: string): number => {
  const scaled = CLOUD_DURATION_MIN_MS + Math.max(0, text.trim().length - 20) * 48;
  return Math.min(CLOUD_DURATION_MAX_MS, Math.max(CLOUD_DURATION_MIN_MS, scaled));
};

/** Total time to keep a floating cloud mounted before removing it from the DOM. */
export const cloudLifetimeMs = (text: string): number =>
  cloudDurationMs(text) + CLOUD_CLEANUP_BUFFER_MS;

/**
 * Deterministic per-message drift variables so each cloud floats gently upward
 * and sways organically out of the text box without clipping off-screen.
 */
export const cloudStyle = (id: string, text: string, own: boolean): string => {
  const hash = hashString(id);
  const a = (hash % 1000) / 1000;
  const b = ((hash >>> 10) % 1000) / 1000;
  const c = ((hash >>> 20) % 1000) / 1000;

  const duration = cloudDurationMs(text);
  const rise = 12.5 + a * 4.5;
  // Bias drift slightly inward (negative X from right-aligned origin) so text stays inside the viewport.
  const baseDirection = own ? -1 : -0.6;
  const sway1 = baseDirection * (0.4 + b * 1.1) + (c - 0.5) * 0.9;
  const sway2 = sway1 * -0.35 - (0.5 + a * 1.1);
  const driftEnd = sway2 + (b - 0.5) * 1.4 - 0.35;
  const offsetX = (own ? 0.2 : 0.8) + c * 2.4;
  const rot1 = (b - 0.5) * 2.6;
  const rot2 = (a - 0.5) * 3.4;

  return [
    `--cloud-duration: ${duration}ms`,
    `--cloud-rise: -${rise.toFixed(2)}rem`,
    `--cloud-sway-1: ${sway1.toFixed(2)}rem`,
    `--cloud-sway-2: ${sway2.toFixed(2)}rem`,
    `--cloud-drift-end: ${driftEnd.toFixed(2)}rem`,
    `--cloud-offset-x: -${offsetX.toFixed(2)}rem`,
    `--cloud-rotate-1: ${rot1.toFixed(2)}deg`,
    `--cloud-rotate-2: ${rot2.toFixed(2)}deg`,
  ].join("; ");
};

export const sanitizeSlugForId = (slug: string): string => slug.replace(/[^a-zA-Z0-9_-]/g, "-");

export const inputIdForSlug = (slug: string): string =>
  `live-readers-input-${sanitizeSlugForId(slug)}`;

export const presenceTriggerText = (others: ReadonlyArray<Reader>): string =>
  others.length === 1
    ? `${others[0]!.name} is reading too`
    : `${others.length} others are reading too`;

export const composerPlaceholder = (
  others: ReadonlyArray<Reader>,
  status: ConnectionStatus,
): string => {
  if (status === "reconnecting") return "Reconnecting…";
  if (status === "connecting") return "Connecting…";
  return others.length === 1
    ? `Float a note to ${others[0]!.name}…`
    : `Float a note to ${others.length} readers…`;
};
