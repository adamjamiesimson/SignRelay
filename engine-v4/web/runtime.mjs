// V4 recognition in the browser or in Node: verify the files, run the graph, decide, and name the embedding space.
// Independent of the app: nothing under app/, components/ or workers/ uses it yet (docs/sprint-05-v4/INTEGRATION.md).
import { decide } from "../../engine-v3/web/decision.mjs";
import { N_POINTS4, prepareClip4, TMAX4 } from "./clip4.mjs";

/** clip4-2: frames only. clip4-3 (V4.1): the same frames plus the camera's shape, because MediaPipe gives z in image widths while x and y are in
 * longer sides. The model graph converts z itself, so the frames, and every stored clip, stay the same for both. */
export const CONTRACTS = ["clip4-2", "clip4-3"];
/** width / longer side of the camera image: 1 for landscape and square, 0.75 for a 3:4 portrait phone. */
export const aspectOf = (width, height) => width / Math.max(width, height);

const hex = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");

/** The model's input arrays with their shapes, or null without a hand. A clip4-3 model without the camera's shape is an error, never a guess. */
export function prepareInput(frames, contract, aspect) {
  if (contract === "clip4-3" && !(aspect > 0 && aspect <= 1)) throw new Error("This model needs the camera's aspect (width / longer side)");
  const p = prepareClip4(frames); if (!p) return null;
  /** @type {Record<string, [Float32Array, number[]]>} */
  const input = { x: [p.x, [1, TMAX4, N_POINTS4, 3]], valid: [p.valid, [1, TMAX4, N_POINTS4]], fmask: [p.fmask, [1, TMAX4]] };
  if (contract === "clip4-3") input.aspect = [Float32Array.of(aspect), [1]];
  return input;
}

/** ort: onnxruntime-web or -node. files: { model: Uint8Array, meta: string, policy: string }. sha256: the pinned hash of the model. */
export async function createV4(ort, files, sha256, sessionOptions = {}) {
  const meta = JSON.parse(files.meta), policy = JSON.parse(files.policy), C = meta.classes.length, D = meta.embedding.size;
  const proto = Uint8Array.from(atob(meta.prototypes_b64), c => c.charCodeAt(0)), prototypes = new Float32Array(proto.buffer);
  if (!CONTRACTS.includes(meta.input.contract) || meta.input.tmax !== TMAX4 || meta.input.points !== N_POINTS4 || meta.unknown_index !== C || new Set(meta.classes).size !== C || prototypes.length !== C * D) throw new Error("V4 metadata does not match the input contract");
  if (meta.model_sha256 !== sha256 || (await hex(files.model)) !== sha256) throw new Error("V4 model failed integrity verification");
  const session = await ort.InferenceSession.create(files.model, sessionOptions), full = { classes: meta.classes, policy, prototypes };
  return {
    embeddingId: meta.embedding.id, embeddingSize: D, classes: meta.classes, prototypes, track: meta.track, contract: meta.input.contract,
    release: () => session.release(),
    /** frames: Float32Array(258)[] at 15 Hz, aspect: aspectOf(camera), needed for clip4-3 -> null (no hand) or { accepted, decision, embedding, embeddingId }. */
    async recognize(frames, { aspect } = {}) {
      const p = prepareInput(frames, meta.input.contract, aspect); if (!p) return null;
      const hands = frames.filter(f => Number.isFinite(f[0]) || Number.isFinite(f[63])).length;
      const input = Object.fromEntries(Object.entries(p).map(([k, [data, dims]]) => [k, new ort.Tensor("float32", data, dims)]));
      const out = await session.run(input), logits = Float32Array.from(out.logits.data), embedding = Float32Array.from(out.embedding.data);
      for (const t of [...Object.values(input), ...Object.values(out)]) t.dispose?.();
      if (logits.length !== C + 1 || embedding.length !== D || !logits.every(Number.isFinite) || !embedding.every(Number.isFinite)) throw new Error("V4 returned invalid outputs");
      const decision = decide(logits, embedding, full);
      return { accepted: decision.status === "accepted" && hands >= policy.min_hand_frames ? decision.label : null, decision, embedding, embeddingId: meta.embedding.id };
    },
  };
}

/** Cosine similarity of two stored examples. Refuses to compare vectors from different embedding spaces, whatever their size. */
export function similarity(a, b) {
  if (!a.embeddingId || a.embeddingId !== b.embeddingId) throw new Error(`Cannot compare embeddings from ${a.embeddingId ?? "an unknown model"} and ${b.embeddingId ?? "an unknown model"}`);
  let d = 0, x = 0, y = 0; for (let i = 0; i < a.embedding.length; i++) { d += a.embedding[i] * b.embedding[i]; x += a.embedding[i] ** 2; y += b.embedding[i] ** 2; }
  return d / Math.sqrt(x * y || 1);
}

/** Move stored examples to `model` by recomputing them from their landmark clips. Examples without a clip, or without the camera's
 * `aspect` when the model needs it, are returned in `lost`, never converted: no mapping between two embedding spaces is attempted. Nothing is modified in place. */
export async function reembed(examples, model) {
  const moved = [], lost = [];
  for (const e of examples) {
    if (e.embeddingId === model.embeddingId) { moved.push(e); continue; }
    const r = e.clip?.length && (model.contract !== "clip4-3" || e.aspect) ? await model.recognize(e.clip, { aspect: e.aspect }) : null;
    if (r) moved.push({ ...e, embedding: r.embedding, embeddingId: r.embeddingId }); else lost.push(e);
  }
  return { moved, lost };
}
