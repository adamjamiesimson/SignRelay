import * as ort from "onnxruntime-web";
import { decide } from "../engine-v3/web/decision.mjs";
import { signingHand } from "../engine-v3/web/hands.mjs";
import { hasHand, N_POINTS, prepareClip, TMAX } from "../engine-v3/web/preprocess.mjs";
import { ASL_V31_ASSET_PATH, ASL_V31_ASSET_PINS, ASL_V31_POLICY, ASL_V31_TUNING_DEFAULT, ASL_V31_TUNINGS } from "./asl-v31-assets.mjs";
import { withLandmarkInference } from "./landmark-inference";
import { abortable, type InferenceOptions } from "./landmark-model-loader";
import { downloadModelBytes } from "./model-download";
import type { WindowScore } from "./asl-phrase-decoder";
import { describeDecision, type AslV31Decision } from "./asl-v31-diagnostics";

const CLASSES = 523;
const EMBEDDING_SIZE = 384;
const POLICY_FILE = `policy-${ASL_V31_POLICY}.json` as const;

type DecisionMeta = {
  classes: string[];
  policy: { temperature: number; max_unknown: number; min_top1: number; min_margin: number | null; min_proto: number; min_hand_frames: number };
  prototypes: Float32Array;
};
type Model = { session: ort.InferenceSession; meta: DecisionMeta };
export type AslV31Suggestion = { label: string; text: string; confidence: number; candidates?: { label: string; confidence: number }[]; embedding?: Float32Array };

export type AslV31Tuning = keyof typeof ASL_V31_TUNINGS;
type ModelFile = (typeof ASL_V31_TUNINGS)[AslV31Tuning]["modelFile"];
let loaded: { file: ModelFile; promise: Promise<Model> } | undefined;
async function fetchPinned(file: keyof typeof ASL_V31_ASSET_PINS, signal: AbortSignal) {
  const pin = ASL_V31_ASSET_PINS[file];
  const bytes = await downloadModelBytes(`${ASL_V31_ASSET_PATH}/${file}`, { maxBytes: pin.bytes, signal });
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const sha = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  if (bytes.byteLength !== pin.bytes || sha !== pin.sha256) throw new Error(`ASL V3.1 ${file} failed integrity verification`);
  return bytes;
}

async function loadModel(file: ModelFile): Promise<Model> {
  const downloads = new AbortController();
  const [modelBytes, metaBytes, policyBytes] = await Promise.all([
    fetchPinned(file, downloads.signal), fetchPinned("meta.json", downloads.signal), fetchPinned(POLICY_FILE, downloads.signal),
  ]).catch(error => { downloads.abort(error); throw error; });
  const decoder = new TextDecoder();
  const meta = JSON.parse(decoder.decode(metaBytes));
  const policy: DecisionMeta["policy"] = JSON.parse(decoder.decode(policyBytes));
  const prototypes = new Float32Array(Uint8Array.from(atob(meta.prototypes_b64), byte => byte.charCodeAt(0)).buffer);
  if (meta.version !== "v3.1" || meta.model_sha256 !== ASL_V31_ASSET_PINS["model.onnx"].sha256
    || meta.classes.length !== CLASSES || new Set(meta.classes).size !== CLASSES || meta.unknown_index !== CLASSES
    || meta.input.tmax !== TMAX || meta.input.points !== N_POINTS || prototypes.length !== CLASSES * EMBEDDING_SIZE) {
    throw new Error("ASL V3.1 metadata does not match the model contract");
  }
  const compile = new AbortController();
  const timeout = setTimeout(() => compile.abort(new Error("ASL V3.1 initialization timed out")), 90000);
  try {
    const session = await abortable(
      ort.InferenceSession.create(modelBytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all" }),
      compile.signal, value => { void value.release().catch(() => {}); },
    );
    return { session, meta: { classes: meta.classes, policy, prototypes } };
  } finally {
    clearTimeout(timeout);
  }
}

/** One set of weights at a time: asking for the other one releases the first. */
function model(tuning: AslV31Tuning) {
  const file = ASL_V31_TUNINGS[tuning].modelFile;
  if (loaded?.file === file) return loaded.promise;
  void loaded?.promise.then(({ session }) => session.release()).catch(() => {});
  const entry = { file, promise: loadModel(file) };
  loaded = entry;
  entry.promise.catch(() => { if (loaded === entry) loaded = undefined; });
  return entry.promise;
}

type Prepared = NonNullable<ReturnType<typeof prepareClip>>;

/** One forward pass over `clips`; `read` receives the outputs before they are released. */
async function run<T>(session: ort.InferenceSession, clips: Prepared[], read: (logits: Float32Array, embeddings: Float32Array) => T) {
  const n = clips.length, frame = N_POINTS * TMAX;
  const x = new Float32Array(n * frame * 3), valid = new Float32Array(n * frame), fmask = new Float32Array(n * TMAX);
  clips.forEach((clip, i) => { x.set(clip.x, i * frame * 3); valid.set(clip.valid, i * frame); fmask.set(clip.fmask, i * TMAX); });
  const inputs = {
    x: new ort.Tensor("float32", x, [n, TMAX, N_POINTS, 3]),
    valid: new ort.Tensor("float32", valid, [n, TMAX, N_POINTS]),
    fmask: new ort.Tensor("float32", fmask, [n, TMAX]),
  };
  let results: Record<string, ort.Tensor> | undefined;
  try {
    results = await session.run(inputs);
    const logits = results.logits?.data, embedding = results.embedding?.data;
    if (!(logits instanceof Float32Array) || logits.length !== n * (CLASSES + 1) || !logits.every(Number.isFinite)
      || !(embedding instanceof Float32Array) || embedding.length !== n * EMBEDDING_SIZE || !embedding.every(Number.isFinite)) {
      throw new Error("ASL V3.1 returned invalid inference outputs");
    }
    return read(logits, embedding);
  } finally {
    Object.values(inputs).forEach(tensor => tensor.dispose());
    Object.values(results ?? {}).forEach(tensor => tensor.dispose());
  }
}

const spoken = (label: string) => label.replace(/-/g, " ").toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase());

/** Retain verified weights for the lifetime of the worker. Session resets still
 * cancel queued inference and invalidate all results from prior video.
 * Resolves to the measured milliseconds per window on this device; the first runs also warm the WASM code up. */
export async function warmAslV31Model(tuning: AslV31Tuning = ASL_V31_TUNING_DEFAULT) {
  const { session } = await model(tuning);
  return withLandmarkInference(session, {}, async () => {
    const blank = { x: new Float32Array(TMAX * N_POINTS * 3), valid: new Float32Array(TMAX * N_POINTS).fill(1),
      fmask: new Float32Array(TMAX).fill(1), span: [0, TMAX - 1], frames: TMAX } as Prepared;
    let ms = Infinity;
    for (let i = 0; i < 3; i++) {
      const started = performance.now();
      await run(session, [blank, blank], () => undefined);
      ms = Math.min(ms, (performance.now() - started) / 2);
    }
    return ms;
  });
}

/** Scores for the overlapping windows of a phrase, in one batch, with the improved tuning. No policy is applied here. */
export async function scoreAslV31Windows(clips: Float32Array[][], options: InferenceOptions): Promise<(WindowScore | null)[]> {
  const prepared = clips.map(clip => prepareClip(signingHand(clip)));
  const present = prepared.filter((clip): clip is Prepared => clip !== null);
  if (!present.length) return prepared.map(() => null);
  const { session, meta } = await model("improved");
  return withLandmarkInference(session, options, () => run(session, present, (logits, embeddings) => {
    let i = 0;
    return prepared.map(clip => {
      if (!clip) return null;
      const { best, scores } = decide(logits.subarray(i * (CLASSES + 1), (i + 1) * (CLASSES + 1)),
        embeddings.subarray(i * EMBEDDING_SIZE, ++i * EMBEDDING_SIZE), meta);
      return { label: best, p: scores.p_top1, unknown: scores.p_unknown, proto: scores.proto_cos ?? 0 };
    });
  }));
}

/** `onDecision` receives every completed classification, accepted or not, for developer diagnostics. */
export async function recognizeAslV31(frames: Float32Array[],
  options: InferenceOptions & { onDecision?: (decision: AslV31Decision) => void; embedding?: boolean; tuning?: AslV31Tuning }): Promise<AslV31Suggestion | null> {
  const tuning = options.tuning ?? ASL_V31_TUNING_DEFAULT;
  const prepared = prepareClip(ASL_V31_TUNINGS[tuning].signingHandOnly ? signingHand(frames) : frames);
  if (!prepared) return null;
  options.signal?.throwIfAborted();
  const { session, meta } = await model(tuning);
  const handFrames = frames.filter(hasHand).length;
  if (handFrames < meta.policy.min_hand_frames) {
    options.onDecision?.({ status: "too-few-hands", best: "", top3: [], pTop1: 0, pUnknown: 0, proto: null, handFrames,
      reason: `only ${handFrames} hand frame${handFrames === 1 ? "" : "s"} in the sign (needs ${meta.policy.min_hand_frames})` });
    return null;
  }
  return withLandmarkInference(session, options, () => run(session, [prepared], (logits, embedding) => {
    const decision = decide(logits, embedding, meta);
    options.onDecision?.(describeDecision(decision, meta.policy, handFrames));
    if (decision.status !== "accepted" || !decision.label) return null;
    return { label: decision.label, text: spoken(decision.label), confidence: decision.scores.p_top1,
      candidates: decision.top5.map(({ label, p }: { label: string; p: number }) => ({ label, confidence: p })),
      ...(options.embedding ? { embedding: embedding.slice() } : {}) };
  }));
}

export const aslV31Text = spoken;
