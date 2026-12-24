/** Live V3.1 pipeline diagnostics, shown only in the developer/performance view (`?perf`).
 * Counts and the latest decision summary stay in memory on this device: nothing here is
 * uploaded or persisted, and no camera image or landmark data is included. */

export type AslV31DecisionStatus = "accepted" | "uncertain" | "unknown" | "too-few-hands";

export type AslV31Decision = {
  status: AslV31DecisionStatus;
  best: string;
  top3: { label: string; p: number }[];
  pTop1: number;
  pUnknown: number;
  proto: number | null;
  handFrames: number;
  /** Why Strict rejected the segment, in words a tester can act on; empty when accepted. */
  reason: string;
};

type Policy = { max_unknown: number; min_top1: number; min_margin: number | null; min_proto: number; min_hand_frames: number };

/** Explain a V3.1 policy decision with the same order of checks as engine-v3/web/decision.mjs. */
export function describeDecision(input: {
  status: string; best: string; top5: { label: string; p: number }[];
  scores: { p_top1: number; margin: number; p_unknown: number; proto_cos: number | null };
}, policy: Policy, handFrames: number): AslV31Decision {
  const { p_top1: pTop1, margin, p_unknown: pUnknown, proto_cos: proto } = input.scores;
  const fixed = (value: number) => value.toFixed(2);
  let status = input.status as AslV31DecisionStatus;
  let reason = "";
  if (handFrames < policy.min_hand_frames) {
    status = "too-few-hands";
    reason = `only ${handFrames} hand frame${handFrames === 1 ? "" : "s"} in the sign (needs ${policy.min_hand_frames})`;
  } else if (status === "unknown" && pUnknown >= policy.max_unknown) {
    reason = `looks like an unsupported sign (unknown score ${fixed(pUnknown)} ≥ ${fixed(policy.max_unknown)})`;
  } else if (status === "uncertain" && pTop1 < policy.min_top1) {
    reason = `not confident (top score ${fixed(pTop1)} < ${fixed(policy.min_top1)})`;
  } else if (status === "uncertain") {
    reason = `two signs too close (margin ${fixed(margin)} < ${fixed(policy.min_margin ?? 0)})`;
  } else if (status === "unknown") {
    reason = `unlike training examples of ${input.best} (similarity ${fixed(proto ?? 0)} < ${fixed(policy.min_proto)})`;
  }
  return { status, best: input.best, top3: input.top5.slice(0, 3), pTop1, pUnknown, proto, handFrames, reason };
}

export type AslV31Diagnostics = {
  observations: number;
  handFrames: number;
  shoulderFrames: number;
  segmentsOpened: number;
  segmentsCompleted: number;
  segmentsCapped: number;
  segmentsTooFewHands: number;
  /** Completed segments discarded on expiry, overload or evidence reset. */
  segmentsSkipped: number;
  queueDepth: number;
  queuePeak: number;
  queueExpired: number;
  queueOverflow: number;
  trackingResets: number;
  lastObservedHands: number | null;
  model: "not-started" | "loading" | "ready" | "failed";
  modelError: string;
  /** The file that answers now: Standard starts on the small one (ASL_V31_QUICK_START_FILE). */
  weights?: string | null;
  inferences: number;
  inferenceFailures: number;
  lastInferenceMs: number | null;
  decisions: Record<AslV31DecisionStatus, number>;
  /** Continuous decoding: whether it is running, movements decoded as phrases, window batches and signs found. */
  continuous: boolean;
  phrases: number;
  phraseBatches: number;
  phraseBatchesDropped: number;
  phraseSigns: number;
  suggestionsPosted: number;
  /** Accepted results discarded because the next movement had already moved on. */
  suggestionsStale: number;
  lastDecision: (AslV31Decision & { ageMs: number }) | null;
};

export function emptyAslV31Diagnostics(): AslV31Diagnostics {
  return { observations: 0, handFrames: 0, shoulderFrames: 0, segmentsOpened: 0, segmentsCompleted: 0, segmentsCapped: 0,
    segmentsTooFewHands: 0, segmentsSkipped: 0, queueDepth: 0, queuePeak: 0, queueExpired: 0, queueOverflow: 0,
    trackingResets: 0, lastObservedHands: null, model: "not-started", modelError: "", inferences: 0, inferenceFailures: 0,
    lastInferenceMs: null, decisions: { accepted: 0, uncertain: 0, unknown: 0, "too-few-hands": 0 },
    continuous: false, phrases: 0, phraseBatches: 0, phraseBatchesDropped: 0, phraseSigns: 0,
    suggestionsPosted: 0, suggestionsStale: 0, lastDecision: null };
}

/** What the page did with the worker's suggestions (counted on the main thread). */
export type AslV31UiCounts = { received: number; ignored: number; shown: number; added: number; spoken: number };

/** The first stage that is not working, phrased as one thing the tester can do. */
export function aslV31Hint(d: AslV31Diagnostics, ui: AslV31UiCounts, trackedFrames: number): string {
  if (d.model === "failed") return `Model failed to start: ${d.modelError || "unknown error"}. Reload the page.`;
  if (trackedFrames === 0 || d.observations === 0) return "No camera frames have reached recognition yet.";
  if (d.handFrames === 0) return "No hands detected. Add light in front of you and keep both hands inside the picture.";
  if (d.segmentsOpened === 0) return "No sign started. Raise your signing hand to chest height to begin a sign.";
  if (d.segmentsCompleted === 0 && d.segmentsTooFewHands === 0) {
    if (d.shoulderFrames === 0) return "Signs never finish and shoulders are not visible. Sit back so both shoulders are in view, then lower or remove your hands between signs.";
    return d.segmentsCapped ? "Signs run together. After each sign, lower your hands below your chest for half a second."
      : "A sign is in progress. Lower your hands below your chest for half a second to finish it.";
  }
  if (d.segmentsCompleted === 0) return "Signs were too short to track. Sign a little more slowly with your hand facing the camera.";
  if (d.model !== "ready" && d.inferences === 0) return "Recognition model is still loading.";
  if (d.inferences === 0) return "Completed signs are waiting for the model.";
  if (d.decisions.accepted === 0) {
    const last = d.lastDecision;
    return last ? `The model ran ${d.inferences}× but Strict rejected every sign. Last: ${last.reason}.`
      : `The model ran ${d.inferences}× but Strict rejected every sign.`;
  }
  if (ui.received < d.suggestionsPosted) return "Some suggestions did not reach the page (tab hidden or camera stopped).";
  if (ui.received > ui.shown + ui.ignored) return "A suggestion arrived but was not displayed.";
  return "Pipeline healthy. Accepted suggestions need “Add to transcript” before they are added or spoken.";
}

export function formatAslV31Diagnostics(d: AslV31Diagnostics, ui: AslV31UiCounts, trackedFrames: number, delegate: string | null) {
  const last = d.lastDecision;
  const lastLine = last
    ? `Last decision ${(last.ageMs / 1000).toFixed(0)} s ago: ${last.status}${last.reason ? ` — ${last.reason}` : ""}. `
      + `Top: ${last.top3.map(item => `${item.label} ${item.p.toFixed(2)}`).join(", ")}`
      + (d.lastObservedHands == null ? "" : ` · hand frames ${d.lastObservedHands} observed, ${last.handFrames} resampled`)
    : "No model decision yet.";
  return [
    `Tracking ${trackedFrames} frames (${delegate ?? "?"}) · to recognizer ${d.observations} · hands ${d.handFrames} · shoulders ${d.shoulderFrames} · timing resets ${d.trackingResets}`,
    `Signs started ${d.segmentsOpened} · completed ${d.segmentsCompleted} · capped at 4 s ${d.segmentsCapped} · too short ${d.segmentsTooFewHands} · skipped ${d.segmentsSkipped} · queued ${d.queueDepth} (peak ${d.queuePeak}, expired ${d.queueExpired}, overflow ${d.queueOverflow})`,
    `Model ${d.model}${d.modelError ? ` (${d.modelError})` : ""}${d.weights ? ` (${d.weights})` : ""} · runs ${d.inferences}${d.lastInferenceMs === null ? "" : ` (${d.lastInferenceMs.toFixed(0)} ms)`} · failures ${d.inferenceFailures}`,
    `Strict: accepted ${d.decisions.accepted} · uncertain ${d.decisions.uncertain} · unknown ${d.decisions.unknown} · too few hands ${d.decisions["too-few-hands"]}`,
    `Continuous signing ${d.continuous ? "on" : "off"} · phrases ${d.phrases} · window batches ${d.phraseBatches} (dropped ${d.phraseBatchesDropped}) · signs ${d.phraseSigns}`,
    `Suggestions sent ${d.suggestionsPosted} · stale ${d.suggestionsStale} · received ${ui.received} · shown ${ui.shown} · added ${ui.added} · spoken ${ui.spoken}`,
    lastLine,
    `Next step: ${aslV31Hint(d, ui, trackedFrames)}`,
  ];
}
