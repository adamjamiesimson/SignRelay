/// <reference lib="webworker" />

import type { CalibrationTemplate, VisionFrame, WorkerInput, WorkerMessage } from "@/lib/vision-types";
import { shouldConfirm } from "@/lib/decoder";
import { templatesForLanguage } from "@/lib/personalized-recognition";
import { analyzeAslStarter } from "@/lib/asl-starter-recognition";
import { analyzeSignMotion } from "@/lib/sign-motion";
import { analyzeGenericSignMotion } from "@/lib/asl100-runtime";
import { recognizeAsl1000 } from "@/lib/asl1000-runtime";
import { prepareIsl263, recognizeIsl263 } from "@/lib/isl263-runtime";
import { prepareBsl1064, recognizeBsl1064 } from "@/lib/bsl1064-runtime";
import { prepareLse300, recognizeLse300 } from "@/lib/lse300-runtime";
import { TemplateMatchingClient, type TemplatePrediction } from "@/lib/template-matching-client";
import { validHand } from "@/lib/asl-starter-recognition";
import { MODEL_ADAPTERS, type LanguageId } from "@/lib/model-adapters";
import { MAX_TRACKING_GAP_MS, trackingGapLimit } from "@/lib/frame-timing";
import { AslV31Segmenter } from "@/lib/asl-v31-segmenter";
import { hasHand } from "@/engine-v3/web/preprocess.mjs";
import { aslV31Text, recognizeAslV31, aslV31Weights, scoreAslV31Windows, upgradeAslV31Model, warmAslV31Model, type AslV31Tuning } from "@/lib/asl-v31-runtime";
import { affordableDurations, AslPhraseRecognizer } from "@/lib/asl-phrase-recognizer";
import type { PhraseSign } from "@/lib/asl-phrase-decoder";
import { ASL_CONTINUOUS_DEFAULT, ASL_V31_MODEL_VERSION, ASL_V31_TUNING_DEFAULT, ASL_V31_TUNINGS } from "@/lib/asl-v31-assets.mjs";
import { emptyAslV31Diagnostics, type AslV31Diagnostics } from "@/lib/asl-v31-diagnostics";

const CONFIDENCE_THRESHOLD = 0.62;
const COOLDOWN_MS = 2600;
const frames: VisionFrame[] = [];
let candidateLabel: string | null = null;
let candidateStreak = 0;
let candidateIsModel = false;
let candidateSource: "personal" | "starter" | "model" | undefined;
let lastConfirmation = { label: "", time: 0 };
let personalTemplates: CalibrationTemplate[] = [];
let activeLanguage: LanguageId = "asl";
let useAslV31 = false;
const v3Segmenter = new AslV31Segmenter();
let v3ModelReady = false;
let tuning: AslV31Tuning = ASL_V31_TUNING_DEFAULT;
// Continuous signing: replaces v3Segmenter once the model has shown that this device can score windows in time.
let continuousWanted = ASL_CONTINUOUS_DEFAULT;
let phrases: AslPhraseRecognizer | null = null;
let phrasesActive = false;
// One inference at a time. At >500 ms rest per boundary at most five fresh
// completions fit inside 2.5 s, even before accounting for the sign itself.
const V3_QUEUE_LIMIT = 5;
const queuedV3: { clip: Float32Array[]; observedHands?: number; closedAt: number; receivedAt: number; session?: number }[] = [];
// Developer diagnostics (?perf only): stage counters for the V3.1 path, kept in memory.
let currentSession: number | undefined;
let evidenceWanted = false; // opt-in: rejection messages and embeddings
let diagnosticsEnabled = false;
let diagnostics: AslV31Diagnostics = emptyAslV31Diagnostics();
let lastDecisionAt = 0;
const classifiers = { asl: recognizeAsl1000, bsl: recognizeBsl1064, isl: recognizeIsl263, lse: recognizeLse300 };
const loadedLanguages = new Set<LanguageId>();
const preparers = { bsl: prepareBsl1064, isl: prepareIsl263, lse: prepareLse300 };
const pending = new Map<LanguageId, { started: number; phase: "loading" | "inference"; controller: AbortController }>();
const MODEL_LOAD_TIMEOUT_MS = 400000;
const NORMAL_INFERENCE_TIMEOUT_MS = 20000;
const MAX_PREDICTION_AGE_MS = 2500;
let latestPrediction: Awaited<ReturnType<typeof recognizeAsl1000>> = null;
let predictionTimestamp = 0;
let predictionReceivedAt = 0;
let predictionVersion = 0;
let consumedPredictionVersion = 0;
let receivedFrames = 0;
let lastInferenceAt = -Infinity;
let modelGeneration = 0;
let modelProblem = false;
let retryAfter = 0;
let blockedStarter: string | null = null;
let starterSeenAt = 0;
const NEW_MOVEMENT_AFTER_WORD_MS = 600;
let evaluatedDeparture: number | undefined;
let handReturnedAfterConfirmation = true;
let handWasAbsent = false;

let latestPersonal: TemplatePrediction | null = null;
let personalTimestamp = 0;
let personalReceivedAt = 0;
let personalVersion = 0;
let consumedPersonalVersion = 0;
let hadPersonalTracking = false;
let personalProblem = false;
const personalMatcher = new TemplateMatchingClient("personal", (prediction, timestamp) => {
  latestPersonal = prediction;
  personalTimestamp = timestamp;
  personalReceivedAt = performance.now();
  personalVersion++;
  personalProblem = false;
}, () => { personalProblem = true; });
const pslMatcher = new TemplateMatchingClient("psl", (prediction, timestamp) => {
  if (activeLanguage !== "psl") return;
  latestPrediction = prediction as typeof latestPrediction;
  predictionTimestamp = timestamp;
  predictionReceivedAt = performance.now();
  predictionVersion++;
  modelProblem = false;
}, () => { modelProblem = true; });

function invalidatePersonal() {
  latestPersonal = null;
  personalMatcher.reset();
}

function invalidatePrediction() {
  latestPrediction = null;
  pslMatcher.reset();
  if (candidateIsModel) {
    candidateLabel = null;
    candidateStreak = 0;
  }
  modelGeneration += 1;
}

function resetEvidence() {
  v3Segmenter.reset();
  phrases?.reset();
  clearV3Queue();
  invalidatePersonal();
  frames.length = 0;
  receivedFrames = 0;
  lastInferenceAt = -Infinity;
  invalidatePrediction();
  candidateLabel = null;
  candidateStreak = 0;
  candidateIsModel = false;
  blockedStarter = null;
  starterSeenAt = 0;
  evaluatedDeparture = undefined;
  handReturnedAfterConfirmation = true;
  handWasAbsent = false;
  hadPersonalTracking = false;
  candidateSource = undefined;
}

function resetSession() {
  queuedV3.length = 0;
  diagnostics = { ...emptyAslV31Diagnostics(), model: v3ModelReady ? "ready" : "not-started" };
  v3Segmenter.resetStats();
  phrases?.resetStats();
  for (const request of pending.values()) request.controller.abort();
  pending.clear();
  resetEvidence();
  lastConfirmation = { label: "", time: 0 };
  modelProblem = false;
  retryAfter = 0;
  personalProblem = false;
}

function clearV3Queue() {
  diagnostics.segmentsSkipped += queuedV3.length;
  queuedV3.length = 0;
}

function expireV3(now: number) {
  const wall = performance.now();
  while (queuedV3.length && (now - queuedV3[0].closedAt > MAX_PREDICTION_AGE_MS
    || wall - queuedV3[0].receivedAt > MAX_PREDICTION_AGE_MS)) {
    queuedV3.shift();
    diagnostics.segmentsSkipped++;
    diagnostics.queueExpired++;
  }
}

const quality = ({ clip }: { clip: Float32Array[] }) => ({ frames: clip.length, handFrames: clip.filter(hasHand).length });

function postPhraseSigns(signs: readonly PhraseSign[], session: number | undefined) {
  const now = frames.at(-1)?.timestamp ?? 0;
  for (const sign of signs) {
    if (now - sign.end > MAX_PREDICTION_AGE_MS) { diagnostics.suggestionsStale++; continue; }
    diagnostics.suggestionsPosted++;
    diagnostics.phraseSigns++;
    self.postMessage({ type: "suggestion", session, gloss: sign.label, text: aslV31Text(sign.label), confidence: sign.confidence,
      timestamp: Date.now(), source: "model", modelVersion: ASL_V31_MODEL_VERSION, continuous: true,
      startedAt: sign.start, endedAt: sign.end,
    } satisfies WorkerMessage);
  }
}

/** Score the next batch of phrase windows. Shares the single inference slot with isolated signs, which go first. */
function submitPhrase(now: number) {
  const step = phrasesActive ? phrases!.next() : undefined;
  if (!step) return;
  const recognizer = phrases!;
  const request = { started: now, phase: "inference" as const, controller: new AbortController() };
  pending.set("asl", request);
  const session = currentSession, startedAt = performance.now();
  scoreAslV31Windows(step.windows.map(window => window.clip), { signal: request.controller.signal }).then(scores => {
    const elapsed = performance.now() - startedAt;
    const signs = recognizer.complete(step, scores, elapsed);
    if (request.controller.signal.aborted || session !== currentSession) return;
    diagnostics.phraseBatches++;
    diagnostics.lastInferenceMs = elapsed;
    modelProblem = false;
    postPhraseSigns(signs, session);
  }).catch(() => {
    recognizer.complete(step, null);
    if (request.controller.signal.aborted || session !== currentSession) return;
    diagnostics.inferenceFailures++;
    modelProblem = true;
    retryAfter = (frames.at(-1)?.timestamp ?? now) + 5000;
  }).finally(() => {
    if (pending.get("asl") !== request) return;
    pending.delete("asl");
    const latest = frames.at(-1);
    if (useAslV31 && latest) submitV3(latest.timestamp);
  });
}

// Standard answers with the small weights until its own have arrived. They are fetched once recognition runs, so that they
// never compete with what the first answer needs, and again later if that failed.
const UPGRADE_DELAY_MS = 3000, UPGRADE_RETRY_MS = 60000;
let upgradeAt = Infinity;
function upgradeWeights() {
  if (!v3ModelReady || performance.now() < upgradeAt) return;
  upgradeAt = Infinity;
  upgradeAslV31Model(tuning).catch(() => { upgradeAt = performance.now() + UPGRADE_RETRY_MS; });
}

function submitV3(now: number) {
  if (pending.has("asl") || now < retryAfter) return;
  expireV3(now);
  const segment = v3ModelReady ? queuedV3.shift() : undefined;
  if (v3ModelReady && !segment) { submitPhrase(now); return; }

  const request = { started: now, phase: (segment ? "inference" : "loading") as "inference" | "loading", controller: new AbortController() };
  pending.set("asl", request);
  const generation = modelGeneration;
  const startedAt = performance.now();
  if (!segment) diagnostics.model = "loading";
  const task = segment
    ? recognizeAslV31(segment.clip, { signal: request.controller.signal, tuning, embedding: evidenceWanted, onDecision: decision => {
      if (generation !== modelGeneration || request.controller.signal.aborted) return;
      diagnostics.inferences++;
      diagnostics.lastObservedHands = segment.observedHands ?? null;
      diagnostics.lastInferenceMs = performance.now() - startedAt;
      diagnostics.decisions[decision.status]++;
      diagnostics.lastDecision = { ...decision, ageMs: 0 };
      lastDecisionAt = performance.now();
      if (evidenceWanted && decision.status !== "accepted") self.postMessage({ type: "rejection", session: segment.session, timestamp: Date.now(),
        modelVersion: ASL_V31_MODEL_VERSION, status: decision.status, reason: decision.reason, endedAt: segment.closedAt,
        candidates: decision.top3.map(({ label, p }) => ({ label, confidence: p })), landmarkQuality: quality(segment),
      } satisfies WorkerMessage);
    } })
    : warmAslV31Model(tuning).then(msPerWindow => {
      if (pending.get("asl") !== request) return;
      v3ModelReady = true;
      phrases = msPerWindow > 0 && affordableDurations(msPerWindow).length ? new AslPhraseRecognizer(msPerWindow) : null;
      diagnostics.model = "ready";
      diagnostics.modelError = "";
      upgradeAt = performance.now() + UPGRADE_DELAY_MS;
    });

  task.then(prediction => {
    if (generation !== modelGeneration || request.controller.signal.aborted) return;
    modelProblem = false;
    if (!prediction || !segment) return;
    if ((frames.at(-1)?.timestamp ?? now) - segment.closedAt > MAX_PREDICTION_AGE_MS
      || performance.now() - segment.receivedAt > MAX_PREDICTION_AGE_MS) {
      diagnostics.suggestionsStale++;
      return;
    }
    diagnostics.suggestionsPosted++;
    self.postMessage({ type: "suggestion", session: segment.session, gloss: prediction.label, text: prediction.text,
      confidence: prediction.confidence, timestamp: Date.now(), source: "model", modelVersion: ASL_V31_MODEL_VERSION,
      endedAt: segment.closedAt, landmarkQuality: quality(segment), ...(prediction.embedding ? { embedding: prediction.embedding } : {}), ...(prediction.candidates ? { candidates: prediction.candidates } : {}),
    } satisfies WorkerMessage);
  }).catch(error => {
    if (generation !== modelGeneration || request.controller.signal.aborted) return;
    if (segment) diagnostics.inferenceFailures++;
    else {
      diagnostics.model = "failed";
      diagnostics.modelError = error instanceof Error ? error.message : String(error);
    }
    modelProblem = true;
    retryAfter = (frames.at(-1)?.timestamp ?? now) + 5000;
  }).finally(() => {
    // Session resets and timeouts detach the request. A tracking gap may
    // invalidate its prediction but leave newer work in the same session.
    if (pending.get("asl") !== request) return;
    pending.delete("asl");
    const latest = frames.at(-1);
    if (useAslV31 && latest && (queuedV3.length || phrasesActive)) submitV3(latest.timestamp);
  });
}

/** The isolated segmenter, or the phrase decoder once it is available and no movement is in progress. */
function observeV3(now: number, features: Float32Array | undefined, session: number | undefined) {
  if (phrasesActive && phrases) {
    const seen = phrases.observe(now, features);
    postPhraseSigns(seen.signs, session);
    if (!phrases.capable && seen.reason !== "moving") { phrases.reset(); phrasesActive = false; }
    return seen;
  }
  const seen = v3Segmenter.observe(now, features);
  if (continuousWanted && phrases?.capable && seen.reason !== "moving" && !seen.clip) {
    v3Segmenter.reset();
    phrases.reset();
    phrasesActive = true;
  }
  return seen;
}

function diagnosticsSnapshot(): AslV31Diagnostics {
  const { opened, completed, capped, tooFewHands } = v3Segmenter.stats;
  const p = phrases?.segmentStats;
  return { ...diagnostics, weights: aslV31Weights(), continuous: phrasesActive, phrases: p?.phrases ?? 0, phraseBatchesDropped: phrases?.stats.droppedBatches ?? 0, segmentsOpened: opened + (p?.opened ?? 0), segmentsCompleted: completed + (p?.completed ?? 0), segmentsCapped: capped, segmentsTooFewHands: tooFewHands + (p?.tooFewHands ?? 0),
    queueDepth: queuedV3.length, decisions: { ...diagnostics.decisions },
    lastDecision: diagnostics.lastDecision && { ...diagnostics.lastDecision, ageMs: performance.now() - lastDecisionAt } };
}

self.onmessage = async (event: MessageEvent<WorkerInput>) => {
  currentSession = event.data.session;
  if (event.data.type === "templates") {
    activeLanguage = event.data.language;
    useAslV31 = activeLanguage === "asl" && event.data.aslEngine === "v3.1";
    diagnosticsEnabled = event.data.diagnostics === true;
    evidenceWanted = event.data.evidence === true;
    const nextTuning = event.data.aslTuning ?? ASL_V31_TUNING_DEFAULT;
    if (nextTuning !== tuning) { tuning = nextTuning; v3ModelReady = false; phrases = null; }
    // Continuous decoding was built and measured on the improved tuning only.
    continuousWanted = tuning === "improved" && (event.data.aslContinuous ?? ASL_CONTINUOUS_DEFAULT);
    phrasesActive = false;
    personalTemplates = templatesForLanguage(event.data.templates, activeLanguage);
    resetSession();
    personalMatcher.configure(personalTemplates);
    return;
  }
  // The camera is being asked for: load now, so that waiting for the person and downloading happen at the same time.
  if (event.data.type === "prepare") {
    self.postMessage({ type: "preparing", session: event.data.session } satisfies WorkerMessage);
    if (useAslV31) submitV3(event.data.timestamp);
    else {
      const language = activeLanguage;
      preparers[language as keyof typeof preparers]?.().then(() => { loadedLanguages.add(language); }).catch(() => { /* The first sign tries again and reports it. */ });
    }
    return;
  }
  if (event.data.type === "reset") { resetSession(); return; }

  const now = event.data.frame.timestamp;
  const previousFrame = frames.at(-1);
  if (previousFrame) {
    const gap = now - previousFrame.timestamp;
    // Preserve the cooldown across a forward pause, but never combine motion
    // or prediction evidence from before that pause with fresh observations.
    if (gap < 0) resetSession();
    // V3.1 interpolates over short gaps and needs 500 ms without a hand to end a sign, so the improved tuning does not
    // let a brief stall throw the whole sign away. Everything else keeps the stricter limit.
    else if (gap === 0 || gap > (useAslV31 && ASL_V31_TUNINGS[tuning].bridgesStalls ? MAX_TRACKING_GAP_MS : trackingGapLimit([...frames.slice(-12), event.data.frame]))) {
      if (useAslV31) diagnostics.trackingResets++;
      resetEvidence();
    }
  }
  for (const [language, request] of pending) {
    const deadline = request.phase === "loading" ? MODEL_LOAD_TIMEOUT_MS : NORMAL_INFERENCE_TIMEOUT_MS;
    if (now - request.started < deadline) continue;
    if (request.phase === "loading") {
      request.controller.abort(); pending.delete(language);
      modelProblem = true; retryAfter = now + 30000;
      if (language === "asl" && useAslV31) {
        diagnostics.model = "failed";
        diagnostics.modelError = "model did not finish loading";
      }
    } else {
      request.controller.abort(); invalidatePrediction(); pending.clear();
      self.postMessage({ type: "fault", session: event.data.session,
        message: "The research model stopped responding. Restarting recognition…",
      } satisfies WorkerMessage);
      return;
    }
  }
  receivedFrames += 1;
  frames.push(event.data.frame);
  while (frames.length > (activeLanguage === "asl" ? 120 : 80)) frames.shift();
  const hasHand = event.data.frame.hands.some(validHand);
  if (hasHand && handWasAbsent) handReturnedAfterConfirmation = true;
  handWasAbsent = !hasHand;
  if (!hasHand && hadPersonalTracking) invalidatePersonal();
  hadPersonalTracking = hasHand;
  if (latestPersonal && (now - personalTimestamp > MAX_PREDICTION_AGE_MS
    || performance.now() - personalReceivedAt > MAX_PREDICTION_AGE_MS)) latestPersonal = null;
  if (hasHand) personalMatcher.submit(frames);
  const personal = latestPersonal;
  const starterAnalysis = activeLanguage === "asl" && !useAslV31 ? analyzeAslStarter(frames) : null;
  const starter = starterAnalysis?.prediction ?? null;
  // The closed-set model can also label fist preparation YES. Require the
  // same completed wrist nod for automatic YES, while preserving personal
  // templates. Discard a rejected result so it cannot stall fresh inference.
  if (activeLanguage === "asl" && latestPrediction?.label.trim().toUpperCase() === "YES"
    && starter?.label !== "YES") invalidatePrediction();
  const v3Features = event.data.frame.aslV3Features;
  if (useAslV31 && v3Features) {
    diagnostics.observations++;
    if (hasHand) diagnostics.handFrames++;
    // V3.1 pose slots 7 and 8 hold the shoulders (pose landmarks 11 and 12).
    if (Number.isFinite(v3Features[(42 + 7) * 3]) && Number.isFinite(v3Features[(42 + 8) * 3])) diagnostics.shoulderFrames++;
  }
  const v3Motion = useAslV31 ? observeV3(now, v3Features, event.data.session) : null;
  const observed = activeLanguage === "asl" && !useAslV31 ? analyzeSignMotion(frames) : null;
  const startsInConfirmedTail = observed?.completion === "departure" && !handReturnedAfterConfirmation
    && observed.sequence[0].timestamp - lastConfirmation.time < NEW_MOVEMENT_AFTER_WORD_MS;
  const motion = startsInConfirmedTail ? { ready: false, sequence: [], reason: "hands" as const }
    : v3Motion ? { ready: Boolean(v3Motion.clip), sequence: [], reason: v3Motion.reason }
      : observed ?? { ...analyzeGenericSignMotion(frames), sequence: frames };
  const departureEnd = observed?.completion === "departure" && !startsInConfirmedTail
    ? observed.sequence.at(-1)?.timestamp : undefined;

  if (v3Motion) {
    // Keep acknowledging frames during loading and inference.
    if (v3Motion.clip) {
      expireV3(now);
      if (queuedV3.length >= V3_QUEUE_LIMIT) {
        queuedV3.shift();
        diagnostics.segmentsSkipped++;
        diagnostics.queueOverflow++;
      }
      queuedV3.push({ clip: v3Motion.clip, observedHands: v3Motion.observedHands,
        closedAt: now, receivedAt: performance.now(), session: event.data.session });
      diagnostics.queuePeak = Math.max(diagnostics.queuePeak, queuedV3.length);
    }
    submitV3(now);
    upgradeWeights();
  } else if (!motion.ready || starterAnalysis?.ambiguousOpenPalm) invalidatePrediction();
  else {
    if (latestPrediction && (now - predictionTimestamp > MAX_PREDICTION_AGE_MS
      || performance.now() - predictionReceivedAt > MAX_PREDICTION_AGE_MS)) invalidatePrediction();
    const language = activeLanguage;
    const classifier = language in classifiers ? classifiers[language as keyof typeof classifiers] : null;
    if (language === "psl" && frames.length >= 24 && receivedFrames % 6 === 0) pslMatcher.submit([...motion.sequence]);
    const cadence = language === "isl" ? 8 : 6;
    // Frame-count scheduling can skip the entire completion window on a slow
    // device. ASL needs fresh results while that movement is still available.
    const inferenceDue = language === "asl" ? now - lastInferenceAt >= 250 : receivedFrames % cadence === 0;
    const freshResult = latestPrediction && Number.isFinite(latestPrediction.confidence)
      && latestPrediction.confidence >= CONFIDENCE_THRESHOLD && consumedPredictionVersion !== predictionVersion;
    if (classifier && MODEL_ADAPTERS[language].status === "experimental"
      && frames.length >= (language === "asl" ? 6 : 24) && inferenceDue
      && (departureEnd === undefined || departureEnd !== evaluatedDeparture)
      && !freshResult && !pending.has(language) && now >= retryAfter) {
      const request = { started: now, phase: (language === "asl" ? "inference" : "loading") as "loading" | "inference", controller: new AbortController() };
      pending.set(language, request);
      lastInferenceAt = now;
      const generation = modelGeneration;
      const submittedAt = performance.now();
      classifier([...motion.sequence], { signal: request.controller.signal, onPhase: phase => {
        if (pending.get(language) !== request) return;
        request.phase = phase;
        if (phase === "inference") loadedLanguages.add(language);
        request.started = frames.at(-1)?.timestamp ?? now;
      } }).then((prediction) => {
        if (generation !== modelGeneration || request.controller.signal.aborted) return;
        if ((frames.at(-1)?.timestamp ?? now) - now > MAX_PREDICTION_AGE_MS
          || performance.now() - submittedAt > MAX_PREDICTION_AGE_MS) return;
        // A departed movement contains a fixed sequence. Re-running it would
        // produce the same result, including when the model abstains.
        if (departureEnd !== undefined) evaluatedDeparture = departureEnd;
        latestPrediction = prediction;
        predictionTimestamp = now;
        predictionReceivedAt = performance.now();
        predictionVersion += 1;
        modelProblem = false;
      }).catch(() => {
        if (generation !== modelGeneration || request.controller.signal.aborted) return;
        invalidatePrediction();
        modelProblem = true;
        retryAfter = (frames.at(-1)?.timestamp ?? now) + 5000;
      }).finally(() => { if (pending.get(language) === request) pending.delete(language); });
    }
  }

  const direct = personal ?? starter;
  if (direct?.label === blockedStarter) starterSeenAt = now;
  else if (now - starterSeenAt > 500) blockedStarter = null;
  const rawResult = direct?.label === blockedStarter ? null : direct ?? latestPrediction;
  const result = rawResult && Number.isFinite(rawResult.confidence) ? rawResult : null;
  const source = result ? result === personal ? "personal" : result === starter ? "starter" : "model" : undefined;
  const feedback = starterAnalysis?.ambiguousOpenPalm && !personal ? "This movement resembles more than one sign. Pause and try again."
    : personalProblem ? "Saved signs could not be checked. Retrying shortly…" : modelProblem
    ? activeLanguage === "asl" && !useAslV31
      ? "The research model could not run. Common ASL signs and saved personal signs are still available. Retrying shortly…"
      : "The research model could not run. Saved personal signs are still available. Retrying shortly…"
    : motion.reason === "hands" ? "Keep your signing hand in view. Tracking will resume automatically."
      : motion.reason === "moving" ? "Following your movement…"
        : result ? "Checking your sign…" : "Ready. Sign naturally, then pause briefly between words.";
  self.postMessage({ type: "analysis", session: event.data.session, frameId: event.data.frameId,
    state: frames.length < 6 ? "listening" : result ? "processing" : "uncertain",
    candidate: result?.label ?? null, confidence: result?.confidence ?? 0,
    bufferSize: frames.length, feedback,
    source, motionReason: motion.reason, ...((useAslV31 ? !v3ModelReady : activeLanguage in preparers && !loadedLanguages.has(activeLanguage) && !modelProblem) ? { preparing: true } : {}),
    ...(diagnosticsEnabled && useAslV31 ? { diagnostics: diagnosticsSnapshot() } : {}),
  } satisfies WorkerMessage);

  if (!result || result.confidence < CONFIDENCE_THRESHOLD) {
    candidateLabel = null;
    candidateStreak = 0;
    return;
  }
  if (result === latestPrediction) {
    // The WLASL model's measured precision on camera landmarks is too low
    // to write into the transcript. Its output stays in the candidate bar.
    if (activeLanguage === "asl") {
      consumedPredictionVersion = predictionVersion;
      candidateLabel = null;
      candidateStreak = 0;
      return;
    }
    if (consumedPredictionVersion === predictionVersion) return;
    consumedPredictionVersion = predictionVersion;
  }
  if (result === latestPersonal) {
    if (consumedPersonalVersion === personalVersion) return;
    consumedPersonalVersion = personalVersion;
  }
  candidateIsModel = result === latestPrediction;
  // Independent recognizers cannot lend each other confirmation evidence.
  if (candidateLabel === result.label && candidateSource === source) candidateStreak += 1;
  else { candidateLabel = result.label; candidateSource = source; candidateStreak = 1; }

  if (shouldConfirm({ confidence: result.confidence, threshold: CONFIDENCE_THRESHOLD,
    streak: candidateStreak, sameLabel: lastConfirmation.label === result.label,
    elapsedSinceLast: now - lastConfirmation.time, cooldown: COOLDOWN_MS,
  })) {
    self.postMessage({ type: "confirmed", session: event.data.session, text: result.text, gloss: result.label,
      confidence: result.confidence, timestamp: Date.now(),
      source,
    } satisfies WorkerMessage);
    lastConfirmation = { label: result.label, time: now };
    handReturnedAfterConfirmation = false;
    if (useAslV31) {
      if (phrasesActive) phrases?.suppressCurrentSegment();
      else v3Segmenter.suppressCurrentSegment();
      clearV3Queue();
    }
    if (activeLanguage === "asl" && !candidateIsModel) {
      blockedStarter = result.label;
      starterSeenAt = now;
    }
    invalidatePrediction();
    invalidatePersonal();
    candidateStreak = 0;
    if (activeLanguage === "asl") frames.length = 0;
    else frames.splice(0, Math.max(0, frames.length - 5));
  }
};

export {};
