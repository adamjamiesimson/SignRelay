// The plain WebAssembly build: half the memory and download of the default one, which adds WebGPU support Adapt does not use.
import * as ort from "onnxruntime-web/wasm";
import { decide } from "../../engine-v3/web/decision.mjs";
import { hasHand, N_POINTS, prepareClip, TMAX } from "../../engine-v3/web/preprocess.mjs";
import { ASL_V31_ASSET_PATH, ASL_V31_ASSET_PINS, ASL_V31_POLICY } from "../asl-v31-assets.mjs";
import { downloadModelBytes } from "../model-download";
import type { LandmarkClip } from "./clip";

/**
 * Runs the frozen V3.1 network once per clip and keeps both outputs: the general class
 * scores and the 384-value embedding that personal examples are compared in. Weights are
 * only ever read. lib/asl-v31-runtime.ts returns accepted labels only, and changing it would
 * change the committed, evaluated recognition worker, so Adapt has this small runner.
 */
export const EMBEDDING_SIZE = 384;
export const EMBEDDING_MODEL = `asl-v3.1:${ASL_V31_ASSET_PINS["model.onnx"].sha256.slice(0, 12)}`;
const CLASSES = 523;

export type GeneralOutput = {
  /** Label V3.1's own strict policy accepts, or null when it abstains. */
  accepted: string | null;
  top: { label: string; p: number }[];
  pUnknown: number;
  proto: number;
};
export type ModelOutput = { embedding: Float32Array; general: GeneralOutput };
export interface Embedder {
  readonly model: string;
  /** Class words, in the order of `prototypes`. */
  readonly labels: readonly string[];
  /** One EMBEDDING_SIZE vector per class. */
  readonly prototypes: Float32Array;
  embed(clip: LandmarkClip): Promise<ModelOutput | null>;
}

type Policy = { temperature: number; max_unknown: number; min_top1: number; min_margin: number | null; min_proto: number; min_hand_frames: number };
type Assets = { model: Uint8Array | ArrayBuffer; meta: string; policy: string };

export async function createAslV31Embedder(assets: Assets): Promise<Embedder> {
  const meta = JSON.parse(assets.meta) as { classes: string[]; prototypes_b64: string };
  const policy = JSON.parse(assets.policy) as Policy;
  const prototypes = new Float32Array(Uint8Array.from(atob(meta.prototypes_b64), byte => byte.charCodeAt(0)).buffer);
  if (meta.classes.length !== CLASSES || prototypes.length !== CLASSES * EMBEDDING_SIZE) throw new Error("ASL V3.1 metadata does not match the model contract");
  const session = await ort.InferenceSession.create(assets.model as Uint8Array, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
  let queue: Promise<unknown> = Promise.resolve();

  async function run(clip: LandmarkClip): Promise<ModelOutput | null> {
    const prepared = prepareClip(clip);
    if (!prepared || clip.filter(hasHand).length < policy.min_hand_frames) return null;
    const inputs = {
      x: new ort.Tensor("float32", prepared.x, [1, TMAX, N_POINTS, 3]),
      valid: new ort.Tensor("float32", prepared.valid, [1, TMAX, N_POINTS]),
      fmask: new ort.Tensor("float32", prepared.fmask, [1, TMAX]),
    };
    const results = await session.run(inputs);
    try {
      const logits = results.logits.data as Float32Array, raw = results.embedding.data as Float32Array;
      if (logits.length !== CLASSES + 1 || raw.length !== EMBEDDING_SIZE || !logits.every(Number.isFinite) || !raw.every(Number.isFinite)) {
        throw new Error("ASL V3.1 returned invalid outputs");
      }
      const decision = decide(logits, raw, { classes: meta.classes, policy, prototypes });
      return { embedding: Float32Array.from(raw), general: {
        accepted: decision.status === "accepted" ? decision.label : null,
        top: decision.top5, pUnknown: decision.scores.p_unknown, proto: decision.scores.proto_cos ?? 0,
      } };
    } finally {
      for (const tensor of [...Object.values(inputs), ...Object.values(results)]) tensor.dispose();
    }
  }
  return { model: EMBEDDING_MODEL, labels: meta.classes, prototypes,
    // One session: serialise calls, and never let one failure poison the queue.
    embed: clip => { const next = queue.then(() => run(clip)); queue = next.catch(() => {}); return next; } };
}

/** Browser loader: same-origin files only, checked against the repository's pinned hashes. */
export async function loadAslV31Embedder(signal = new AbortController().signal): Promise<Embedder> {
  const fetchPinned = async (file: keyof typeof ASL_V31_ASSET_PINS) => {
    const pin = ASL_V31_ASSET_PINS[file];
    const bytes = await downloadModelBytes(`${ASL_V31_ASSET_PATH}/${file}`, { maxBytes: pin.bytes, signal });
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    if (Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("") !== pin.sha256) throw new Error(`ASL V3.1 ${file} failed integrity verification`);
    return bytes;
  };
  const [model, meta, policy] = await Promise.all([fetchPinned("model.onnx"), fetchPinned("meta.json"),
    fetchPinned(`policy-${ASL_V31_POLICY}.json` as "policy-strict.json")]);
  const text = new TextDecoder();
  return createAslV31Embedder({ model, meta: text.decode(meta), policy: text.decode(policy) });
}
