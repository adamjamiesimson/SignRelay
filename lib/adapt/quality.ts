import { hasHand, signingEvidence } from "../../engine-v3/web/preprocess.mjs";
import { CLIP_FPS, handSpan, LEFT_SHOULDER, observed, RIGHT_SHOULDER, type LandmarkClip } from "./clip";
import { DESCRIPTOR_VALUES, HAND_VALUES, type Descriptor } from "./descriptor";
import type { Movement, QualityCode } from "./types";

export type QualityIssue = {
  code: QualityCode;
  /** "block": cannot be saved. "warn": the user may keep it after reading the message. */
  severity: "block" | "warn";
  message: string;
};
export type QualityMetrics = {
  durationMs: number;
  handFrames: number;
  /** Share of frames between the first and last visible hand that show a hand. */
  handVisibility: number;
  longestGapMs: number;
  bodyVisibility: number;
  /** How far the hand travels plus how much its shape changes in the middle of the sign. */
  motion: number;
};
export type QualityReport = { ok: boolean; issues: QualityIssue[]; metrics: QualityMetrics };

/** Limits come from development-signer recordings (docs/adapt/EVALUATION.md#quality-checks). */
export const QUALITY = {
  minDurationMs: 250, maxDurationMs: 4000, minHandFrames: 4,
  blockVisibility: 0.5, warnVisibility: 0.7, warnGapMs: 400,
  staticMotion: 0.35,
} as const;

/** Movement in the middle 60 % of the sign, so raising and lowering the hands does not count. */
export function coreMotion(descriptor: Descriptor) {
  const rows = descriptor.rows.slice(Math.floor(descriptor.rows.length * 0.2), Math.ceil(descriptor.rows.length * 0.8));
  let most = 0;
  for (let hand = 0; hand < DESCRIPTOR_VALUES; hand += HAND_VALUES) {
    const seen = rows.filter(row => row[hand]);
    if (seen.length < 3) continue;
    const range = (index: number) => {
      const values = seen.map(row => row[hand + index]).sort((a, b) => a - b);
      const trim = Math.floor(values.length * 0.1);
      return values[values.length - 1 - trim] - values[trim];
    };
    let shape = 0;
    for (const tip of [4, 8, 12, 16, 20]) shape += Math.hypot(range(1 + tip * 2), range(2 + tip * 2)) / 5;
    most = Math.max(most, Math.hypot(range(1), range(2)) + shape * 0.5);
  }
  return most;
}

export function measure(clip: LandmarkClip, descriptor: Descriptor | null): QualityMetrics {
  const first = clip.findIndex(hasHand);
  if (first < 0) return { durationMs: 0, handFrames: 0, handVisibility: 0, longestGapMs: 0, bodyVisibility: 0, motion: 0 };
  let last = clip.length - 1;
  while (!hasHand(clip[last])) last--;
  const span = clip.slice(first, last + 1);
  let gap = 0, longest = 0, visible = 0;
  for (const frame of span) { if (hasHand(frame)) { visible++; gap = 0; } else longest = Math.max(longest, ++gap); }
  const step = 1000 / CLIP_FPS;
  return { durationMs: Math.round((span.length - 1) * step), handFrames: visible, handVisibility: visible / span.length, longestGapMs: Math.round(longest * step),
    bodyVisibility: span.filter(frame => observed(frame, LEFT_SHOULDER) && observed(frame, RIGHT_SHOULDER)).length / span.length,
    motion: descriptor ? coreMotion(descriptor) : 0 };
}

/**
 * Checks on one recording by itself. `rawEnds` is false when the clip was already cut at
 * rest by the segmenter, so its ends cannot tell whether the sign was cut off.
 */
export function assessRecording(clip: LandmarkClip, descriptor: Descriptor | null, movement: Movement = "auto", rawEnds = true): QualityReport {
  const metrics = measure(clip, descriptor), issues: QualityIssue[] = [];
  const add = (code: QualityCode, severity: QualityIssue["severity"], message: string) => issues.push({ code, severity, message });
  if (!metrics.handFrames || !descriptor) {
    add("no-hands", "block", "No hands were visible. Move back so your hands and shoulders fit in the picture.");
    return { ok: false, issues, metrics };
  }
  if (metrics.handFrames < QUALITY.minHandFrames || metrics.durationMs < QUALITY.minDurationMs) {
    add("too-short", "block", "That was too short to learn from. Sign at your normal speed and hold the end for a moment.");
  } else if (metrics.durationMs > QUALITY.maxDurationMs) {
    add("too-long", "block", "That recording is longer than one sign. Record a single sign, then rest your hands.");
  }
  if (metrics.handVisibility < QUALITY.blockVisibility) add("landmark-loss", "block", "Your hands were lost for more than half of the sign. Try brighter light or a plainer background.");
  else if (metrics.handVisibility < QUALITY.warnVisibility || metrics.longestGapMs > QUALITY.warnGapMs) {
    add("landmark-loss", "warn", "Your hands were lost for part of the sign. Another take may work better.");
  }
  if (rawEnds && clip.length > 1) {
    const span = handSpan(clip);
    const starts = signingEvidence(clip[0]), ends = signingEvidence(clip[clip.length - 1]);
    if (span.length && (starts || ends)) add("cut-off", "warn", starts && ends ? "The recording started and stopped while you were signing. Begin and end with your hands lowered."
      : starts ? "The start of the sign may be missing. Begin with your hands lowered." : "The end of the sign may be missing. Finish by lowering your hands.");
  }
  if (movement === "moving" && metrics.motion < QUALITY.staticMotion) add("low-motion", "warn", "Very little movement was visible, but this sign is set as a moving sign.");
  if (movement === "static" && metrics.motion > QUALITY.staticMotion * 2) add("unexpected-motion", "warn", "Your hand moved a lot, but this sign is set as a held handshape.");
  return { ok: !issues.some(issue => issue.severity === "block"), issues, metrics };
}
