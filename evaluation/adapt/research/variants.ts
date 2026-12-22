/**
 * Extra signals for the sprint 3.1 development experiments.   variants.mjs PREFIX NAME [part/parts]
 *   wrist  each hand is filed under left or right by the closer body-pose wrist instead of MediaPipe's label
 *   steady a lone hand keeps the side it has in most frames of the clip
 *   trim   the first and last eighth of the sign removed, to see whether the embedding is stable
 *   dtw    landmark distances from every tested recording to the same signer's teaching recordings
 */
import { writeFileSync } from "node:fs";
import * as ort from "onnxruntime-web/wasm";
import { clipFromFrames, handSpan, packClip, unpackClip } from "../../../lib/adapt/clip";
import { describe } from "../../../lib/adapt/descriptor";
import { dtwDistance } from "../../../lib/adapt/dtw";
import type { VisionFrame } from "../../../lib/vision-types";
import { openEmbedder, openRecordings } from "../clips";

const [prefix, name, part = "0/1"] = process.argv.slice(2), [index, parts] = part.split("/").map(Number);
ort.env.wasm.numThreads = 1;
const { clips, visionFrames } = openRecordings(prefix);
const flip = { Left: "Right", Right: "Left", Unknown: "Unknown" } as const;
let agree = 0, lone = 0;

function wristSides(frames: VisionFrame[]) {
  return frames.map(frame => {
    if (frame.pose.length < 17 || !frame.hands.length) return frame;
    // MediaPipe names hands as if the picture were mirrored, so its "Left" is the body's right hand here.
    const cost = (hand: VisionFrame["hands"][number], wrist: number) => Math.hypot(hand.landmarks[0].x - frame.pose[wrist].x, hand.landmarks[0].y - frame.pose[wrist].y);
    const side = (hand: VisionFrame["hands"][number]) => cost(hand, 15) - cost(hand, 16);
    if (frame.hands.length === 1) {
      const handedness = side(frame.hands[0]) > 0 ? MATCH : flip[MATCH]; lone++;
      if (handedness === frame.hands[0].handedness) agree++;
      return { ...frame, hands: [{ ...frame.hands[0], handedness }] };
    }
    const [a, b] = frame.hands, first = side(a) > side(b);
    return { ...frame, hands: [{ ...a, handedness: first ? MATCH : flip[MATCH] }, { ...b, handedness: first ? flip[MATCH] : MATCH }] };
  });
}
const MATCH: "Left" | "Right" = (process.env.RIGHT_WRIST_IS as "Left" | "Right") ?? "Right";

function steadySides(frames: VisionFrame[]) {
  const seen = frames.filter(frame => frame.hands.length), left = seen.filter(frame => frame.hands.some(hand => hand.handedness === "Left")).length;
  const right = seen.filter(frame => frame.hands.some(hand => hand.handedness === "Right")).length, side = left > right ? "Left" as const : "Right" as const;
  if (seen.filter(frame => frame.hands.length > 1).length > seen.length * 0.15) return frames;
  return frames.map(frame => frame.hands.length === 1 ? { ...frame, hands: [{ ...frame.hands[0], handedness: side }] } : frame);
}

const live = (clip: (typeof clips)[number], change = (frames: VisionFrame[]) => frames) => clipFromFrames(change(visionFrames(clip)), clip.width / clip.height);
if (name === "dtw") {
  const shapes = clips.map(clip => describe(unpackClip(packClip(live(clip))))), rows: number[][] = [];
  clips.forEach((clip, i) => { if (clip.role !== "enrol") clips.forEach((other, j) => {
    if (other.role === "enrol" && other.signer === clip.signer && shapes[i] && shapes[j]) rows.push([i, j, dtwDistance(shapes[i], shapes[j])]);
  }); });
  writeFileSync(`${prefix}.dtw.bin`, Buffer.from(Float32Array.from(rows.flat()).buffer));
  console.log("dtw", rows.length);
} else {
  const embedder = await openEmbedder(), out: { i: number; e: string; general: unknown }[] = [];
  for (const [i, clip] of clips.entries()) {
    if (i % parts !== index) continue;
    let frames = live(clip, name === "wrist" ? wristSides : name === "steady" ? steadySides : undefined);
    if (name === "trim") { const span = handSpan(frames), cut = Math.floor(span.length / 8); frames = span.slice(cut, span.length - cut); }
    const result = await embedder.embed(unpackClip(packClip(frames)));
    if (result) out.push({ i, e: Buffer.from(result.embedding.buffer).toString("base64"), general: result.general });
  }
  writeFileSync(`${prefix}.${name}.${index}.json`, JSON.stringify(out));
  console.log(name, out.length, lone ? `lone hands filed as MediaPipe does: ${(100 * agree / lone).toFixed(1)} %` : "");
}
