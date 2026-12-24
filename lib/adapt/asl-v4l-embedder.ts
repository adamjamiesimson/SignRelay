import * as ort from "onnxruntime-web/wasm";
import { decide } from "../../engine-v3/web/decision.mjs";
import { hasHand } from "../../engine-v3/web/preprocess.mjs";
import { N_POINTS4, prepareClip4, TMAX4 } from "../../engine-v4/web/clip4.mjs";
import type { LandmarkClip } from "./clip";
import { fetchPinned } from "./pinned";
import type { EmbeddingProvider, ProviderOutput } from "./provider";
import type { Tuning } from "./tuning";

/**
 * ASL V4 L (PR #80), track L only: trained on CC BY 4.0 data, so it may be shipped with its attribution. Track R may not and has no code here.
 * Its input step is its own: hands follow the body side, 55 points, 48 frames (`clip4-2`). It reads the same stored recordings as V3.1.
 */
export const V4L_MODEL = "asl-v4.0-l1:c035dbab16b5";
export const V4L_SIZE = 640;
const CLASSES = 523, CONTRACT = "clip4-2";
/** Copied from engine-v4/models/v4.0-l1 by scripts/adapt-models.mjs, never into a public export that does not ask for it. */
export const V4L_PATH = "/models/asl-v4l";
export const V4L_PINS = {
  "model.onnx": { bytes: 6236114, sha256: "7027be80cedb1d6111b61a9fc85464d8a8216a44c1339c56019278c9d0fe437f" },
  "meta.json": { bytes: 1790804, sha256: "0c9209fc6a259e54217286b0a5c5fe53e226b9f17fea1f85bb053e3989b160fc" },
  "policy.json": { bytes: 129, sha256: "f98ed9e532f0ba4427e76baa0a4b0a994faf250e0043bf8eba9540911fbd3b7d" },
} as const;

type Policy = { temperature: number; max_unknown: number; min_top1: number; min_margin: number | null; min_proto: number; min_hand_frames: number };
type Meta = { track: string; classes: string[]; unknown_index: number; prototypes_b64: string; input: { contract: string; tmax: number; points: number }; embedding: { id: string; size: number; metric: string } };

export async function createAslV4lEmbedder(assets: { model: Uint8Array | ArrayBuffer; meta: string; policy: string }, tuning: (model: string) => Tuning): Promise<EmbeddingProvider> {
  const meta = JSON.parse(assets.meta) as Meta, policy = JSON.parse(assets.policy) as Policy;
  const prototypes = new Float32Array(Uint8Array.from(atob(meta.prototypes_b64), character => character.charCodeAt(0)).buffer);
  if (meta.track !== "L") throw new Error("Only track L of ASL V4 may be used here");
  if (meta.embedding.id !== V4L_MODEL || meta.embedding.size !== V4L_SIZE || meta.embedding.metric !== "cosine" || meta.input.contract !== CONTRACT || meta.input.tmax !== TMAX4 || meta.input.points !== N_POINTS4
    || meta.classes.length !== CLASSES || meta.unknown_index !== CLASSES || prototypes.length !== CLASSES * V4L_SIZE) throw new Error("ASL V4 L metadata does not match the model contract");
  const session = await ort.InferenceSession.create(assets.model as Uint8Array, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
  let queue: Promise<unknown> = Promise.resolve();

  async function run(clip: LandmarkClip): Promise<ProviderOutput | null> {
    const prepared = clip.filter(hasHand).length < policy.min_hand_frames ? null : prepareClip4(clip);
    if (!prepared) return null;
    const inputs = { x: new ort.Tensor("float32", prepared.x, [1, TMAX4, N_POINTS4, 3]), valid: new ort.Tensor("float32", prepared.valid, [1, TMAX4, N_POINTS4]), fmask: new ort.Tensor("float32", prepared.fmask, [1, TMAX4]) };
    const results = await session.run(inputs);
    try {
      const logits = results.logits.data as Float32Array, raw = results.embedding.data as Float32Array;
      if (logits.length !== CLASSES + 1 || raw.length !== V4L_SIZE || !logits.every(Number.isFinite) || !raw.every(Number.isFinite)) throw new Error("ASL V4 L returned invalid outputs");
      const decision = decide(logits, raw, { classes: meta.classes, policy, prototypes });
      return { embedding: Float32Array.from(raw), general: { accepted: decision.status === "accepted" ? decision.label : null, top: decision.top5, pUnknown: decision.scores.p_unknown, proto: decision.scores.proto_cos ?? 0 } };
    } finally { for (const tensor of [...Object.values(inputs), ...Object.values(results)]) tensor.dispose(); }
  }
  return { model: V4L_MODEL, name: "ASL V4 L", size: V4L_SIZE, vocabulary: "asl", labels: meta.classes, prototypes, tuning: tuning(V4L_MODEL),
    close: () => { void session.release(); },
    embed: clip => { const next = queue.then(() => run(clip)); queue = next.catch(() => {}); return next; } };
}

export async function loadAslV4lEmbedder(tuning: (model: string) => Tuning, signal?: AbortSignal): Promise<EmbeddingProvider> {
  const files = await fetchPinned("ASL V4 L", V4L_PATH, V4L_PINS, ["model.onnx", "meta.json", "policy.json"], signal), text = new TextDecoder();
  return createAslV4lEmbedder({ model: files["model.onnx"], meta: text.decode(files["meta.json"]), policy: text.decode(files["policy.json"]) }, tuning);
}
