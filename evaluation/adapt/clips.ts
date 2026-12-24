import { readFileSync } from "node:fs";
import * as ort from "onnxruntime-web/wasm";
import { createAslV31Embedder } from "../../lib/adapt/asl-v31-embedder";
import type { VisionFrame } from "../../lib/vision-types";

export type ClipInfo = { signer: string; label: string; role: "enrol" | "test" | "untaught" | "unknown"; order: number; known_to_general: boolean;
  confusable: boolean; new_day: boolean; key: string; offset: number; frames: number; width: number; height: number };

/** Raw extracted landmarks as the browser tracker would deliver them, at 15 Hz. */
export function openRecordings(prefix: string) {
  const raw = readFileSync(prefix + ".bin");
  const values = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  const clips: ClipInfo[] = JSON.parse(readFileSync(prefix + ".json", "utf8")).clips;
  const visionFrames = (clip: ClipInfo): VisionFrame[] => Array.from({ length: clip.frames }, (_, t) => {
    const at = (p: number) => { const o = ((clip.offset + t) * 75 + p) * 4; return { x: values[o], y: values[o + 1], z: values[o + 2], visibility: values[o + 3] }; };
    const hands = [0, 1].filter(slot => Number.isFinite(at(slot * 21).x)).map(slot => ({
      landmarks: Array.from({ length: 21 }, (_, j) => at(slot * 21 + j)), handedness: slot ? "Right" as const : "Left" as const, gesture: "None", gestureScore: 0 }));
    return { timestamp: t * 1000 / 15, hands, face: [], pose: Number.isFinite(at(42).x) ? Array.from({ length: 33 }, (_, j) => at(42 + j)) : [] };
  });
  return { clips, visionFrames };
}

const dir = "public/models/asl-v31/";
export const openEmbedder = () => { ort.env.wasm.numThreads = 1; return createAslV31Embedder({ model: readFileSync(dir + "model.onnx"), meta: readFileSync(dir + "meta.json", "utf8"), policy: readFileSync(dir + "policy-strict.json", "utf8") }); };
