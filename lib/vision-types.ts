import type { AslV31Diagnostics } from "./asl-v31-diagnostics";
import type { LanguageId } from "./model-adapters";

export type Point = {
  x: number;
  y: number;
  z: number;
  visibility?: number;
};

export type HandObservation = {
  landmarks: Point[];
  handedness: "Left" | "Right" | "Unknown";
  gesture: string;
  gestureScore: number;
};

export type VisionFrame = {
  timestamp: number;
  hands: HandObservation[];
  face: Point[];
  pose: Point[];
  /** Training-ordered V3.1 features from the same processed camera image. */
  aslV3Features?: Float32Array;
};

export type WorkerAnalysis = {
  type: "analysis";
  session?: number;
  frameId?: number;
  state: "listening" | "processing" | "uncertain";
  candidate: string | null;
  confidence: number;
  bufferSize: number;
  feedback?: string;
  source?: "personal" | "starter" | "model";
  motionReason?: string;
  /** The recognition model is still downloading or starting: signs can't be recognised yet. */
  preparing?: boolean;
  /** V3.1 stage counters, only when the page asked for diagnostics (?perf). */
  diagnostics?: AslV31Diagnostics;
};

export type WorkerConfirmation = {
  type: "confirmed";
  session?: number;
  text: string;
  gloss: string;
  confidence: number;
  timestamp: number;
  source?: "personal" | "starter" | "model";
};

export type WorkerSuggestion = Omit<WorkerConfirmation, "type" | "source"> & {
  type: "suggestion";
  source: "model";
  /** Optional evidence. Consumers may ignore every field below. */
  modelVersion?: string;
  /** Next-best labels of an isolated sign, best first (the accepted label included). */
  candidates?: { label: string; confidence: number }[];
  /** True when the sign was found inside continuous signing; several such suggestions can follow each other quickly. */
  continuous?: boolean;
  /** Camera timestamps (VisionFrame.timestamp clock) of the observed movement. */
  startedAt?: number;
  endedAt?: number;
  /** Camera frames of the movement and how many of them showed a hand. */
  landmarkQuality?: { frames: number; handFrames: number };
  /** The model's 384-value description of an isolated sign; only with `evidence: true`. Stays on the device. */
  embedding?: Float32Array;
};

/** Why an isolated sign was not suggested. Sent only to pages that asked with `evidence: true`. */
export type WorkerRejection = {
  type: "rejection";
  session?: number;
  timestamp: number;
  modelVersion: string;
  status: "uncertain" | "unknown" | "too-few-hands";
  reason: string;
  candidates: { label: string; confidence: number }[];
  landmarkQuality: { frames: number; handFrames: number };
  endedAt: number;
};

export type WorkerMessage = WorkerAnalysis | WorkerConfirmation | WorkerSuggestion | WorkerRejection
  | { type: "fault"; session?: number; message: string }
  /** Sent before a model starts loading, which can keep the worker from answering for a while. */
  | { type: "preparing"; session?: number };

export type CalibrationTemplate = {
  id: string;
  /** Older records without this field are treated as ASL for compatibility. */
  language?: LanguageId;
  gloss: string;
  text: string;
  createdAt: number;
  frames: number[][];
};

export type WorkerInput = (
  | { type: "frame"; frame: VisionFrame }
  | { type: "reset" }
  /** Load the model for the configured language now, not at the first frame. */
  | { type: "prepare"; timestamp: number; session?: number }
  | { type: "templates"; language: LanguageId; templates: CalibrationTemplate[]; aslEngine?: "v3.1"; diagnostics?: boolean;
    /** How V3.1 is run (lib/asl-v31-assets.mjs). Left out, the page gets the default. */
    aslTuning?: "baseline" | "improved";
    /** Override the default for decoding signs that follow each other without a pause. */
    aslContinuous?: boolean;
    /** Also send `rejection` messages, and embeddings with suggestions. */
    evidence?: boolean }
) & { session?: number; frameId?: number };

export type DetectionStatus = {
  person: boolean;
  hands: boolean;
  face: boolean;
  pose: boolean;
};
