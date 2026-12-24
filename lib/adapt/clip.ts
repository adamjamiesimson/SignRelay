import { FPS, hasHand, N_POINTS, PAD, POSE, resampleTo15Hz, TMAX } from "../../engine-v3/web/preprocess.mjs";
import type { VisionFrame } from "../vision-types";

/**
 * One performed sign: 15 Hz frames in the Engine V3 layout (86 points x 3, aspect-corrected,
 * NaN = not observed). Every Adapt component exchanges this type, so any tracker that can
 * fill it can teach and match signs.
 */
export type LandmarkClip = Float32Array[];

/** Two hands and 13 upper-body points. Face mesh points are never kept. */
export const STORED_POINTS = 55;
export const CLIP_FPS = FPS;
export const MAX_CLIP_FRAMES = TMAX;
export const LEFT_SHOULDER = 42 + POSE.indexOf(11);
export const RIGHT_SHOULDER = 42 + POSE.indexOf(12);
const FRAME_VALUES = N_POINTS * 3;
const STORED_VALUES = STORED_POINTS * 3;

export const observed = (frame: Float32Array, point: number) => Number.isFinite(frame[point * 3])
  && Number.isFinite(frame[point * 3 + 1]);

/**
 * Landmark features for a tracked camera frame. V3.1 tracking already provides them.
 * Other language workspaces provide normalised points, so the video's aspect ratio
 * (width / height) is needed to undo the per-axis normalisation.
 */
export function frameFeatures(frame: VisionFrame, aspect = 4 / 3): Float32Array {
  if (frame.aslV3Features?.length === FRAME_VALUES) return frame.aslV3Features;
  const out = new Float32Array(FRAME_VALUES).fill(NaN);
  const ax = aspect >= 1 ? 1 : aspect, ay = aspect >= 1 ? 1 / aspect : 1;
  const put = (index: number, point: { x: number; y: number; z: number }) => {
    out[index * 3] = point.x * ax; out[index * 3 + 1] = point.y * ay; out[index * 3 + 2] = point.z;
  };
  const used = [false, false];
  for (const hand of frame.hands) {
    if (hand.landmarks.length !== 21) continue;
    let slot = hand.handedness === "Left" ? 0 : 1;
    if (used[slot] && hand.handedness === "Unknown") slot = 0;
    if (used[slot]) continue;
    used[slot] = true;
    hand.landmarks.forEach((point, joint) => put(slot * 21 + joint, point));
  }
  if (frame.pose.length > 16) POSE.forEach((source: number, index: number) => {
    if ((frame.pose[source].visibility ?? 1) >= 0.5) put(42 + index, frame.pose[source]);
  });
  return out;
}

/** Resample irregular camera frames onto the 15 Hz grid, exactly as V3.1 recognition does. */
export function clipFromFrames(frames: VisionFrame[], aspect?: number): LandmarkClip {
  return resampleTo15Hz(frames.map(frame => ({ t: frame.timestamp, f: frameFeatures(frame, aspect) })));
}

/** Frames from just before the first to just after the last visible hand (V3.1's own rule). */
export function handSpan(clip: LandmarkClip): LandmarkClip {
  const first = clip.findIndex(hasHand);
  if (first < 0) return [];
  let last = clip.length - 1;
  while (!hasHand(clip[last])) last--;
  return clip.slice(Math.max(0, first - PAD), Math.min(clip.length, last + PAD + 1));
}

/** Of the frames that show a hand, the share that show both. */
export function bothHands(clip: LandmarkClip): number {
  const seen = clip.filter(hasHand);
  return seen.length ? seen.filter(frame => observed(frame, 0) && observed(frame, 21)).length / seen.length : 0;
}

/** Uniform nearest-frame sampling, identical to prepareClip's rule. */
function sample<T>(items: T[], count: number): T[] {
  if (items.length <= count) return items;
  return Array.from({ length: count }, (_, k) => items[Math.floor(k * (items.length - 1) / Math.max(count - 1, 1) + 0.5)]);
}

/** Stored form: int16 fixed point, about 16 KB for the longest sign. No pixels, no face mesh. */
export type PackedClip = { frames: number; durationMs: number; data: Int16Array };
const SCALE = 8192;
const MISSING = -32768;

export function packClip(clip: LandmarkClip): PackedClip {
  const span = handSpan(clip);
  const frames = sample(span, MAX_CLIP_FRAMES);
  const data = new Int16Array(frames.length * STORED_VALUES);
  frames.forEach((frame, t) => {
    for (let k = 0; k < STORED_VALUES; k++) {
      const value = frame[k];
      data[t * STORED_VALUES + k] = Number.isFinite(value) ? Math.max(-32767, Math.min(32767, Math.round(value * SCALE))) : MISSING;
    }
  });
  return { frames: frames.length, durationMs: Math.round(Math.max(0, span.length - 1) * 1000 / FPS), data };
}

export function unpackClip(packed: PackedClip): LandmarkClip {
  return Array.from({ length: packed.frames }, (_, t) => {
    const frame = new Float32Array(FRAME_VALUES).fill(NaN);
    for (let k = 0; k < STORED_VALUES; k++) {
      const value = packed.data[t * STORED_VALUES + k];
      if (value !== MISSING) frame[k] = value / SCALE;
    }
    return frame;
  });
}

export function validPackedClip(value: unknown): value is PackedClip {
  const clip = value as PackedClip | null;
  return !!clip && typeof clip === "object" && Number.isInteger(clip.frames) && clip.frames > 0 && clip.frames <= MAX_CLIP_FRAMES
    && Number.isFinite(clip.durationMs) && clip.durationMs >= 0 && clip.durationMs <= 60_000
    && clip.data instanceof Int16Array && clip.data.length === clip.frames * STORED_VALUES;
}
