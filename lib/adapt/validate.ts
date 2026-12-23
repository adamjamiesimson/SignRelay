import { isLanguageId } from "../model-adapters";
import { validPackedClip, type PackedClip } from "./clip";
import { SIGN_KINDS, type AdaptSettings, type LearningEvent, type PersonalExample, type PersonalSign, type Profile, type QualityCode } from "./types";

export const LIMITS = { profiles: 12, signs: 500, examplesPerSign: 20, label: 48, text: 100, profileName: 40, events: 50 } as const;
export const LEGACY_ROW_VALUES = 132;
const SOURCES = ["teach", "correction", "import", "legacy"];
const CODES: readonly QualityCode[] = ["no-hands", "too-short", "too-long", "landmark-loss", "cut-off", "low-motion", "unexpected-motion", "inconsistent", "duplicate", "conflict"];

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object";
const isText = (value: unknown, max: number): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const isId = (value: unknown): value is string => isText(value, 100);
const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

export function validProfile(value: unknown): value is Profile {
  return isObject(value) && isId(value.id) && isText(value.name, LIMITS.profileName) && isTime(value.createdAt);
}

export function validSign(value: unknown): value is PersonalSign {
  return isObject(value) && isId(value.id) && isId(value.profileId) && isLanguageId(value.language)
    && isText(value.label, LIMITS.label * 2) && isText(value.text, LIMITS.text)
    && SIGN_KINDS.includes(value.kind as never) && ["auto", "static", "moving"].includes(value.movement as string)
    && isTime(value.createdAt) && isTime(value.updatedAt);
}

export function validExample(value: unknown): value is PersonalExample {
  if (!isObject(value) || !isId(value.id) || !isId(value.signId) || !isTime(value.createdAt)
    || !SOURCES.includes(value.source as string) || !isText(value.fingerprint, 100)
    || !Array.isArray(value.warnings) || !value.warnings.every(code => CODES.includes(code))) return false;
  if (value.predicted !== undefined && value.predicted !== null && !isText(value.predicted, 100)) return false;
  if (value.embedding !== null && !validEmbedding(value.embedding)) return false;
  if (value.previous !== undefined && !validEmbedding(value.previous)) return false;
  if (value.clip) return validPackedClip(value.clip) && !value.legacyRows;
  return value.legacyRows instanceof Float32Array && value.legacyRows.length === 24 * LEGACY_ROW_VALUES && value.legacyRows.every(Number.isFinite);
}

function validEmbedding(value: unknown) {
  return isObject(value) && typeof value.model === "string" && value.values instanceof Float32Array && value.values.every(Number.isFinite);
}

export function validEvent(value: unknown): value is LearningEvent {
  return isObject(value) && isId(value.id) && isId(value.profileId) && isTime(value.at) && typeof value.summary === "string"
    && ["teach", "correction", "import"].includes(value.action as string)
    && Array.isArray(value.exampleIds) && value.exampleIds.every(isId)
    && Array.isArray(value.createdSignIds) && value.createdSignIds.every(isId);
}

export function validSettings(value: unknown): value is AdaptSettings {
  return isObject(value) && value.id === "settings" && Number.isInteger(value.schema)
    && typeof value.enabled === "boolean" && typeof value.correctionLearning === "boolean" && isId(value.activeProfileId);
}

/** Two FNV-1a passes: a content key for exact duplicates, not a security feature. */
export function fingerprint(source: PackedClip | Float32Array) {
  const view = source instanceof Float32Array ? source : source.data;
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (const byte of bytes) {
    a = Math.imul(a ^ byte, 0x01000193);
    b = Math.imul(b ^ byte, 0x85ebca6b) ^ (b >>> 13);
  }
  return `${bytes.length.toString(36)}-${(a >>> 0).toString(16).padStart(8, "0")}${(b >>> 0).toString(16).padStart(8, "0")}`;
}
