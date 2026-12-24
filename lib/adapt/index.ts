/** Public API of SignRelay Adapt. See docs/adapt/INTEGRATION.md. */
export { ADAPT_ENABLED } from "./flag";
export { AdaptStore, type NewExample, type NewSign, type ImportReport, type StorageUsage } from "./store";
export { AdaptSession, MOVEMENT_LABELS, type EngineStatus, type Observation } from "./session";
export type { Choice, Decision, DecisionReason, GeneralSignal, PersonalMatch, Recognition } from "./arbitration";
export type { QualityIssue, QualityReport } from "./quality";
export { createBackup, isEncryptedBackup, parseBackup } from "./backup";
export { AdaptError, SIGN_KIND_LABELS, SIGN_KINDS, type AdaptErrorCode, type AdaptSettings, type LearningEvent, type PersonalExample, type PersonalSign, type Profile, type SignKind } from "./types";
export { clipFromFrames, packClip, unpackClip, type LandmarkClip, type PackedClip } from "./clip";
