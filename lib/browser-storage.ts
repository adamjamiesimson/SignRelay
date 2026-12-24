import { isLanguageId, type LanguageId } from "./model-adapters";
import { GUIDE_KEY } from "./onboarding";
import { RECOGNITION_KEY } from "./recognition-mode";
import { THEME_KEY } from "./theme";

export type TranscriptEntry = {
  id: string;
  text: string;
  gloss: string;
  confidence: number;
  timestamp: number;
  source?: "personal" | "starter" | "model";
  /** Signing order within this visit (lib/suggestion-queue.ts). */
  order?: number;
};

export type TranscriptSession = {
  id: string;
  language: LanguageId;
  createdAt: number;
  entries: TranscriptEntry[];
};

export type SpeechSettings = {
  autoSpeak: boolean;
  volume: number;
  rate: number;
  showOverlay: boolean;
};

const SETTINGS_KEY = "signrelay.settings.v1";
const HISTORY_KEY = "signrelay.history.v1";
const LANGUAGE_KEY = "signrelay.language.v1";
const DRAFT_KEY = "signrelay.transcript.v1";
/** The tour before the interactive introduction; only ever removed now. */
const OLD_TOUR_KEY = "signrelay.onboarding.v1";

export const DEFAULT_SETTINGS: SpeechSettings = {
  autoSpeak: false,
  volume: 0.9,
  rate: 0.95,
  showOverlay: true,
};

export function loadSettings(): SpeechSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const value = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
    return {
      autoSpeak: typeof value?.autoSpeak === "boolean" ? value.autoSpeak : false,
      showOverlay: typeof value?.showOverlay === "boolean" ? value.showOverlay : true,
      volume: Number.isFinite(value?.volume) ? Math.max(0, Math.min(1, value.volume)) : DEFAULT_SETTINGS.volume,
      rate: Number.isFinite(value?.rate) ? Math.max(0.5, Math.min(2, value.rate)) : DEFAULT_SETTINGS.rate,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: SpeechSettings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* Device storage may be unavailable. */ }
}

/** The sign language someone last chose, so they choose it once. */
export function loadLanguage(): LanguageId | null {
  if (typeof window === "undefined") return null;
  try {
    const value = localStorage.getItem(LANGUAGE_KEY);
    return isLanguageId(value) ? value : null;
  } catch { return null; }
}
export function saveLanguage(language: LanguageId) {
  try { localStorage.setItem(LANGUAGE_KEY, language); } catch { /* Asked again next time. */ }
}

export function loadHistory(): TranscriptSession[] {
  if (typeof window === "undefined") return [];
  try {
    return parseHistory(localStorage.getItem(HISTORY_KEY));
  } catch {
    return [];
  }
}

export function saveSession(session: TranscriptSession) {
  if (!validSession(session) || !session.entries.length) return false;
  try {
    // A storage read failure must not turn saving into a replacement of unread history.
    const history = parseHistory(localStorage.getItem(HISTORY_KEY));
    localStorage.setItem(HISTORY_KEY, JSON.stringify([session, ...history].slice(0, 8)));
    return true;
  } catch { return false; }
}

/** The transcript on screen, kept so that a reload or a closed tab doesn't lose words someone has added. */
export function saveDraft(session: TranscriptSession) {
  try {
    if (session.entries.length) localStorage.setItem(DRAFT_KEY, JSON.stringify(session)); else localStorage.removeItem(DRAFT_KEY);
    return true;
  } catch { return false; }
}
export function loadDraft(): TranscriptSession | null {
  if (typeof window === "undefined") return null;
  try {
    const draft: unknown = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
    if (!validSession(draft)) return null;
    // An edit that was open when the page closed may have left a word empty.
    // Signing order counts from the start of each visit, so an old one would put new words before these.
    const entries = draft.entries.filter(entry => entry.text.trim()).map(entry => ({ ...entry, order: undefined }));
    return entries.length ? { ...draft, entries } : null;
  } catch { return null; }
}

function parseHistory(raw: string | null): TranscriptSession[] {
  try {
    const history: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(history) ? history.filter(validSession).slice(0, 8) : [];
  } catch {
    return [];
  }
}

function validSession(value: unknown): value is TranscriptSession {
  if (!value || typeof value !== "object") return false;
  const s = value as TranscriptSession;
  return typeof s.id === "string" && s.id.length <= 100 && isLanguageId(s.language)
    // Later than this is not a date, and showing it would throw.
    && Number.isFinite(s.createdAt) && Math.abs(s.createdAt) <= 8.64e15 && Array.isArray(s.entries) && s.entries.length <= 5000
    && s.entries.every(e => e && typeof e.id === "string" && e.id.length <= 100
      && typeof e.text === "string" && e.text.length <= 500 && typeof e.gloss === "string" && e.gloss.length <= 500
      && Number.isFinite(e.timestamp) && Number.isFinite(e.confidence) && e.confidence >= 0 && e.confidence <= 1);
}

export function clearLocalSignRelayData() {
  let cleared = true;
  for (const key of [SETTINGS_KEY, HISTORY_KEY, DRAFT_KEY, LANGUAGE_KEY, GUIDE_KEY, THEME_KEY, RECOGNITION_KEY, OLD_TOUR_KEY]) {
    try { localStorage.removeItem(key); } catch { cleared = false; }
  }
  return cleared;
}
