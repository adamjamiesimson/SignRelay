import { isLanguageId } from "../model-adapters";
import { validPackedClip, type PackedClip } from "./clip";
import type { AdaptStore, NewSign } from "./store";
import { AdaptError, SIGN_KINDS, type PersonalExample, type QualityCode } from "./types";
import { LEGACY_ROW_VALUES, LIMITS, validExample } from "./validate";

export const BACKUP_FORMAT = "signrelay-adapt-backup";
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 128 * 1024 * 1024;
const KDF_ITERATIONS = 600_000;

export type BackupExample = { createdAt: number; clip: PackedClip | null; legacyRows: Float32Array | null; warnings: QualityCode[] };
export type BackupSign = NewSign & { text: string; examples: BackupExample[] };
export type ParsedBackup = { createdAt: number; profileName: string; signs: BackupSign[]; rejected: number };

const toBase64 = (view: ArrayBufferView | ArrayBuffer) => {
  const bytes = view instanceof ArrayBuffer ? new Uint8Array(view) : new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};
const fromBase64 = (text: string) => Uint8Array.from(atob(text), character => character.charCodeAt(0));

/**
 * The active profile as a JSON file. With a passphrase it is encrypted with AES-256-GCM
 * (key from PBKDF2-SHA-256). Cached embeddings are left out: they can be recomputed.
 */
export async function createBackup(store: AdaptStore, passphrase?: string): Promise<string> {
  const payload = JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt: Date.now(), profileName: store.activeProfile.name,
    signs: store.signs().map(sign => ({ language: sign.language, label: sign.label, text: sign.text, kind: sign.kind, movement: sign.movement,
      examples: store.examples(sign.id).map(example => ({ createdAt: example.createdAt, warnings: example.warnings,
        ...(example.clip ? { clip: { frames: example.clip.frames, durationMs: example.clip.durationMs, data: toBase64(example.clip.data) } }
          : { legacyRows: toBase64(example.legacyRows!) }) })) })) });
  if (!passphrase) return payload;
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await deriveKey(passphrase, salt, KDF_ITERATIONS), new TextEncoder().encode(payload));
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, encrypted: { kdf: "PBKDF2-SHA-256", iterations: KDF_ITERATIONS,
    cipher: "AES-256-GCM", salt: toBase64(salt), iv: toBase64(iv), data: toBase64(data) } });
}

export function isEncryptedBackup(text: string) {
  try { return !!JSON.parse(text)?.encrypted; } catch { return false; }
}

/** Validates everything before anything is stored. Invalid entries are left out and counted. */
export async function parseBackup(text: string, passphrase?: string): Promise<ParsedBackup> {
  if (text.length > MAX_BACKUP_BYTES) throw new AdaptError("invalid", "This file is too large to be a SignRelay backup.");
  let root = parseJson(text);
  if (root.encrypted) {
    if (!passphrase) throw new AdaptError("passphrase", "This backup is protected. Enter its passphrase.");
    const box = root.encrypted as Record<string, unknown>;
    if (typeof box.iterations !== "number" || !(box.iterations >= 100_000 && box.iterations <= 5_000_000)
      || typeof box.salt !== "string" || typeof box.iv !== "string" || typeof box.data !== "string") throw new AdaptError("invalid", "This backup file is damaged.");
    try {
      const key = await deriveKey(passphrase, fromBase64(box.salt), box.iterations);
      root = parseJson(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(box.iv) }, key, fromBase64(box.data))));
    } catch (error) { throw new AdaptError("passphrase", "That passphrase does not open this backup, or the file is damaged.", { cause: error }); }
  }
  if (!Array.isArray(root.signs) || root.signs.length > LIMITS.signs) throw new AdaptError("invalid", "This backup file is damaged.");
  let rejected = 0;
  const signs = root.signs.flatMap((value: unknown) => {
    const sign = value as Partial<BackupSign> | null;
    if (!sign || typeof sign !== "object" || !isLanguageId(sign.language) || typeof sign.label !== "string" || !sign.label.trim() || sign.label.length > LIMITS.label
      || typeof sign.text !== "string" || sign.text.length > LIMITS.text || !SIGN_KINDS.includes(sign.kind as never)
      || !["auto", "static", "moving"].includes(sign.movement as string) || !Array.isArray(sign.examples)) { rejected++; return []; }
    const examples = sign.examples.flatMap(example => { const parsed = parseExample(example); if (!parsed) rejected++; return parsed ? [parsed] : []; });
    return [{ language: sign.language, label: sign.label, text: sign.text, kind: sign.kind!, movement: sign.movement!, examples }];
  });
  return { createdAt: Number.isFinite(root.createdAt) ? root.createdAt as number : 0,
    profileName: typeof root.profileName === "string" ? root.profileName.slice(0, LIMITS.profileName) : "", signs, rejected };
}

function parseJson(text: string): Record<string, unknown> {
  let root: unknown;
  try { root = JSON.parse(text); } catch { throw new AdaptError("invalid", "This is not a SignRelay backup file."); }
  const value = root as Record<string, unknown> | null;
  if (!value || typeof value !== "object" || value.format !== BACKUP_FORMAT) throw new AdaptError("invalid", "This is not a SignRelay backup file.");
  if (typeof value.version !== "number" || value.version > BACKUP_VERSION) throw new AdaptError("newer-version", "This backup was made by a newer version of SignRelay.");
  return value;
}

function parseExample(value: unknown): BackupExample | null {
  try {
    const raw = value as { createdAt?: unknown; warnings?: unknown; clip?: { frames: number; durationMs: number; data: string }; legacyRows?: string };
    let clip: PackedClip | null = null, legacyRows: Float32Array | null = null;
    if (raw.clip) {
      const bytes = fromBase64(raw.clip.data);
      clip = { frames: raw.clip.frames, durationMs: raw.clip.durationMs, data: new Int16Array(bytes.buffer) };
      if (!validPackedClip(clip)) return null;
    } else {
      legacyRows = new Float32Array(fromBase64(raw.legacyRows!).buffer);
      if (legacyRows.length !== 24 * LEGACY_ROW_VALUES) return null;
    }
    const example = { createdAt: raw.createdAt as number, clip, legacyRows, warnings: raw.warnings as QualityCode[] };
    // Reuse the storage validator so an import can never write what a reload would reject.
    return validExample({ ...example, id: "x", signId: "x", source: "import", embedding: null, fingerprint: "x" } satisfies PersonalExample) ? example : null;
  } catch { return null; }
}

async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
