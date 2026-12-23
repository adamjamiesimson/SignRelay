import type { LanguageId } from "../model-adapters";
import type { PackedClip } from "./clip";

/**
 * What a personal sign stands for. A gesture is the user's own shortcut and is never
 * presented as sign-language vocabulary.
 */
export type SignKind = "established" | "name" | "community" | "gesture";
export const SIGN_KINDS: readonly SignKind[] = ["established", "name", "community", "gesture"];
export const SIGN_KIND_LABELS: Record<SignKind, string> = {
  established: "My way of signing this word", name: "Name sign", community: "Community sign", gesture: "My own gesture",
};
export type Movement = "auto" | "static" | "moving";
export type ExampleSource = "teach" | "correction" | "import" | "legacy";

export type QualityCode = "no-hands" | "too-short" | "too-long" | "landmark-loss" | "cut-off" | "low-motion"
  | "unexpected-motion" | "inconsistent" | "duplicate" | "conflict";

export type Profile = { id: string; name: string; createdAt: number };

export type PersonalSign = {
  id: string;
  profileId: string;
  language: LanguageId;
  /** Upper-case label, comparable with general vocabulary when kind is not "gesture". */
  label: string;
  /** What is written or spoken: a word, a name or a phrase. */
  text: string;
  kind: SignKind;
  movement: Movement;
  createdAt: number;
  updatedAt: number;
};

/** Only comparable with embeddings of the same model. */
export type StoredEmbedding = { model: string; values: Float32Array };
export const embeddingFor = ({ embedding, previous }: Pick<PersonalExample, "embedding" | "previous">, model: string) => embedding?.model === model ? embedding : previous?.model === model ? previous : null;

/** One approved recording. Coordinates only: no image, audio or face mesh. */
export type PersonalExample = {
  id: string;
  signId: string;
  createdAt: number;
  source: ExampleSource;
  /** Landmarks, or null for templates migrated from the original panel. */
  clip: PackedClip | null;
  /** The original panel's 24 feature rows (hands only), when there is no clip. */
  legacyRows: Float32Array | null;
  legacyId?: string;
  /** Cached network embedding. Recomputed when `model` no longer matches. */
  embedding: StoredEmbedding | null;
  /** The embedding of the model used before, so that going back to it costs nothing. */
  previous?: StoredEmbedding;
  /** Content hash used to refuse learning the same recording twice. */
  fingerprint: string;
  /** For corrections: what SignRelay had proposed (null = nothing). */
  predicted?: string | null;
  /** Quality warnings the user chose to accept. */
  warnings: QualityCode[];
};

/** An approved learning action, so it can be undone as one step. Holds no landmarks. */
export type LearningEvent = {
  id: string;
  profileId: string;
  at: number;
  action: "teach" | "correction" | "import";
  exampleIds: string[];
  /** Signs that did not exist before this action. */
  createdSignIds: string[];
  summary: string;
};

export type AdaptSettings = {
  id: "settings";
  schema: number;
  /** Personal matching on or off. Off never deletes anything. */
  enabled: boolean;
  /** Off until the user turns it on. Even then every example needs its own approval. */
  correctionLearning: boolean;
  activeProfileId: string;
};

export type Records = {
  profiles: Profile;
  signs: PersonalSign;
  examples: PersonalExample;
  events: LearningEvent;
  settings: AdaptSettings;
};
export type StoreName = keyof Records;
export const STORE_NAMES: readonly StoreName[] = ["profiles", "signs", "examples", "events", "settings"];
export type Snapshot = { [K in StoreName]: unknown[] };
export type Change = { [K in StoreName]?: { put?: Records[K][]; delete?: string[] } };

export type AdaptErrorCode = "quota" | "unavailable" | "newer-version" | "invalid" | "disabled" | "limit" | "duplicate" | "passphrase" | "not-found";
export class AdaptError extends Error {
  constructor(readonly code: AdaptErrorCode, message: string, options?: ErrorOptions) { super(message, options); this.name = "AdaptError"; }
}

/** Compare labels typed by people with model labels: "thank you", "THANK-YOU" and "Thankyou" match. */
export const labelKey = (label: string) => label.normalize("NFC").toUpperCase().replace(/[\s\-_'’]+/g, "");

/** Names the way answers are decided, in reports. Raise it when rules or limits change. */
export const ADAPT_VERSION = "4.0";
