var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __require = /* @__PURE__ */ ((x2) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x2, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x2)(function(x2) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x2 + '" is not supported');
});
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// lib/decoder.ts
function shouldConfirm({
  confidence,
  threshold,
  streak,
  sameLabel,
  elapsedSinceLast,
  cooldown
}) {
  if (!Number.isFinite(confidence) || confidence < threshold || streak < 2) return false;
  return !sameLabel || elapsedSinceLast > cooldown;
}

// lib/frame-timing.ts
var MAX_TRACKING_GAP_MS = 750;
function trackingGapLimit(frames2) {
  const intervals = frames2.slice(-13).flatMap((frame, index, recent) => {
    const interval = index ? frame.timestamp - recent[index - 1].timestamp : 0;
    return interval > 0 && interval <= MAX_TRACKING_GAP_MS ? [interval] : [];
  }).sort((a, b) => a - b);
  const cadence = intervals[Math.floor(intervals.length / 2)] ?? 50;
  return Math.min(MAX_TRACKING_GAP_MS, Math.max(240, cadence * 2.5));
}
function recentContinuousFrames(frames2, duration, tracked) {
  const end = frames2.at(-1);
  if (!end || !Number.isFinite(end.timestamp) || tracked && !tracked(end)) return [];
  const recent = frames2.filter((frame) => end.timestamp - frame.timestamp <= duration);
  const gapLimit = trackingGapLimit(recent);
  let start = recent.length - 1;
  let lastTracked = end.timestamp;
  for (let index = start - 1; index >= 0; index--) {
    const frame = recent[index];
    const gap = recent[index + 1].timestamp - frame.timestamp;
    if (!Number.isFinite(gap) || gap <= 0 || gap > gapLimit || tracked && lastTracked - frame.timestamp > gapLimit) break;
    if (!tracked || tracked(frame)) lastTracked = frame.timestamp;
    start = index;
  }
  while (tracked && start < recent.length - 1 && !tracked(recent[start])) start++;
  return recent.slice(start);
}

// lib/asl-starter-recognition.ts
function validHand(hand4) {
  return !!hand4 && hand4.landmarks.length === 21 && hand4.landmarks.every((point3) => [point3.x, point3.y, point3.z].every(Number.isFinite));
}
var distance2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
var handScale = (hand4) => Math.max(
  distance2(hand4.landmarks[0], hand4.landmarks[9]),
  distance2(hand4.landmarks[5], hand4.landmarks[17]),
  0.015
);
function bodyReference(frame, hand4) {
  const shoulders = [frame.pose[11], frame.pose[12]];
  const tracked = shoulders.every((point3) => point3 && (point3.visibility ?? 1) > 0.4 && [point3.x, point3.y].every(Number.isFinite));
  return {
    anchor: tracked ? {
      x: (shoulders[0].x + shoulders[1].x) / 2,
      y: (shoulders[0].y + shoulders[1].y) / 2,
      z: 0
    } : { x: 0.5, y: 0.5, z: 0 },
    scale: tracked ? Math.max(distance2(shoulders[0], shoulders[1]), 0.08) : handScale(hand4) * 4,
    tracked
  };
}
var FINGERS_TOGETHER_RATIO = 1.6;
function flatHand(hand4) {
  if (![8, 12, 16, 20].every((tip) => extended(hand4, tip))) return false;
  const p = hand4.landmarks;
  const tips = distance2(p[8], p[12]) + distance2(p[12], p[16]) + distance2(p[16], p[20]);
  const knuckles = distance2(p[5], p[9]) + distance2(p[9], p[13]) + distance2(p[13], p[17]);
  return knuckles > 0 && tips / knuckles <= FINGERS_TOGETHER_RATIO;
}
function extended(hand4, tip) {
  const p = hand4.landmarks;
  return distance2(p[tip], p[tip - 3]) > distance2(p[tip - 2], p[tip - 3]) * 1.55 && distance2(p[tip], p[0]) > distance2(p[tip - 2], p[0]) * 1.08;
}
function samplesFor(frames2, side) {
  const samples = [];
  const bodySamples = frames2.flatMap((frame) => {
    const hand4 = frame.hands.find((hand5) => hand5.handedness === side && validHand(hand5));
    if (!hand4) return [];
    const reference = bodyReference(frame, hand4);
    return reference.tracked ? [{ time: frame.timestamp, reference }] : [];
  });
  const scales = bodySamples.map((sample) => sample.reference.scale).sort((a, b) => a - b);
  const firstHand = frames2.flatMap((frame) => frame.hands).find((hand4) => hand4.handedness === side && validHand(hand4));
  const pathScale = scales[Math.floor(scales.length / 2)] ?? (firstHand ? handScale(firstHand) * 4 : 1);
  for (const frame of frames2) {
    const hand4 = frame.hands.find((hand5) => hand5.handedness === side && validHand(hand5));
    if (!hand4) continue;
    const currentReference = bodyReference(frame, hand4);
    const nearest = bodySamples.reduce((best, sample) => !best || Math.abs(sample.time - frame.timestamp) < Math.abs(best.time - frame.timestamp) ? sample : best, void 0);
    const reference = currentReference.tracked ? currentReference : nearest?.reference ?? currentReference;
    const point3 = (p) => ({
      x: (p.x - reference.anchor.x) / reference.scale,
      y: (p.y - reference.anchor.y) / reference.scale,
      z: p.z
    });
    const nose = frame.pose[0] ?? frame.face[1];
    const mouth = frame.face[3] ?? frame.pose[9] ?? nose;
    const faceNose = frame.face[1] ?? frame.pose[0];
    const mouthRadius = faceNose && mouth ? Math.min(distance2(faceNose, mouth) / reference.scale, 0.4) : void 0;
    const center = [0, 5, 9, 13, 17].reduce((p, i) => ({
      x: p.x + hand4.landmarks[i].x / 5,
      y: p.y + hand4.landmarks[i].y / 5
    }), { x: 0, y: 0 });
    samples.push({
      hand: hand4,
      circlePath: { x: center.x / pathScale, y: center.y / pathScale, z: 0 },
      mouthRadius,
      time: frame.timestamp,
      scale: reference.scale,
      palm: handScale(hand4),
      wrist: point3(hand4.landmarks[0]),
      tip: point3(hand4.landmarks[8]),
      nose: nose && point3(nose),
      mouth: mouth && point3(mouth),
      open: [8, 12, 16, 20].filter((tip) => extended(hand4, tip)).length,
      indexOpen: extended(hand4, 8),
      middleOpen: extended(hand4, 12),
      flat: flatHand(hand4)
    });
  }
  if (samples.length < 5 || samples.length / frames2.length < 0.6 || samples.at(-1)?.time !== frames2.at(-1)?.timestamp || samples.at(-1).time - samples[0].time < 160) return [];
  return samples;
}
function analyzeAslStarter(sequence) {
  const now = sequence.at(-1)?.timestamp;
  if (now === void 0) return { prediction: null, ambiguousOpenPalm: false, labels: [], incompleteLabels: [] };
  let yes = null;
  let preferred = null;
  const labels = /* @__PURE__ */ new Set();
  const incompleteLabels = /* @__PURE__ */ new Set();
  for (const duration of [650, 1100, 1700, 2600]) {
    for (const side of ["Right", "Left", "Unknown"]) {
      const recent = recentContinuousFrames(
        sequence,
        duration,
        (frame) => frame.hands.some((hand4) => hand4.handedness === side && validHand(hand4))
      );
      const samples = samplesFor(recent, side);
      if (!samples.length) continue;
      const result = recognizeSamples(samples);
      const evidence = recognizeSamples(samples, false);
      if (evidence?.label === "PLEASE" && result?.label !== "PLEASE") incompleteLabels.add("PLEASE");
      if (result?.label !== "THANK YOU" && ratio(samples, (sample) => sample.open >= 3) >= 0.75 && departingMouthStroke(samples)) incompleteLabels.add("THANK YOU");
      if (result) labels.add(result.label);
      if (result?.label === "YES") yes = result;
      else if (result && !preferred) preferred = result;
    }
  }
  const ambiguousOpenPalm = ["HELLO", "PLEASE", "THANK YOU"].filter((label) => labels.has(label) || incompleteLabels.has(label)).length > 1;
  return { prediction: ambiguousOpenPalm ? null : preferred ?? yes, ambiguousOpenPalm, labels: [...labels], incompleteLabels: [...incompleteLabels] };
}
var span = (values) => Math.max(...values) - Math.min(...values);
var ratio = (samples, predicate) => samples.filter(predicate).length / samples.length;
var prediction = (label, text) => ({ label, text, confidence: 0.86 });
function recognizeSamples(samples, requireClosure = true) {
  const first = samples[0];
  const last = samples.at(-1);
  const mostlyOpen = ratio(samples, (sample) => sample.open >= 3) >= 0.75;
  const mostlyFist = ratio(samples, (sample) => sample.open <= 1) >= 0.8;
  const xs2 = samples.map((sample) => sample.wrist.x);
  const ys2 = samples.map((sample) => sample.wrist.y);
  const xRange = span(xs2);
  const yRange = span(ys2);
  const gaps = (sample) => [8, 12].map((index) => distance2(sample.hand.landmarks[index], sample.hand.landmarks[4]) / sample.palm);
  const endGaps = gaps(last);
  const opening = samples.slice(0, -2).find((sample) => sample.indexOpen && sample.middleOpen && !extended(sample.hand, 16) && !extended(sample.hand, 20) && gaps(sample).every((gap, index) => gap - endGaps[index] > 0.5));
  if (opening && endGaps.every((gap) => gap < 0.8) && ratio(samples, (sample) => !extended(sample.hand, 16) && !extended(sample.hand, 20)) >= 0.8) {
    return prediction("NO", "No");
  }
  const mouthStart = requireClosure ? departingMouthStroke(samples) : null;
  const mostlyFlat = ratio(samples, (sample) => sample.flat) >= 0.6;
  if (mostlyOpen && mostlyFlat && mouthStart && (Math.abs(last.tip.x - mouthStart.tip.x) > 0.15 || last.palm / mouthStart.palm > 1.14)) return prediction("THANK YOU", "Thank you");
  const nearMouth = first.mouth && distance2(first.tip, first.mouth) < 0.4;
  const outward = Math.abs(last.tip.x - first.tip.x) > 0.15 || last.palm / first.palm > 1.14;
  if (mostlyOpen && mostlyFlat && nearMouth && outward && last.tip.y - first.tip.y > 0.12 && last.mouth && distance2(last.tip, last.mouth) - distance2(first.tip, first.mouth) > 0.25) {
    return prediction("THANK YOU", "Thank you");
  }
  const raised = ratio(samples, (sample) => !!sample.nose && sample.wrist.y < sample.nose.y + 0.55) >= 0.7;
  const startsNearHead = first.nose && distance2(first.tip, first.nose) < 0.8;
  if (mostlyOpen && raised && xRange > 0.25 && yRange < Math.max(0.35, xRange * 0.75) && (directionChanges(xs2, 0.025) >= 1 || startsNearHead)) return prediction("HELLO", "Hello");
  const atChest = ratio(samples, (sample) => sample.wrist.y > -0.1 && sample.wrist.y < 1.05 && Math.abs(sample.wrist.x) < 0.8) >= 0.8;
  if (atChest && xRange > 0.1 && yRange > 0.1 && !(mostlyOpen && mouthStart) && (requireClosure ? completedPalmCircle(samples) : circularMotion(xs2, ys2, false))) {
    if (mostlyOpen) return prediction("PLEASE", "Please");
    if (mostlyFist) return prediction("SORRY", "Sorry");
  }
  if (completedFistNod(samples)) return prediction("YES", "Yes");
  if (last.time - first.time >= 280 && ratio(
    samples,
    (sample) => sample.hand.gesture === "ILoveYou" && sample.hand.gestureScore >= 0.65
  ) >= 0.8) {
    return prediction("I LOVE YOU", "I love you");
  }
  return null;
}
function completedFistNod(history) {
  let start = 0;
  for (let i = 0; i < history.length; i++) if (history[i].open >= 2) start = i + 1;
  const samples = history.slice(start);
  if (samples.length < 5) return false;
  const first = samples[0];
  const last = samples.at(-1);
  if (last.time - first.time < 220 || first.open || last.open || ratio(samples, (sample) => sample.open === 0) < 0.8) return false;
  const orientations = samples.map((sample) => {
    const p = sample.hand.landmarks;
    const pitches2 = [5, 9, 13, 17].map((i) => Math.atan2(p[i].z - p[0].z, p[0].y - p[i].y));
    const anchor = pitches2[0];
    const unwrapped = pitches2.map((angle) => anchor + Math.atan2(Math.sin(angle - anchor), Math.cos(angle - anchor))).sort((a, b) => a - b);
    const x2 = (p[5].x + p[9].x + p[13].x + p[17].x) / 4 - p[0].x;
    const y = (p[5].y + p[9].y + p[13].y + p[17].y) / 4 - p[0].y;
    const z2 = (p[5].z + p[9].z + p[13].z + p[17].z) / 4 - p[0].z;
    return { pitch: (unwrapped[1] + unwrapped[2]) / 2, sideways: Math.atan2(x2, Math.hypot(y, z2)) };
  });
  const pitches = [orientations[0].pitch];
  for (let i = 1; i < orientations.length; i++) {
    const delta = orientations[i].pitch - orientations[i - 1].pitch;
    const wrapped = Math.atan2(Math.sin(delta), Math.cos(delta));
    if (Math.abs(wrapped) > 1.2) return false;
    pitches.push(pitches[i - 1] + wrapped);
  }
  const smooth = pitches.map((pitch, i) => [
    pitches[Math.max(0, i - 1)],
    pitch,
    pitches[Math.min(pitches.length - 1, i + 1)]
  ].sort((a, b) => a - b)[1]);
  const excursion = span(smooth);
  if (excursion < 0.35 || span(orientations.map((o) => o.sideways)) > Math.min(0.45, excursion * 0.65) || span(samples.map((sample) => sample.wrist.x)) > 0.25) return false;
  let tail = samples.length - 1;
  while (tail > 0 && last.time - samples[tail].time < 75) tail--;
  if (span(smooth.slice(tail)) > 0.12 || span(samples.slice(tail).map((s) => s.wrist.x)) > 0.035 || span(samples.slice(tail).map((s) => s.wrist.y)) > 0.035) return false;
  return [1, -1].some((direction) => {
    let peak = 0;
    for (let i = 1; i < smooth.length; i++) if (direction * smooth[i] > direction * smooth[peak]) peak = i;
    const outward = direction * (smooth[peak] - smooth[0]);
    const back = direction * (smooth[peak] - smooth.at(-1));
    return outward >= 0.35 && back >= Math.max(0.3, outward * 0.65) && Math.abs(smooth.at(-1) - smooth[0]) <= outward * 0.45 && samples[peak].time - first.time >= 60 && last.time - samples[peak].time >= 60;
  });
}
function directionChanges(values, epsilon) {
  let previous = 0;
  let anchor = values[0];
  let changes = 0;
  for (const value of values.slice(1)) {
    if (Math.abs(value - anchor) < epsilon) continue;
    const direction = Math.sign(value - anchor);
    if (previous && previous !== direction) changes++;
    previous = direction;
    anchor = value;
  }
  return changes;
}
function circularMotion(xs2, ys2, requireClosure) {
  const cx = (Math.max(...xs2) + Math.min(...xs2)) / 2;
  const cy = (Math.max(...ys2) + Math.min(...ys2)) / 2;
  const width = span(xs2);
  const height = span(ys2);
  if (xs2.length < 5 || width <= 0 || height <= 0) return false;
  const closure = Math.hypot(
    (xs2.at(-1) - xs2[0]) / width,
    (ys2.at(-1) - ys2[0]) / height
  );
  if (requireClosure && (!Number.isFinite(closure) || closure > 0.45)) return false;
  let enclosed = 0;
  for (let index = 0; index < xs2.length; index++) {
    const next = (index + 1) % xs2.length;
    enclosed += (xs2[index] - cx) / width * ((ys2[next] - cy) / height) - (xs2[next] - cx) / width * ((ys2[index] - cy) / height);
  }
  if (Math.abs(enclosed) / 2 < 0.3) return false;
  const angles = xs2.map((x2, index) => Math.atan2((ys2[index] - cy) / height, (x2 - cx) / width));
  let turn = 0;
  let travel2 = 0;
  for (let index = 1; index < angles.length; index++) {
    let delta = angles[index] - angles[index - 1];
    if (delta > Math.PI) delta -= 2 * Math.PI;
    if (delta < -Math.PI) delta += 2 * Math.PI;
    turn += delta;
    travel2 += Math.abs(delta);
  }
  return Math.abs(turn) > 4.2 && Math.abs(turn) / Math.max(travel2, 0.01) > 0.8;
}
function departingMouthStroke(samples) {
  const near = samples.filter((sample) => sample.open >= 3 && sample.mouth && sample.mouthRadius && distance2(sample.tip, sample.mouth) <= sample.mouthRadius);
  if (near.length < 2) return null;
  const origin = near.reduce((best, sample) => distance2(sample.tip, sample.mouth) < distance2(best.tip, best.mouth) ? sample : best);
  const last = samples.at(-1);
  return last.mouth && last.time - origin.time >= 160 && last.tip.y - origin.tip.y > 0.12 && distance2(last.tip, last.mouth) - distance2(origin.tip, origin.mouth) > 0.25 ? origin : null;
}
function completedPalmCircle(samples) {
  for (let start = 0; start <= samples.length - 5; start++) {
    if (samples.at(-1).time - samples[start].time < 160) break;
    const loop = samples.slice(start);
    const xs2 = loop.map((sample) => sample.circlePath.x), ys2 = loop.map((sample) => sample.circlePath.y);
    if (span(xs2) > 0.1 && span(ys2) > 0.1 && circularMotion(xs2, ys2, true)) return true;
  }
  return false;
}

// lib/personalized-recognition.ts
function templatesForLanguage(templates, language) {
  return templates.filter((template) => (template.language ?? "asl") === language);
}
var ZERO_HAND = new Array(66).fill(0);
var ZERO_FACE = new Array(41).fill(0);
var ZERO_POSE = new Array(67).fill(0);

// lib/sign-motion.ts
var DEPARTURE_MIN_ABSENT_MS = 250;
var COMPLETED_AVAILABLE_MS = 2500;
var reject = (reason) => ({ ready: false, sequence: [], reason });
function scan(frames2, completion) {
  const end = frames2.at(-1);
  let moving = false;
  for (const side of ["Left", "Right", "Unknown"]) {
    const recent = recentContinuousFrames(
      frames2,
      3600,
      (frame) => frame.hands.some((hand4) => hand4.handedness === side && validHand(hand4))
    );
    const samples = recent.flatMap((frame, index) => {
      const hand4 = frame.hands.find((hand5) => hand5.handedness === side && validHand(hand5));
      return hand4 ? [{ frame, hand: hand4, index }] : [];
    });
    if (samples.length < 6 || samples.length / recent.length < 0.65 || samples.at(-1)?.frame.timestamp !== end.timestamp) continue;
    const tracked = samples.map((sample) => bodyReference(sample.frame, sample.hand)).filter((ref) => ref.tracked);
    const scale = tracked.length ? tracked[Math.floor(tracked.length / 2)].scale : handScale(samples[0].hand) * 4;
    const first = samples[0];
    const travel2 = (a, b) => distance2(a.landmarks[0], b.landmarks[0]) / scale;
    const excursion = samples.some((sample) => travel2(first.hand, sample.hand) > 0.18 || shapeDistance(first.hand, sample.hand) > 0.5);
    if (!excursion) continue;
    let startIndex = -1;
    let lastActive = 0;
    for (let index = 1; index < samples.length; index++) {
      const current = samples[index];
      let before = first;
      for (let previous = index - 1; previous >= 0; previous--) {
        if (current.frame.timestamp - samples[previous].frame.timestamp >= 100) {
          before = samples[previous];
          break;
        }
      }
      if (travel2(before.hand, current.hand) > 0.035 || shapeDistance(before.hand, current.hand) > 0.14) {
        if (startIndex < 0) startIndex = Math.max(0, before.index - 1);
        const previous = samples[index - 1];
        if (travel2(previous.hand, current.hand) > 0.01 || shapeDistance(previous.hand, current.hand) > 0.05) {
          lastActive = current.frame.timestamp;
        }
      }
    }
    if (startIndex < 0) continue;
    const segment = recent.slice(startIndex);
    const settledFor = end.timestamp - lastActive;
    if (completion === "rest" && settledFor < 140) {
      moving = true;
      continue;
    }
    if (settledFor > COMPLETED_AVAILABLE_MS || segment.length < 6 || end.timestamp - segment[0].timestamp < 220) continue;
    return { ready: true, sequence: segment, reason: "ready", completion };
  }
  return reject(completion === "departure" ? "hands" : moving ? "moving" : "idle");
}
function analyzeSignMotion(frames2) {
  const end = frames2.at(-1);
  if (!end) return reject("hands");
  if (!end.hands.some(validHand)) {
    let last = frames2.length - 1;
    while (last >= 0 && !frames2[last].hands.some(validHand)) last--;
    if (last < 0) return reject("hands");
    const absentFor = end.timestamp - frames2[last].timestamp;
    if (!(absentFor >= DEPARTURE_MIN_ABSENT_MS) || absentFor > COMPLETED_AVAILABLE_MS || frames2.length - last - 1 < 2) return reject("hands");
    return scan(frames2.slice(0, last + 1), "departure");
  }
  return scan(frames2, "rest");
}
function shapeDistance(a, b) {
  const scales = [handScale(a), handScale(b)];
  return Math.max(...[4, 8, 12, 16, 20].map((index) => {
    const ax = (a.landmarks[index].x - a.landmarks[0].x) / scales[0];
    const ay = (a.landmarks[index].y - a.landmarks[0].y) / scales[0];
    const bx = (b.landmarks[index].x - b.landmarks[0].x) / scales[1];
    const by = (b.landmarks[index].y - b.landmarks[0].y) / scales[1];
    return Math.hypot(ax - bx, ay - by);
  }));
}

// lib/asl100-runtime.ts
function hasAsl100HandEvidence(sequence) {
  const recent = sequence.slice(-24);
  return recent.filter((frame) => frame.hands.some((hand4) => hand4.landmarks.length >= 21)).length >= 12;
}
var TAIL_WINDOW_MS = 230;
var TAIL_MIN_SAMPLES = 4;
function tailWindow(samples, windowMs, minSamples) {
  const continuous = recentContinuousFrames(samples, 3600);
  const end = continuous.at(-1);
  if (!end) return [];
  let start = continuous.length - 1;
  while (start > 0 && (end.timestamp - continuous[start - 1].timestamp <= windowMs || continuous.length - start < minSamples)) {
    start--;
  }
  return continuous.slice(start);
}
function analyzeGenericSignMotion(sequence) {
  const recent = sequence.slice(-24);
  if (recent.length < 24 || !hasAsl100HandEvidence(recent)) return { ready: false, reason: "hands" };
  const samples = dominantTrackedHands(recent);
  if (samples.length < 15) return { ready: false, reason: "hands" };
  const wrists = samples.map((sample) => sample.hand.landmarks[0]);
  const pathLength = wrists.slice(1).reduce((total, point3, index) => total + distance(point3, wrists[index]), 0);
  if (pathLength < 0.075) return { ready: false, reason: "idle" };
  const tail = tailWindow(samples, TAIL_WINDOW_MS, TAIL_MIN_SAMPLES);
  if (tail.length < TAIL_MIN_SAMPLES) return { ready: false, reason: "moving" };
  const tailWrists = tail.map((sample) => sample.hand.landmarks[0]);
  const tailRange = Math.hypot(range(tailWrists.map((point3) => point3.x)), range(tailWrists.map((point3) => point3.y)));
  if (tailRange > 0.06) return { ready: false, reason: "moving" };
  const anchor = tail[0].hand;
  const settled = tail.every((sample) => shapeDistance2(anchor, sample.hand) <= 0.14);
  return settled ? { ready: true, reason: "ready" } : { ready: false, reason: "moving" };
}
function shapeDistance2(a, b) {
  const scales = [handScale(a), handScale(b)];
  return Math.max(...[4, 8, 12, 16, 20].map((index) => {
    const ax = (a.landmarks[index].x - a.landmarks[0].x) / scales[0];
    const ay = (a.landmarks[index].y - a.landmarks[0].y) / scales[0];
    const bx = (b.landmarks[index].x - b.landmarks[0].x) / scales[1];
    const by = (b.landmarks[index].y - b.landmarks[0].y) / scales[1];
    return Math.hypot(ax - bx, ay - by);
  }));
}
function dominantTrackedHands(sequence) {
  const pick = (side) => sequence.flatMap((frame) => {
    const hand4 = frame.hands.find((candidate) => candidate.handedness === side);
    return hand4 && hand4.landmarks.length >= 21 ? [{ hand: hand4, timestamp: frame.timestamp }] : [];
  });
  const left = pick("Left");
  const right = pick("Right");
  return right.length >= left.length ? right : left;
}
function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
function range(values) {
  return Math.max(...values) - Math.min(...values);
}

// lib/model-download.ts
var DOWNLOAD_TIMEOUT_MS = 3e5;
var DOWNLOAD_IDLE_TIMEOUT_MS = 45e3;
var FinalError = class extends Error {
};
var version = (etag) => etag?.replace(/^W\//, "").replace(/-(br|gzip)"$/, '"') ?? null;
async function downloadModelBytes(url, options = {}) {
  const partial = { chunks: [], size: 0, etag: null };
  for (let attempt = 0; ; attempt++) {
    try {
      return await attemptDownload(url, options, partial);
    } catch (error) {
      if (options.signal?.aborted || error instanceof FinalError || attempt >= (options.retries ?? 0)) throw error;
      await waitToRetry(1e3 * 3 ** attempt, options.signal);
    }
  }
}
function waitToRetry(ms3, signal) {
  return new Promise((resolve, reject2) => {
    const stop = () => {
      clearTimeout(timer);
      reject2(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms3);
    signal?.addEventListener("abort", stop, { once: true });
  });
}
async function attemptDownload(url, options, partial) {
  const controller = new AbortController();
  const abort = () => controller.abort(options.signal?.reason);
  options.signal?.throwIfAborted();
  options.signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(() => controller.abort(new Error("Model download deadline exceeded")), options.timeoutMs ?? DOWNLOAD_TIMEOUT_MS);
  let idle;
  const progress = () => {
    clearTimeout(idle);
    idle = setTimeout(() => controller.abort(new Error("Model download stopped making progress")), options.idleMs ?? DOWNLOAD_IDLE_TIMEOUT_MS);
  };
  let reader;
  const cancelReader = () => {
    void reader?.cancel(controller.signal.reason).catch(() => {
    });
  };
  controller.signal.addEventListener("abort", cancelReader, { once: true });
  try {
    progress();
    const response = await fetch(url, { signal: controller.signal, ...partial.size ? { headers: { Range: `bytes=${partial.size}-` } } : {} });
    if (!response.ok || !response.body) {
      if (response.status === 416) Object.assign(partial, { chunks: [], size: 0, etag: null });
      throw new (response.status >= 400 && response.status < 500 && response.status !== 416 && response.status !== 429 ? FinalError : Error)(`Model download failed (${response.status})`);
    }
    const continues = response.status === 206 && response.headers.get("content-range")?.startsWith(`bytes ${partial.size}-`) && version(response.headers.get("etag")) === partial.etag && !response.headers.get("content-encoding");
    if (!continues) Object.assign(partial, { chunks: [], size: 0, etag: version(response.headers.get("etag")) });
    if (response.status === 206 && !continues) throw new Error("Model download could not continue");
    reader = response.body.getReader();
    const already = partial.size;
    const maxBytes = options.maxBytes ?? 128 * 1024 * 1024;
    const expected = Number(response.headers.get("content-length")) || 0;
    if (expected + already > maxBytes) throw new FinalError("Model exceeds download size limit");
    while (true) {
      const { value, done } = await reader.read();
      controller.signal.throwIfAborted();
      if (done) break;
      partial.size += value.byteLength;
      if (partial.size > maxBytes) throw new FinalError("Model exceeds download size limit");
      partial.chunks.push(value);
      progress();
    }
    const { size, chunks } = partial;
    if (!size || expected && !response.headers.get("content-encoding") && size !== expected + already) {
      throw new Error("Model download was incomplete");
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  } finally {
    controller.abort();
    if (reader) {
      void reader.cancel().catch(() => {
      });
      reader.releaseLock();
    }
    clearTimeout(timeout);
    clearTimeout(idle);
    controller.signal.removeEventListener("abort", cancelReader);
    options.signal?.removeEventListener("abort", abort);
  }
}

// lib/tgcn-input.ts
var NODE_COUNT = 55;
var BODY_NODE_COUNT = 13;
var PUBLISHER_FPS = 25;
var TRAINING_FRAME = { neck: { x: 0.0243, y: -54e-4 }, shoulderWidth: 0.6474, eyeHeight: 0.4425 };
function openPoseBody(pose) {
  const point3 = (index) => {
    const value = pose[index];
    return value && (value.visibility === void 0 || value.visibility >= 0.3) && Number.isFinite(value.x) && Number.isFinite(value.y) ? { x: value.x, y: value.y } : null;
  };
  const midpoint3 = (a, b) => a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
  return [
    point3(0),
    midpoint3(point3(11), point3(12)),
    point3(12),
    point3(14),
    point3(16),
    point3(11),
    point3(13),
    point3(15),
    midpoint3(point3(23), point3(24)),
    point3(5),
    point3(2),
    point3(8),
    point3(7)
  ];
}
function handNodes(hand4) {
  return Array.from({ length: 21 }, (_, index) => {
    const point3 = hand4?.landmarks[index];
    return point3 && Number.isFinite(point3.x) && Number.isFinite(point3.y) ? { x: point3.x, y: point3.y } : null;
  });
}
var usable = (hand4) => hand4.landmarks.length === 21 && hand4.landmarks.every((point3) => Number.isFinite(point3.x) && Number.isFinite(point3.y));
function assignHands(frame) {
  const hands = frame.hands.filter(usable);
  const byLabel = (side) => hands.find((hand5) => hand5.handedness === side);
  const wrist = (index) => {
    const point3 = frame.pose[index];
    return point3 && (point3.visibility ?? 1) >= 0.3 && Number.isFinite(point3.x) && Number.isFinite(point3.y) ? point3 : null;
  };
  const poseLeft = wrist(15), poseRight = wrist(16);
  if (!hands.length || !poseLeft || !poseRight) return [byLabel("Left"), byLabel("Right")];
  const distance3 = (hand5, target) => Math.hypot(hand5.landmarks[0].x - target.x, hand5.landmarks[0].y - target.y);
  if (hands.length >= 2) {
    const [a, b] = hands;
    const straight = distance3(a, poseLeft) + distance3(b, poseRight);
    const crossed = distance3(a, poseRight) + distance3(b, poseLeft);
    return straight <= crossed ? [a, b] : [b, a];
  }
  const [hand4] = hands;
  const toLeft = distance3(hand4, poseLeft), toRight = distance3(hand4, poseRight);
  if (Math.abs(toLeft - toRight) < 0.03) return hand4.handedness === "Right" ? [void 0, hand4] : hand4.handedness === "Left" ? [hand4, void 0] : [void 0, void 0];
  return toLeft < toRight ? [hand4, void 0] : [void 0, hand4];
}
function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : NaN;
}
function framingTransform(nodes) {
  const target = TRAINING_FRAME;
  const model2 = (node) => node && { x: 2 * (node.x - 0.5), y: 2 * (node.y - 0.5) };
  const necks = nodes.map((frame) => model2(frame[1])).filter(Boolean);
  const widths = nodes.map((frame) => frame[2] && frame[5] ? Math.abs(2 * (frame[2].x - frame[5].x)) : NaN);
  const heights = nodes.map((frame) => {
    const neck2 = model2(frame[1]), right = model2(frame[9]), left = model2(frame[10]);
    return neck2 && right && left ? neck2.y - (right.y + left.y) / 2 : NaN;
  });
  const neck = { x: median(necks.map((n) => n.x)), y: median(necks.map((n) => n.y)) };
  const width = median(widths), height = median(heights);
  if (![neck.x, neck.y, width].every(Number.isFinite) || width < 0.05) return null;
  const sx = target.shoulderWidth / width;
  const sy = Number.isFinite(height) && height > 0.03 ? target.eyeHeight / height : sx;
  return (x2, y) => ({ x: target.neck.x + (x2 - neck.x) * sx, y: target.neck.y + (y - neck.y) * sy });
}
function prepareAsl2000Input(sequence, sequenceLength = 50) {
  const features = sequenceLength * 2;
  const input = new Float32Array(NODE_COUNT * features).fill(-1);
  if (!sequence.length) return input;
  const skeletons = sequence.map((frame) => {
    const [left, right] = assignHands(frame);
    return [...openPoseBody(frame.pose), ...handNodes(left), ...handNodes(right)];
  });
  const transform = framingTransform(skeletons);
  const start = sequence[0].timestamp;
  const end = sequence.at(-1).timestamp;
  let source = 0;
  for (let frame = 0; frame < sequenceLength; frame++) {
    const at3 = start + frame * 1e3 / PUBLISHER_FPS;
    if (at3 <= end + 1e-6) {
      while (source + 1 < sequence.length && sequence[source + 1].timestamp <= at3 + 1e-6) source++;
    }
    for (let node = 0; node < NODE_COUNT; node++) {
      const point3 = skeletons[source][node];
      if (!point3) continue;
      const x2 = 2 * (point3.x - 0.5), y = 2 * (point3.y - 0.5);
      const mapped = transform ? transform(x2, y) : { x: x2, y };
      const offset = node * features + frame * 2;
      input[offset] = mapped.x;
      input[offset + 1] = mapped.y;
    }
  }
  return input;
}

// lib/asl1000-runtime.ts
var MODEL_MIN_CONFIDENCE = 0.62;
var MODEL_MIN_MARGIN = 0.22;
var MIN_HAND_FRAMES = 6;
function hasHandEvidence(window2, sequenceLength = 50) {
  const features = sequenceLength * 2;
  let frames2 = 0;
  let previous = -1;
  for (let frame = 0; frame < sequenceLength; frame++) {
    let observed = false;
    let changed = previous < 0;
    for (let node = BODY_NODE_COUNT; node < NODE_COUNT; node++) {
      const offset = node * features + frame * 2;
      const x2 = window2[offset], y = window2[offset + 1];
      if (x2 !== -1 || y !== -1) observed = true;
      if (!changed) {
        const priorOffset = node * features + previous * 2;
        changed = x2 !== window2[priorOffset] || y !== window2[priorOffset + 1];
      }
    }
    if (!observed) continue;
    if (changed && ++frames2 >= MIN_HAND_FRAMES) return true;
    previous = frame;
  }
  return false;
}
var modelPromise = null;
var loadController = null;
function loadModel(signal) {
  signal?.throwIfAborted();
  if (loadController?.signal.aborted) modelPromise = null;
  if (!modelPromise) {
    const controller2 = new AbortController();
    loadController = controller2;
    const download = (url, maxBytes = 128 * 1024 * 1024) => downloadModelBytes(url, { signal: controller2.signal, maxBytes });
    const attempt = Promise.all([
      download("/models/asl2000-tgcn/model.json", 1024 * 1024),
      download("/models/asl2000-tgcn/labels.json", 1024 * 1024)
    ]).then(async ([manifestBytes, labelBytes]) => {
      if (!("DecompressionStream" in self)) {
        throw new Error("This browser cannot unpack the ASL-2000 model");
      }
      const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
      const labels = JSON.parse(new TextDecoder().decode(labelBytes));
      if (!Array.isArray(manifest.binaryParts) || manifest.binaryParts.length === 0) {
        throw new Error("ASL-2000 model shard manifest is invalid");
      }
      const partBuffers = await Promise.all(manifest.binaryParts.map((name) => {
        if (!/^[a-zA-Z0-9._-]+$/.test(name) || name === "." || name === "..") throw new Error("Invalid ASL shard path");
        return download(`/models/asl2000-tgcn/${name}`);
      }));
      const compressed = new Uint8Array(manifest.compressedBytes);
      let compressedOffset = 0;
      for (const part of partBuffers) {
        if (compressedOffset + part.byteLength > compressed.byteLength) {
          throw new Error("ASL-2000 compressed model integrity check failed");
        }
        compressed.set(new Uint8Array(part), compressedOffset);
        compressedOffset += part.byteLength;
      }
      if (compressedOffset !== manifest.compressedBytes) {
        throw new Error("ASL-2000 compressed model integrity check failed");
      }
      const stream = new Blob([compressed.buffer]).stream().pipeThrough(new DecompressionStream("gzip"));
      const binary = await new Response(stream).arrayBuffer();
      controller2.signal.throwIfAborted();
      if (manifest.format !== "signrelay-tgcn-v1" || binary.byteLength !== manifest.binaryBytes) {
        throw new Error("ASL-2000 model integrity check failed");
      }
      if (!Array.isArray(labels) || labels.length !== manifest.classes || labels.some((label) => typeof label !== "string" || !label.trim()) || new Set(labels).size !== labels.length) {
        throw new Error("ASL-2000 vocabulary does not match the model");
      }
      return materialiseTgcnModel(manifest, binary, labels);
    }).catch((error) => {
      controller2.abort(error);
      if (modelPromise === attempt) modelPromise = null;
      throw error;
    });
    modelPromise = attempt;
  }
  const controller = loadController;
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  return modelPromise.finally(() => signal?.removeEventListener("abort", abort));
}
async function recognizeAsl1000(sequence, options = {}) {
  options.signal?.throwIfAborted();
  if (sequence.length < 6) return null;
  options.onPhase?.("loading");
  const model2 = await loadModel(options.signal);
  options.signal?.throwIfAborted();
  options.onPhase?.("inference");
  const input = prepareAsl2000Input(sequence, model2.manifest.sequenceLength);
  if (!hasHandEvidence(input, model2.manifest.sequenceLength)) return null;
  const logits = await runMaterialisedTgcnCooperatively(model2, input, options.signal);
  const { label, confidence, margin, accepted } = decideAsl2000(logits, model2.labels);
  if (!accepted) return null;
  return { label, text: title(label), confidence, margin };
}
function decideAsl2000(logits, labels) {
  const probabilities = softmax(logits);
  const [best, runnerUp] = topTwo(probabilities);
  const confidence = probabilities[best];
  const margin = confidence - probabilities[runnerUp];
  const label = labels[best];
  const accepted = Boolean(label) && confidence >= MODEL_MIN_CONFIDENCE && margin >= MODEL_MIN_MARGIN;
  return { label, confidence, margin, accepted };
}
function materialiseTgcnModel(manifest, binary, labels) {
  const layers = manifest.layers.map((layer) => ({
    inputFeatures: layer.inputFeatures,
    outputFeatures: layer.outputFeatures,
    residual: layer.residual,
    weight: int8View(binary, layer.weight),
    weightScales: float32View(binary, layer.weightScales),
    attention: int8View(binary, layer.attention),
    attentionScales: float32View(binary, layer.attentionScales),
    normalScale: float16View(binary, layer.normalScale),
    normalShift: float16View(binary, layer.normalShift)
  }));
  return {
    manifest,
    layers,
    classifier: {
      inputFeatures: manifest.classifier.inputFeatures,
      outputFeatures: manifest.classifier.outputFeatures,
      weight: int8View(binary, manifest.classifier.weight),
      weightScales: float32View(binary, manifest.classifier.weightScales),
      bias: float16View(binary, manifest.classifier.bias)
    },
    labels
  };
}
async function runMaterialisedTgcnCooperatively(model2, input, signal) {
  signal?.throwIfAborted();
  const steps = tgcnSteps(model2, input);
  let sliceStarted = performance.now();
  let step = steps.next();
  while (!step.done) {
    if (performance.now() - sliceStarted >= 12) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      sliceStarted = performance.now();
    }
    signal?.throwIfAborted();
    step = steps.next();
  }
  signal?.throwIfAborted();
  return step.value;
}
function* tgcnSteps(model2, input) {
  let activations = input;
  let pendingResidual = null;
  for (let index = 0; index < model2.layers.length; index += 1) {
    const layer = model2.layers[index];
    if (!layer.residual && model2.layers[index + 1]?.residual) pendingResidual = activations;
    const output = applyGraphLayer(activations, layer, model2.manifest.nodes);
    if (layer.residual && pendingResidual) {
      for (let value = 0; value < output.length; value += 1) output[value] += pendingResidual[value];
      pendingResidual = null;
    }
    activations = output;
    yield;
  }
  const pooled = new Float32Array(model2.manifest.hiddenFeatures);
  for (let node = 0; node < model2.manifest.nodes; node += 1) {
    const offset = node * model2.manifest.hiddenFeatures;
    for (let feature = 0; feature < pooled.length; feature += 1) pooled[feature] += activations[offset + feature];
  }
  for (let feature = 0; feature < pooled.length; feature += 1) pooled[feature] /= model2.manifest.nodes;
  const { classifier } = model2;
  const logits = new Float32Array(classifier.outputFeatures);
  for (let output = 0; output < classifier.outputFeatures; output += 1) {
    let sum = 0;
    const weightOffset = output * classifier.inputFeatures;
    for (let feature = 0; feature < classifier.inputFeatures; feature += 1) {
      sum += pooled[feature] * classifier.weight[weightOffset + feature];
    }
    logits[output] = sum * classifier.weightScales[output] + classifier.bias[output];
  }
  return logits;
}
function applyGraphLayer(input, layer, nodes) {
  const support = new Float32Array(nodes * layer.outputFeatures);
  for (let node = 0; node < nodes; node += 1) {
    const inputOffset = node * layer.inputFeatures;
    const outputOffset = node * layer.outputFeatures;
    for (let source = 0; source < layer.inputFeatures; source += 1) {
      const value = input[inputOffset + source];
      const weightOffset = source * layer.outputFeatures;
      for (let output = 0; output < layer.outputFeatures; output += 1) {
        support[outputOffset + output] += value * layer.weight[weightOffset + output];
      }
    }
    for (let output = 0; output < layer.outputFeatures; output += 1) {
      support[outputOffset + output] *= layer.weightScales[output];
    }
  }
  const result = new Float32Array(nodes * layer.outputFeatures);
  for (let node = 0; node < nodes; node += 1) {
    const outputOffset = node * layer.outputFeatures;
    for (let sourceNode = 0; sourceNode < nodes; sourceNode += 1) {
      const attention = layer.attention[node * nodes + sourceNode];
      if (attention === 0) continue;
      const supportOffset = sourceNode * layer.outputFeatures;
      for (let output = 0; output < layer.outputFeatures; output += 1) {
        result[outputOffset + output] += attention * support[supportOffset + output];
      }
    }
    const attentionScale = layer.attentionScales[node];
    for (let output = 0; output < layer.outputFeatures; output += 1) {
      const offset = outputOffset + output;
      result[offset] = Math.tanh(result[offset] * attentionScale * layer.normalScale[offset] + layer.normalShift[offset]);
    }
  }
  return result;
}
function int8View(binary, descriptor) {
  return new Int8Array(binary, descriptor.offset, descriptor.length);
}
function float32View(binary, descriptor) {
  return new Float32Array(binary, descriptor.offset, descriptor.length);
}
function float16View(binary, descriptor) {
  const encoded = new Uint16Array(binary, descriptor.offset, descriptor.length);
  return Float32Array.from(encoded, halfToFloat);
}
function halfToFloat(value) {
  const sign = value & 32768 ? -1 : 1;
  const exponent = value >> 10 & 31;
  const fraction = value & 1023;
  if (exponent === 0) return sign * 2 ** -14 * (fraction / 1024);
  if (exponent === 31) return fraction ? Number.NaN : sign * Number.POSITIVE_INFINITY;
  return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
}
function softmax(logits) {
  const maximum = Math.max(...logits);
  const probabilities = new Float32Array(logits.length);
  let total = 0;
  for (let index = 0; index < logits.length; index += 1) {
    const value = Math.exp(logits[index] - maximum);
    probabilities[index] = value;
    total += value;
  }
  for (let index = 0; index < probabilities.length; index += 1) probabilities[index] /= total;
  return probabilities;
}
function topTwo(values) {
  let best = values[0] >= values[1] ? 0 : 1;
  let runnerUp = best === 0 ? 1 : 0;
  for (let index = 2; index < values.length; index += 1) {
    if (values[index] > values[best]) {
      runnerUp = best;
      best = index;
    } else if (values[index] > values[runnerUp]) {
      runnerUp = index;
    }
  }
  return [best, runnerUp];
}
function title(value) {
  return value.toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

// node_modules/onnxruntime-web/dist/ort.bundle.min.mjs
var Ln = Object.defineProperty;
var Gp = Object.getOwnPropertyDescriptor;
var Hp = Object.getOwnPropertyNames;
var Fp = Object.prototype.hasOwnProperty;
var Wn = ((e) => typeof __require < "u" ? __require : typeof Proxy < "u" ? new Proxy(e, { get: (t, n) => (typeof __require < "u" ? __require : t)[n] }) : e)(function(e) {
  if (typeof __require < "u") return __require.apply(this, arguments);
  throw Error('Dynamic require of "' + e + '" is not supported');
});
var L = (e, t) => () => (e && (t = e(e = 0)), t);
var Wt = (e, t) => {
  for (var n in t) Ln(e, n, { get: t[n], enumerable: true });
};
var qp = (e, t, n, r) => {
  if (t && typeof t == "object" || typeof t == "function") for (let o of Hp(t)) !Fp.call(e, o) && o !== n && Ln(e, o, { get: () => t[o], enumerable: !(r = Gp(t, o)) || r.enumerable });
  return e;
};
var Xt = (e) => qp(Ln({}, "__esModule", { value: true }), e);
var wr;
var kt;
var Pt;
var jp;
var Qi;
var Gn = L(() => {
  "use strict";
  wr = /* @__PURE__ */ new Map(), kt = [], Pt = (e, t, n) => {
    if (t && typeof t.init == "function" && typeof t.createInferenceSessionHandler == "function") {
      let r = wr.get(e);
      if (r === void 0) wr.set(e, { backend: t, priority: n });
      else {
        if (r.priority > n) return;
        if (r.priority === n && r.backend !== t) throw new Error(`cannot register backend "${e}" using priority ${n}`);
      }
      if (n >= 0) {
        let o = kt.indexOf(e);
        o !== -1 && kt.splice(o, 1);
        for (let a = 0; a < kt.length; a++) if (wr.get(kt[a]).priority <= n) {
          kt.splice(a, 0, e);
          return;
        }
        kt.push(e);
      }
      return;
    }
    throw new TypeError("not a valid backend");
  }, jp = async (e) => {
    let t = wr.get(e);
    if (!t) return "backend not found.";
    if (t.initialized) return t.backend;
    if (t.aborted) return t.error;
    {
      let n = !!t.initPromise;
      try {
        return n || (t.initPromise = t.backend.init(e)), await t.initPromise, t.initialized = true, t.backend;
      } catch (r) {
        return n || (t.error = `${r}`, t.aborted = true), t.error;
      } finally {
        delete t.initPromise;
      }
    }
  }, Qi = async (e) => {
    let t = e.executionProviders || [], n = t.map((d) => typeof d == "string" ? d : d.name), r = n.length === 0 ? kt : n, o, a = [], s = /* @__PURE__ */ new Set();
    for (let d of r) {
      let c = await jp(d);
      typeof c == "string" ? a.push({ name: d, err: c }) : (o || (o = c), o === c && s.add(d));
    }
    if (!o) throw new Error(`no available backend found. ERR: ${a.map((d) => `[${d.name}] ${d.err}`).join(", ")}`);
    for (let { name: d, err: c } of a) n.includes(d) && console.warn(`removing requested execution provider "${d}" from session options because it is not available: ${c}`);
    let u = t.filter((d) => s.has(typeof d == "string" ? d : d.name));
    return [o, new Proxy(e, { get: (d, c) => c === "executionProviders" ? u : Reflect.get(d, c) })];
  };
});
var Yi = L(() => {
  "use strict";
  Gn();
});
var Xi;
var Ji = L(() => {
  "use strict";
  Xi = "1.23.2";
});
var ea;
var Ee;
var Hn = L(() => {
  "use strict";
  Ji();
  ea = "warning", Ee = { wasm: {}, webgl: {}, webgpu: {}, versions: { common: Xi }, set logLevel(e) {
    if (e !== void 0) {
      if (typeof e != "string" || ["verbose", "info", "warning", "error", "fatal"].indexOf(e) === -1) throw new Error(`Unsupported logging level: ${e}`);
      ea = e;
    }
  }, get logLevel() {
    return ea;
  } };
  Object.defineProperty(Ee, "logLevel", { enumerable: true });
});
var we;
var ta = L(() => {
  "use strict";
  Hn();
  we = Ee;
});
var ra;
var na;
var oa = L(() => {
  "use strict";
  ra = (e, t) => {
    let n = typeof document < "u" ? document.createElement("canvas") : new OffscreenCanvas(1, 1);
    n.width = e.dims[3], n.height = e.dims[2];
    let r = n.getContext("2d");
    if (r != null) {
      let o, a;
      t?.tensorLayout !== void 0 && t.tensorLayout === "NHWC" ? (o = e.dims[2], a = e.dims[3]) : (o = e.dims[3], a = e.dims[2]);
      let s = t?.format !== void 0 ? t.format : "RGB", u = t?.norm, d, c;
      u === void 0 || u.mean === void 0 ? d = [255, 255, 255, 255] : typeof u.mean == "number" ? d = [u.mean, u.mean, u.mean, u.mean] : (d = [u.mean[0], u.mean[1], u.mean[2], 0], u.mean[3] !== void 0 && (d[3] = u.mean[3])), u === void 0 || u.bias === void 0 ? c = [0, 0, 0, 0] : typeof u.bias == "number" ? c = [u.bias, u.bias, u.bias, u.bias] : (c = [u.bias[0], u.bias[1], u.bias[2], 0], u.bias[3] !== void 0 && (c[3] = u.bias[3]));
      let m = a * o, f = 0, g = m, _ = m * 2, b = -1;
      s === "RGBA" ? (f = 0, g = m, _ = m * 2, b = m * 3) : s === "RGB" ? (f = 0, g = m, _ = m * 2) : s === "RBG" && (f = 0, _ = m, g = m * 2);
      for (let w = 0; w < a; w++) for (let x2 = 0; x2 < o; x2++) {
        let v = (e.data[f++] - c[0]) * d[0], $ = (e.data[g++] - c[1]) * d[1], T = (e.data[_++] - c[2]) * d[2], C = b === -1 ? 255 : (e.data[b++] - c[3]) * d[3];
        r.fillStyle = "rgba(" + v + "," + $ + "," + T + "," + C + ")", r.fillRect(x2, w, 1, 1);
      }
      if ("toDataURL" in n) return n.toDataURL();
      throw new Error("toDataURL is not supported");
    } else throw new Error("Can not access image data");
  }, na = (e, t) => {
    let n = typeof document < "u" ? document.createElement("canvas").getContext("2d") : new OffscreenCanvas(1, 1).getContext("2d"), r;
    if (n != null) {
      let o, a, s;
      t?.tensorLayout !== void 0 && t.tensorLayout === "NHWC" ? (o = e.dims[2], a = e.dims[1], s = e.dims[3]) : (o = e.dims[3], a = e.dims[2], s = e.dims[1]);
      let u = t !== void 0 && t.format !== void 0 ? t.format : "RGB", d = t?.norm, c, m;
      d === void 0 || d.mean === void 0 ? c = [255, 255, 255, 255] : typeof d.mean == "number" ? c = [d.mean, d.mean, d.mean, d.mean] : (c = [d.mean[0], d.mean[1], d.mean[2], 255], d.mean[3] !== void 0 && (c[3] = d.mean[3])), d === void 0 || d.bias === void 0 ? m = [0, 0, 0, 0] : typeof d.bias == "number" ? m = [d.bias, d.bias, d.bias, d.bias] : (m = [d.bias[0], d.bias[1], d.bias[2], 0], d.bias[3] !== void 0 && (m[3] = d.bias[3]));
      let f = a * o;
      if (t !== void 0 && (t.format !== void 0 && s === 4 && t.format !== "RGBA" || s === 3 && t.format !== "RGB" && t.format !== "BGR")) throw new Error("Tensor format doesn't match input tensor dims");
      let g = 4, _ = 0, b = 1, w = 2, x2 = 3, v = 0, $ = f, T = f * 2, C = -1;
      u === "RGBA" ? (v = 0, $ = f, T = f * 2, C = f * 3) : u === "RGB" ? (v = 0, $ = f, T = f * 2) : u === "RBG" && (v = 0, T = f, $ = f * 2), r = n.createImageData(o, a);
      for (let A = 0; A < a * o; _ += g, b += g, w += g, x2 += g, A++) r.data[_] = (e.data[v++] - m[0]) * c[0], r.data[b] = (e.data[$++] - m[1]) * c[1], r.data[w] = (e.data[T++] - m[2]) * c[2], r.data[x2] = C === -1 ? 255 : (e.data[C++] - m[3]) * c[3];
    } else throw new Error("Can not access image data");
    return r;
  };
});
var Fn;
var ia;
var aa;
var sa;
var ua;
var la;
var da = L(() => {
  "use strict";
  vr();
  Fn = (e, t) => {
    if (e === void 0) throw new Error("Image buffer must be defined");
    if (t.height === void 0 || t.width === void 0) throw new Error("Image height and width must be defined");
    if (t.tensorLayout === "NHWC") throw new Error("NHWC Tensor layout is not supported yet");
    let { height: n, width: r } = t, o = t.norm ?? { mean: 255, bias: 0 }, a, s;
    typeof o.mean == "number" ? a = [o.mean, o.mean, o.mean, o.mean] : a = [o.mean[0], o.mean[1], o.mean[2], o.mean[3] ?? 255], typeof o.bias == "number" ? s = [o.bias, o.bias, o.bias, o.bias] : s = [o.bias[0], o.bias[1], o.bias[2], o.bias[3] ?? 0];
    let u = t.format !== void 0 ? t.format : "RGBA", d = t.tensorFormat !== void 0 && t.tensorFormat !== void 0 ? t.tensorFormat : "RGB", c = n * r, m = d === "RGBA" ? new Float32Array(c * 4) : new Float32Array(c * 3), f = 4, g = 0, _ = 1, b = 2, w = 3, x2 = 0, v = c, $ = c * 2, T = -1;
    u === "RGB" && (f = 3, g = 0, _ = 1, b = 2, w = -1), d === "RGBA" ? T = c * 3 : d === "RBG" ? (x2 = 0, $ = c, v = c * 2) : d === "BGR" && ($ = 0, v = c, x2 = c * 2);
    for (let A = 0; A < c; A++, g += f, b += f, _ += f, w += f) m[x2++] = (e[g] + s[0]) / a[0], m[v++] = (e[_] + s[1]) / a[1], m[$++] = (e[b] + s[2]) / a[2], T !== -1 && w !== -1 && (m[T++] = (e[w] + s[3]) / a[3]);
    return d === "RGBA" ? new De("float32", m, [1, 4, n, r]) : new De("float32", m, [1, 3, n, r]);
  }, ia = async (e, t) => {
    let n = typeof HTMLImageElement < "u" && e instanceof HTMLImageElement, r = typeof ImageData < "u" && e instanceof ImageData, o = typeof ImageBitmap < "u" && e instanceof ImageBitmap, a = typeof e == "string", s, u = t ?? {}, d = () => {
      if (typeof document < "u") return document.createElement("canvas");
      if (typeof OffscreenCanvas < "u") return new OffscreenCanvas(1, 1);
      throw new Error("Canvas is not supported");
    }, c = (m) => typeof HTMLCanvasElement < "u" && m instanceof HTMLCanvasElement || m instanceof OffscreenCanvas ? m.getContext("2d") : null;
    if (n) {
      let m = d();
      m.width = e.width, m.height = e.height;
      let f = c(m);
      if (f != null) {
        let g = e.height, _ = e.width;
        if (t !== void 0 && t.resizedHeight !== void 0 && t.resizedWidth !== void 0 && (g = t.resizedHeight, _ = t.resizedWidth), t !== void 0) {
          if (u = t, t.tensorFormat !== void 0) throw new Error("Image input config format must be RGBA for HTMLImageElement");
          u.tensorFormat = "RGBA", u.height = g, u.width = _;
        } else u.tensorFormat = "RGBA", u.height = g, u.width = _;
        f.drawImage(e, 0, 0), s = f.getImageData(0, 0, _, g).data;
      } else throw new Error("Can not access image data");
    } else if (r) {
      let m, f;
      if (t !== void 0 && t.resizedWidth !== void 0 && t.resizedHeight !== void 0 ? (m = t.resizedHeight, f = t.resizedWidth) : (m = e.height, f = e.width), t !== void 0 && (u = t), u.format = "RGBA", u.height = m, u.width = f, t !== void 0) {
        let g = d();
        g.width = f, g.height = m;
        let _ = c(g);
        if (_ != null) _.putImageData(e, 0, 0), s = _.getImageData(0, 0, f, m).data;
        else throw new Error("Can not access image data");
      } else s = e.data;
    } else if (o) {
      if (t === void 0) throw new Error("Please provide image config with format for Imagebitmap");
      let m = d();
      m.width = e.width, m.height = e.height;
      let f = c(m);
      if (f != null) {
        let g = e.height, _ = e.width;
        return f.drawImage(e, 0, 0, _, g), s = f.getImageData(0, 0, _, g).data, u.height = g, u.width = _, Fn(s, u);
      } else throw new Error("Can not access image data");
    } else {
      if (a) return new Promise((m, f) => {
        let g = d(), _ = c(g);
        if (!e || !_) return f();
        let b = new Image();
        b.crossOrigin = "Anonymous", b.src = e, b.onload = () => {
          g.width = b.width, g.height = b.height, _.drawImage(b, 0, 0, g.width, g.height);
          let w = _.getImageData(0, 0, g.width, g.height);
          u.height = g.height, u.width = g.width, m(Fn(w.data, u));
        };
      });
      throw new Error("Input data provided is not supported - aborted tensor creation");
    }
    if (s !== void 0) return Fn(s, u);
    throw new Error("Input data provided is not supported - aborted tensor creation");
  }, aa = (e, t) => {
    let { width: n, height: r, download: o, dispose: a } = t, s = [1, r, n, 4];
    return new De({ location: "texture", type: "float32", texture: e, dims: s, download: o, dispose: a });
  }, sa = (e, t) => {
    let { dataType: n, dims: r, download: o, dispose: a } = t;
    return new De({ location: "gpu-buffer", type: n ?? "float32", gpuBuffer: e, dims: r, download: o, dispose: a });
  }, ua = (e, t) => {
    let { dataType: n, dims: r, download: o, dispose: a } = t;
    return new De({ location: "ml-tensor", type: n ?? "float32", mlTensor: e, dims: r, download: o, dispose: a });
  }, la = (e, t, n) => new De({ location: "cpu-pinned", type: e, data: t, dims: n ?? [t.length] });
});
var Ot;
var Jt;
var ca;
var pa;
var ma = L(() => {
  "use strict";
  Ot = /* @__PURE__ */ new Map([["float32", Float32Array], ["uint8", Uint8Array], ["int8", Int8Array], ["uint16", Uint16Array], ["int16", Int16Array], ["int32", Int32Array], ["bool", Uint8Array], ["float64", Float64Array], ["uint32", Uint32Array], ["int4", Uint8Array], ["uint4", Uint8Array]]), Jt = /* @__PURE__ */ new Map([[Float32Array, "float32"], [Uint8Array, "uint8"], [Int8Array, "int8"], [Uint16Array, "uint16"], [Int16Array, "int16"], [Int32Array, "int32"], [Float64Array, "float64"], [Uint32Array, "uint32"]]), ca = false, pa = () => {
    if (!ca) {
      ca = true;
      let e = typeof BigInt64Array < "u" && BigInt64Array.from, t = typeof BigUint64Array < "u" && BigUint64Array.from, n = globalThis.Float16Array, r = typeof n < "u" && n.from;
      e && (Ot.set("int64", BigInt64Array), Jt.set(BigInt64Array, "int64")), t && (Ot.set("uint64", BigUint64Array), Jt.set(BigUint64Array, "uint64")), r ? (Ot.set("float16", n), Jt.set(n, "float16")) : Ot.set("float16", Uint16Array);
    }
  };
});
var fa;
var ha;
var ga = L(() => {
  "use strict";
  vr();
  fa = (e) => {
    let t = 1;
    for (let n = 0; n < e.length; n++) {
      let r = e[n];
      if (typeof r != "number" || !Number.isSafeInteger(r)) throw new TypeError(`dims[${n}] must be an integer, got: ${r}`);
      if (r < 0) throw new RangeError(`dims[${n}] must be a non-negative integer, got: ${r}`);
      t *= r;
    }
    return t;
  }, ha = (e, t) => {
    switch (e.location) {
      case "cpu":
        return new De(e.type, e.data, t);
      case "cpu-pinned":
        return new De({ location: "cpu-pinned", data: e.data, type: e.type, dims: t });
      case "texture":
        return new De({ location: "texture", texture: e.texture, type: e.type, dims: t });
      case "gpu-buffer":
        return new De({ location: "gpu-buffer", gpuBuffer: e.gpuBuffer, type: e.type, dims: t });
      case "ml-tensor":
        return new De({ location: "ml-tensor", mlTensor: e.mlTensor, type: e.type, dims: t });
      default:
        throw new Error(`tensorReshape: tensor location ${e.location} is not supported`);
    }
  };
});
var De;
var vr = L(() => {
  "use strict";
  oa();
  da();
  ma();
  ga();
  De = class {
    constructor(t, n, r) {
      pa();
      let o, a;
      if (typeof t == "object" && "location" in t) switch (this.dataLocation = t.location, o = t.type, a = t.dims, t.location) {
        case "cpu-pinned": {
          let u = Ot.get(o);
          if (!u) throw new TypeError(`unsupported type "${o}" to create tensor from pinned buffer`);
          if (!(t.data instanceof u)) throw new TypeError(`buffer should be of type ${u.name}`);
          this.cpuData = t.data;
          break;
        }
        case "texture": {
          if (o !== "float32") throw new TypeError(`unsupported type "${o}" to create tensor from texture`);
          this.gpuTextureData = t.texture, this.downloader = t.download, this.disposer = t.dispose;
          break;
        }
        case "gpu-buffer": {
          if (o !== "float32" && o !== "float16" && o !== "int32" && o !== "int64" && o !== "uint32" && o !== "uint8" && o !== "bool" && o !== "uint4" && o !== "int4") throw new TypeError(`unsupported type "${o}" to create tensor from gpu buffer`);
          this.gpuBufferData = t.gpuBuffer, this.downloader = t.download, this.disposer = t.dispose;
          break;
        }
        case "ml-tensor": {
          if (o !== "float32" && o !== "float16" && o !== "int32" && o !== "int64" && o !== "uint32" && o !== "uint64" && o !== "int8" && o !== "uint8" && o !== "bool" && o !== "uint4" && o !== "int4") throw new TypeError(`unsupported type "${o}" to create tensor from MLTensor`);
          this.mlTensorData = t.mlTensor, this.downloader = t.download, this.disposer = t.dispose;
          break;
        }
        default:
          throw new Error(`Tensor constructor: unsupported location '${this.dataLocation}'`);
      }
      else {
        let u, d;
        if (typeof t == "string") if (o = t, d = r, t === "string") {
          if (!Array.isArray(n)) throw new TypeError("A string tensor's data must be a string array.");
          u = n;
        } else {
          let c = Ot.get(t);
          if (c === void 0) throw new TypeError(`Unsupported tensor type: ${t}.`);
          if (Array.isArray(n)) {
            if (t === "float16" && c === Uint16Array || t === "uint4" || t === "int4") throw new TypeError(`Creating a ${t} tensor from number array is not supported. Please use ${c.name} as data.`);
            t === "uint64" || t === "int64" ? u = c.from(n, BigInt) : u = c.from(n);
          } else if (n instanceof c) u = n;
          else if (n instanceof Uint8ClampedArray) if (t === "uint8") u = Uint8Array.from(n);
          else throw new TypeError("A Uint8ClampedArray tensor's data must be type of uint8");
          else if (t === "float16" && n instanceof Uint16Array && c !== Uint16Array) u = new globalThis.Float16Array(n.buffer, n.byteOffset, n.length);
          else throw new TypeError(`A ${o} tensor's data must be type of ${c}`);
        }
        else if (d = n, Array.isArray(t)) {
          if (t.length === 0) throw new TypeError("Tensor type cannot be inferred from an empty array.");
          let c = typeof t[0];
          if (c === "string") o = "string", u = t;
          else if (c === "boolean") o = "bool", u = Uint8Array.from(t);
          else throw new TypeError(`Invalid element type of data array: ${c}.`);
        } else if (t instanceof Uint8ClampedArray) o = "uint8", u = Uint8Array.from(t);
        else {
          let c = Jt.get(t.constructor);
          if (c === void 0) throw new TypeError(`Unsupported type for tensor data: ${t.constructor}.`);
          o = c, u = t;
        }
        if (d === void 0) d = [u.length];
        else if (!Array.isArray(d)) throw new TypeError("A tensor's dims must be a number array");
        a = d, this.cpuData = u, this.dataLocation = "cpu";
      }
      let s = fa(a);
      if (this.cpuData && s !== this.cpuData.length && !((o === "uint4" || o === "int4") && Math.ceil(s / 2) === this.cpuData.length)) throw new Error(`Tensor's size(${s}) does not match data length(${this.cpuData.length}).`);
      this.type = o, this.dims = a, this.size = s;
    }
    static async fromImage(t, n) {
      return ia(t, n);
    }
    static fromTexture(t, n) {
      return aa(t, n);
    }
    static fromGpuBuffer(t, n) {
      return sa(t, n);
    }
    static fromMLTensor(t, n) {
      return ua(t, n);
    }
    static fromPinnedBuffer(t, n, r) {
      return la(t, n, r);
    }
    toDataURL(t) {
      return ra(this, t);
    }
    toImageData(t) {
      return na(this, t);
    }
    get data() {
      if (this.ensureValid(), !this.cpuData) throw new Error("The data is not on CPU. Use `getData()` to download GPU data to CPU, or use `texture` or `gpuBuffer` property to access the GPU data directly.");
      return this.cpuData;
    }
    get location() {
      return this.dataLocation;
    }
    get texture() {
      if (this.ensureValid(), !this.gpuTextureData) throw new Error("The data is not stored as a WebGL texture.");
      return this.gpuTextureData;
    }
    get gpuBuffer() {
      if (this.ensureValid(), !this.gpuBufferData) throw new Error("The data is not stored as a WebGPU buffer.");
      return this.gpuBufferData;
    }
    get mlTensor() {
      if (this.ensureValid(), !this.mlTensorData) throw new Error("The data is not stored as a WebNN MLTensor.");
      return this.mlTensorData;
    }
    async getData(t) {
      switch (this.ensureValid(), this.dataLocation) {
        case "cpu":
        case "cpu-pinned":
          return this.data;
        case "texture":
        case "gpu-buffer":
        case "ml-tensor": {
          if (!this.downloader) throw new Error("The current tensor is not created with a specified data downloader.");
          if (this.isDownloading) throw new Error("The current tensor is being downloaded.");
          try {
            this.isDownloading = true;
            let n = await this.downloader();
            return this.downloader = void 0, this.dataLocation = "cpu", this.cpuData = n, t && this.disposer && (this.disposer(), this.disposer = void 0), n;
          } finally {
            this.isDownloading = false;
          }
        }
        default:
          throw new Error(`cannot get data from location: ${this.dataLocation}`);
      }
    }
    dispose() {
      if (this.isDownloading) throw new Error("The current tensor is being downloaded.");
      this.disposer && (this.disposer(), this.disposer = void 0), this.cpuData = void 0, this.gpuTextureData = void 0, this.gpuBufferData = void 0, this.mlTensorData = void 0, this.downloader = void 0, this.isDownloading = void 0, this.dataLocation = "none";
    }
    ensureValid() {
      if (this.dataLocation === "none") throw new Error("The tensor is disposed.");
    }
    reshape(t) {
      if (this.ensureValid(), this.downloader || this.disposer) throw new Error("Cannot reshape a tensor that owns GPU resource.");
      return ha(this, t);
    }
  };
});
var qe;
var qn = L(() => {
  "use strict";
  vr();
  qe = De;
});
var $r;
var ya;
var Ne;
var Me;
var wt;
var vt;
var jn = L(() => {
  "use strict";
  Hn();
  $r = (e, t) => {
    (typeof Ee.trace > "u" ? !Ee.wasm.trace : !Ee.trace) || console.timeStamp(`${e}::ORT::${t}`);
  }, ya = (e, t) => {
    let n = new Error().stack?.split(/\r\n|\r|\n/g) || [], r = false;
    for (let o = 0; o < n.length; o++) {
      if (r && !n[o].includes("TRACE_FUNC")) {
        let a = `FUNC_${e}::${n[o].trim().split(" ")[1]}`;
        t && (a += `::${t}`), $r("CPU", a);
        return;
      }
      n[o].includes("TRACE_FUNC") && (r = true);
    }
  }, Ne = (e) => {
    (typeof Ee.trace > "u" ? !Ee.wasm.trace : !Ee.trace) || ya("BEGIN", e);
  }, Me = (e) => {
    (typeof Ee.trace > "u" ? !Ee.wasm.trace : !Ee.trace) || ya("END", e);
  }, wt = (e) => {
    (typeof Ee.trace > "u" ? !Ee.wasm.trace : !Ee.trace) || console.time(`ORT::${e}`);
  }, vt = (e) => {
    (typeof Ee.trace > "u" ? !Ee.wasm.trace : !Ee.trace) || console.timeEnd(`ORT::${e}`);
  };
});
var xr;
var ba = L(() => {
  "use strict";
  Gn();
  qn();
  jn();
  xr = class e {
    constructor(t) {
      this.handler = t;
    }
    async run(t, n, r) {
      Ne(), wt("InferenceSession.run");
      let o = {}, a = {};
      if (typeof t != "object" || t === null || t instanceof qe || Array.isArray(t)) throw new TypeError("'feeds' must be an object that use input names as keys and OnnxValue as corresponding values.");
      let s = true;
      if (typeof n == "object") {
        if (n === null) throw new TypeError("Unexpected argument[1]: cannot be null.");
        if (n instanceof qe) throw new TypeError("'fetches' cannot be a Tensor");
        if (Array.isArray(n)) {
          if (n.length === 0) throw new TypeError("'fetches' cannot be an empty array.");
          s = false;
          for (let c of n) {
            if (typeof c != "string") throw new TypeError("'fetches' must be a string array or an object.");
            if (this.outputNames.indexOf(c) === -1) throw new RangeError(`'fetches' contains invalid output name: ${c}.`);
            o[c] = null;
          }
          if (typeof r == "object" && r !== null) a = r;
          else if (typeof r < "u") throw new TypeError("'options' must be an object.");
        } else {
          let c = false, m = Object.getOwnPropertyNames(n);
          for (let f of this.outputNames) if (m.indexOf(f) !== -1) {
            let g = n[f];
            (g === null || g instanceof qe) && (c = true, s = false, o[f] = g);
          }
          if (c) {
            if (typeof r == "object" && r !== null) a = r;
            else if (typeof r < "u") throw new TypeError("'options' must be an object.");
          } else a = n;
        }
      } else if (typeof n < "u") throw new TypeError("Unexpected argument[1]: must be 'fetches' or 'options'.");
      for (let c of this.inputNames) if (typeof t[c] > "u") throw new Error(`input '${c}' is missing in 'feeds'.`);
      if (s) for (let c of this.outputNames) o[c] = null;
      let u = await this.handler.run(t, o, a), d = {};
      for (let c in u) if (Object.hasOwnProperty.call(u, c)) {
        let m = u[c];
        m instanceof qe ? d[c] = m : d[c] = new qe(m.type, m.data, m.dims);
      }
      return vt("InferenceSession.run"), Me(), d;
    }
    async release() {
      return this.handler.dispose();
    }
    static async create(t, n, r, o) {
      Ne(), wt("InferenceSession.create");
      let a, s = {};
      if (typeof t == "string") {
        if (a = t, typeof n == "object" && n !== null) s = n;
        else if (typeof n < "u") throw new TypeError("'options' must be an object.");
      } else if (t instanceof Uint8Array) {
        if (a = t, typeof n == "object" && n !== null) s = n;
        else if (typeof n < "u") throw new TypeError("'options' must be an object.");
      } else if (t instanceof ArrayBuffer || typeof SharedArrayBuffer < "u" && t instanceof SharedArrayBuffer) {
        let m = t, f = 0, g = t.byteLength;
        if (typeof n == "object" && n !== null) s = n;
        else if (typeof n == "number") {
          if (f = n, !Number.isSafeInteger(f)) throw new RangeError("'byteOffset' must be an integer.");
          if (f < 0 || f >= m.byteLength) throw new RangeError(`'byteOffset' is out of range [0, ${m.byteLength}).`);
          if (g = t.byteLength - f, typeof r == "number") {
            if (g = r, !Number.isSafeInteger(g)) throw new RangeError("'byteLength' must be an integer.");
            if (g <= 0 || f + g > m.byteLength) throw new RangeError(`'byteLength' is out of range (0, ${m.byteLength - f}].`);
            if (typeof o == "object" && o !== null) s = o;
            else if (typeof o < "u") throw new TypeError("'options' must be an object.");
          } else if (typeof r < "u") throw new TypeError("'byteLength' must be a number.");
        } else if (typeof n < "u") throw new TypeError("'options' must be an object.");
        a = new Uint8Array(m, f, g);
      } else throw new TypeError("Unexpected argument[0]: must be 'path' or 'buffer'.");
      let [u, d] = await Qi(s), c = await u.createInferenceSessionHandler(a, d);
      return vt("InferenceSession.create"), Me(), new e(c);
    }
    startProfiling() {
      this.handler.startProfiling();
    }
    endProfiling() {
      this.handler.endProfiling();
    }
    get inputNames() {
      return this.handler.inputNames;
    }
    get outputNames() {
      return this.handler.outputNames;
    }
    get inputMetadata() {
      return this.handler.inputMetadata;
    }
    get outputMetadata() {
      return this.handler.outputMetadata;
    }
  };
});
var Kp;
var _a = L(() => {
  "use strict";
  ba();
  Kp = xr;
});
var wa = L(() => {
  "use strict";
});
var va = L(() => {
  "use strict";
});
var $a = L(() => {
  "use strict";
});
var xa = L(() => {
  "use strict";
});
var Kn = {};
Wt(Kn, { InferenceSession: () => Kp, TRACE: () => $r, TRACE_EVENT_BEGIN: () => wt, TRACE_EVENT_END: () => vt, TRACE_FUNC_BEGIN: () => Ne, TRACE_FUNC_END: () => Me, Tensor: () => qe, env: () => we, registerBackend: () => Pt });
var Ve = L(() => {
  "use strict";
  Yi();
  ta();
  _a();
  qn();
  wa();
  va();
  jn();
  $a();
  xa();
});
var Sr = L(() => {
  "use strict";
});
var Ia = {};
Wt(Ia, { default: () => Zp });
var Ta;
var Ca;
var Zp;
var Aa = L(() => {
  "use strict";
  Zn();
  $t();
  Tr();
  Ta = "ort-wasm-proxy-worker", Ca = globalThis.self?.name === Ta;
  Ca && (self.onmessage = (e) => {
    let { type: t, in: n } = e.data;
    try {
      switch (t) {
        case "init-wasm":
          Cr(n.wasm).then(() => {
            Ir(n).then(() => {
              postMessage({ type: t });
            }, (r) => {
              postMessage({ type: t, err: r });
            });
          }, (r) => {
            postMessage({ type: t, err: r });
          });
          break;
        case "init-ep": {
          let { epName: r, env: o } = n;
          Ar(o, r).then(() => {
            postMessage({ type: t });
          }, (a) => {
            postMessage({ type: t, err: a });
          });
          break;
        }
        case "copy-from": {
          let { buffer: r } = n, o = er(r);
          postMessage({ type: t, out: o });
          break;
        }
        case "create": {
          let { model: r, options: o } = n;
          Er(r, o).then((a) => {
            postMessage({ type: t, out: a });
          }, (a) => {
            postMessage({ type: t, err: a });
          });
          break;
        }
        case "release":
          kr(n), postMessage({ type: t });
          break;
        case "run": {
          let { sessionId: r, inputIndices: o, inputs: a, outputIndices: s, options: u } = n;
          Pr(r, o, a, s, new Array(s.length).fill(null), u).then((d) => {
            d.some((c) => c[3] !== "cpu") ? postMessage({ type: t, err: "Proxy does not support non-cpu tensor location." }) : postMessage({ type: t, out: d }, zr([...a, ...d]));
          }, (d) => {
            postMessage({ type: t, err: d });
          });
          break;
        }
        case "end-profiling":
          Or(n), postMessage({ type: t });
          break;
        default:
      }
    } catch (r) {
      postMessage({ type: t, err: r });
    }
  });
  Zp = Ca ? null : (e) => new Worker(e ?? Le, { type: "module", name: Ta });
});
var ka = {};
Wt(ka, { default: () => Qp });
var Ea;
var Qp;
var Yp;
var Pa = L(() => {
  "use strict";
  Ea = async function(e = {}) {
    var t, n, r = e, o = new Promise((i, l) => {
      t = i, n = l;
    }), a = typeof window == "object", s = typeof WorkerGlobalScope < "u", u = s && self.name?.startsWith("em-pthread");
    r.mountExternalData = (i, l) => {
      i.startsWith("./") && (i = i.substring(2)), (r.Fb || (r.Fb = /* @__PURE__ */ new Map())).set(i, l);
    }, r.unmountExternalData = () => {
      delete r.Fb;
    };
    var d = globalThis.SharedArrayBuffer ?? new WebAssembly.Memory({ initial: 0, maximum: 0, qc: true }).buffer.constructor;
    let c = (i) => async (...l) => {
      try {
        if (r.Gb) throw Error("Session already started");
        let p = r.Gb = { ec: l[0], errors: [] }, h = await i(...l);
        if (r.Gb !== p) throw Error("Session mismatch");
        r.Kb?.flush();
        let y = p.errors;
        if (0 < y.length) {
          let S = await Promise.all(y);
          if (S = S.filter((k) => k), 0 < S.length) throw Error(S.join(`
`));
        }
        return h;
      } finally {
        r.Gb = null;
      }
    };
    r.jsepInit = (i, l) => {
      if (i === "webgpu") {
        [r.Kb, r.Vb, r.Zb, r.Lb, r.Yb, r.Ab, r.$b, r.bc, r.Wb, r.Xb, r.ac] = l;
        let p = r.Kb;
        r.jsepRegisterBuffer = (h, y, S, k) => p.registerBuffer(h, y, S, k), r.jsepGetBuffer = (h) => p.getBuffer(h), r.jsepCreateDownloader = (h, y, S) => p.createDownloader(h, y, S), r.jsepOnCreateSession = (h) => {
          p.onCreateSession(h);
        }, r.jsepOnReleaseSession = (h) => {
          p.onReleaseSession(h);
        }, r.jsepOnRunStart = (h) => p.onRunStart(h), r.cc = (h, y) => {
          p.upload(h, y);
        };
      } else if (i === "webnn") {
        let p = l[0];
        [r.oc, r.Ob, r.webnnEnsureTensor, r.Pb, r.webnnDownloadTensor, r.nc, r.webnnEnableTraceEvent] = l.slice(1), r.webnnReleaseTensorId = r.Ob, r.webnnUploadTensor = r.Pb, r.webnnRegisterMLContext = r.nc, r.webnnOnRunStart = (h) => p.onRunStart(h), r.webnnOnRunEnd = p.onRunEnd.bind(p), r.webnnOnReleaseSession = (h) => {
          p.onReleaseSession(h);
        }, r.webnnCreateMLTensorDownloader = (h, y) => p.createMLTensorDownloader(h, y), r.webnnRegisterMLTensor = (h, y, S, k) => p.registerMLTensor(h, y, S, k), r.webnnCreateMLContext = (h) => p.createMLContext(h), r.webnnRegisterMLConstant = (h, y, S, k, B, U) => p.registerMLConstant(h, y, S, k, B, r.Fb, U), r.webnnRegisterGraphInput = p.registerGraphInput.bind(p), r.webnnIsGraphInput = p.isGraphInput.bind(p), r.webnnRegisterGraphOutput = p.registerGraphOutput.bind(p), r.webnnIsGraphOutput = p.isGraphOutput.bind(p), r.webnnCreateTemporaryTensor = p.createTemporaryTensor.bind(p), r.webnnIsGraphInputOutputTypeSupported = p.isGraphInputOutputTypeSupported.bind(p);
      }
    };
    let m = () => {
      let i = (l, p, h) => (...y) => {
        let S = Xe2, k = p?.();
        y = l(...y);
        let B = p?.();
        return k !== B && (l = B, h(k), p = h = null), Xe2 != S ? new Promise((U, G) => {
          kn2 = { resolve: U, reject: G };
        }) : y;
      };
      (() => {
        for (let l of ["_OrtAppendExecutionProvider", "_OrtCreateSession", "_OrtRun", "_OrtRunWithBinding", "_OrtBindInput"]) r[l] = i(r[l], () => r[l], (p) => r[l] = p);
      })(), c !== void 0 && (r._OrtRun = c(r._OrtRun), r._OrtRunWithBinding = c(r._OrtRunWithBinding)), m = void 0;
    };
    r.asyncInit = () => {
      m?.();
    };
    var f, g, _ = (i, l) => {
      throw l;
    }, b = import.meta.url, w = "";
    if (a || s) {
      try {
        w = new URL(".", b).href;
      } catch {
      }
      s && (g = (i) => {
        var l = new XMLHttpRequest();
        return l.open("GET", i, false), l.responseType = "arraybuffer", l.send(null), new Uint8Array(l.response);
      }), f = async (i) => {
        if (ce(i)) return new Promise((p, h) => {
          var y = new XMLHttpRequest();
          y.open("GET", i, true), y.responseType = "arraybuffer", y.onload = () => {
            y.status == 200 || y.status == 0 && y.response ? p(y.response) : h(y.status);
          }, y.onerror = h, y.send(null);
        });
        var l = await fetch(i, { credentials: "same-origin" });
        if (l.ok) return l.arrayBuffer();
        throw Error(l.status + " : " + l.url);
      };
    }
    var x2, v, $, T, C, A, I, z2, D, R, H, q, Y, ne, F2, me = console.log.bind(console), oe2 = console.error.bind(console), j2 = me, ie = oe2, Z = false, ce = (i) => i.startsWith("file://");
    function Te2() {
      return v.buffer != C.buffer && fe(), C;
    }
    function pe2() {
      return v.buffer != C.buffer && fe(), A;
    }
    function J() {
      return v.buffer != C.buffer && fe(), I;
    }
    function V() {
      return v.buffer != C.buffer && fe(), z2;
    }
    function O() {
      return v.buffer != C.buffer && fe(), D;
    }
    function X() {
      return v.buffer != C.buffer && fe(), R;
    }
    function ze2() {
      return v.buffer != C.buffer && fe(), H;
    }
    function Oe() {
      return v.buffer != C.buffer && fe(), ne;
    }
    if (u) {
      let i = function(l) {
        try {
          var p = l.data, h = p.Db;
          if (h === "load") {
            let y = [];
            self.onmessage = (S) => y.push(S), self.startWorker = () => {
              postMessage({ Db: "loaded" });
              for (let S of y) i(S);
              self.onmessage = i;
            };
            for (let S of p.Sb) r[S] && !r[S].proxy || (r[S] = (...k) => {
              postMessage({ Db: "callHandler", Rb: S, args: k });
            }, S == "print" && (j2 = r[S]), S == "printErr" && (ie = r[S]));
            v = p.kc, fe(), F2(p.lc);
          } else if (h === "run") {
            vc(p.Bb), Mn2(p.Bb, 0, 0, 1, 0, 0), qo2(), An2(p.Bb), xe2 || (Ui(), xe2 = true);
            try {
              $c(p.hc, p.Jb);
            } catch (y) {
              if (y != "unwind") throw y;
            }
          } else p.target !== "setimmediate" && (h === "checkMailbox" ? xe2 && dr() : h && (ie(`worker: received unknown command ${h}`), ie(p)));
        } catch (y) {
          throw Ni(), y;
        }
      };
      var Tg = i, xe2 = false;
      self.onunhandledrejection = (l) => {
        throw l.reason || l;
      }, self.onmessage = i;
    }
    function fe() {
      var i = v.buffer;
      r.HEAP8 = C = new Int8Array(i), I = new Int16Array(i), r.HEAPU8 = A = new Uint8Array(i), z2 = new Uint16Array(i), r.HEAP32 = D = new Int32Array(i), r.HEAPU32 = R = new Uint32Array(i), H = new Float32Array(i), ne = new Float64Array(i), q = new BigInt64Array(i), Y = new BigUint64Array(i);
    }
    function Fe() {
      u ? startWorker(r) : M.Da();
    }
    var mt2, ft2 = 0, Nt2 = null;
    function No() {
      if (--ft2 == 0 && Nt2) {
        var i = Nt2;
        Nt2 = null, i();
      }
    }
    function ht2(i) {
      throw ie(i = "Aborted(" + i + ")"), Z = true, i = new WebAssembly.RuntimeError(i + ". Build with -sASSERTIONS for more info."), n(i), i;
    }
    function Vo2() {
      return { a: { L: Lp, Aa: Vp, b: Sc, $: Qo2, A: Jo2, pa: ei, X: ti, Z: ri, qa: ni, na: oi, ga: ii, ma: ai, J: si, Y: ui, V: li, oa: di, W: ci, va: Tc, E: Ic, Q: Ac, O: kc, D: Oc, v: zc, s: Dc, P: Bc, z: Wc, R: Gc, ja: Hc, T: Fc, aa: qc, M: jc, F: Kc, ia: An2, sa: Zc, r: Qc, Ca: Yc, w: ep, o: tp, m: np, c: Sn2, Ba: op, n: ip, j: up, u: lp, p: dp, f: cp, t: pp, l: mp, e: fp, k: hp, h: gp, g: yp, d: bp, da: _p, ea: wp, fa: vp, ba: Si, ca: Ti, N: Ci, xa: xp, ua: Cp, i: Ip, C: Ap, G: Ep, ta: Sp, x: kp, ra: Pp, U: Op, q: $p, y: zp, K: Dp, S: Bp, za: Mp, ya: Rp, ka: ki, la: Pi, _: wn2, B: Oi, I: zi, ha: Di, H: Bi, a: v, wa: _n2 } };
    }
    class yn2 {
      constructor(l) {
        __publicField(this, "name", "ExitStatus");
        this.message = `Program terminated with exit(${l})`, this.status = l;
      }
    }
    var Lo = (i) => {
      i.terminate(), i.onmessage = () => {
      };
    }, bn2 = [], Wo = (i) => {
      yt2.length == 0 && (Ko2(), jo2(yt2[0]));
      var l = yt2.pop();
      if (!l) return 6;
      Zt2.push(l), It[i.Bb] = l, l.Bb = i.Bb;
      var p = { Db: "run", hc: i.fc, Jb: i.Jb, Bb: i.Bb };
      return l.postMessage(p, i.Nb), 0;
    }, gt2 = 0, $e2 = (i, l, ...p) => {
      for (var h = 2 * p.length, y = Nn2(), S = Un2(8 * h), k = S >>> 3, B = 0; B < p.length; B++) {
        var U = p[B];
        typeof U == "bigint" ? (q[k + 2 * B] = 1n, q[k + 2 * B + 1] = U) : (q[k + 2 * B] = 0n, Oe()[k + 2 * B + 1 >>> 0] = U);
      }
      return i = Vi(i, 0, h, S, l), _r(y), i;
    };
    function _n2(i) {
      if (u) return $e2(0, 1, i);
      if (T = i, !(0 < gt2)) {
        for (var l of Zt2) Lo(l);
        for (l of yt2) Lo(l);
        yt2 = [], Zt2 = [], It = {}, Z = true;
      }
      _(0, new yn2(i));
    }
    function Go(i) {
      if (u) return $e2(1, 0, i);
      wn2(i);
    }
    var wn2 = (i) => {
      if (T = i, u) throw Go(i), "unwind";
      _n2(i);
    }, yt2 = [], Zt2 = [], Ho2 = [], It = {}, Fo = (i) => {
      var l = i.Bb;
      delete It[l], yt2.push(i), Zt2.splice(Zt2.indexOf(i), 1), i.Bb = 0, Li(l);
    };
    function qo2() {
      Ho2.forEach((i) => i());
    }
    var jo2 = (i) => new Promise((l) => {
      i.onmessage = (y) => {
        var S = (y = y.data).Db;
        if (y.Hb && y.Hb != Bn2()) {
          var k = It[y.Hb];
          k ? k.postMessage(y, y.Nb) : ie(`Internal error! Worker sent a message "${S}" to target pthread ${y.Hb}, but that thread no longer exists!`);
        } else S === "checkMailbox" ? dr() : S === "spawnThread" ? Wo(y) : S === "cleanupThread" ? Fo(It[y.ic]) : S === "loaded" ? (i.loaded = true, l(i)) : y.target === "setimmediate" ? i.postMessage(y) : S === "callHandler" ? r[y.Rb](...y.args) : S && ie(`worker sent an unknown command ${S}`);
      }, i.onerror = (y) => {
        throw ie(`worker sent an error! ${y.filename}:${y.lineno}: ${y.message}`), y;
      };
      var p, h = [];
      for (p of []) r.propertyIsEnumerable(p) && h.push(p);
      i.postMessage({ Db: "load", Sb: h, kc: v, lc: $ });
    });
    function Ko2() {
      var i = new Worker((() => {
        let l = URL;
        return import.meta.url > "file:" && import.meta.url < "file;" ? new l("ort.bundle.min.mjs", import.meta.url) : new URL(import.meta.url);
      })(), { type: "module", workerData: "em-pthread", name: "em-pthread" });
      yt2.push(i);
    }
    var vc = (i) => {
      fe();
      var l = X()[i + 52 >>> 2 >>> 0];
      i = X()[i + 56 >>> 2 >>> 0], Hi(l, l - i), _r(l);
    }, $c = (i, l) => {
      gt2 = 0, i = Fi(i, l), 0 < gt2 ? T = i : Rn2(i);
    };
    class xc {
      constructor(l) {
        this.Ib = l - 24;
      }
    }
    function Sc(i, l, p) {
      var h = new xc(i >>>= 0);
      throw l >>>= 0, p >>>= 0, X()[h.Ib + 16 >>> 2 >>> 0] = 0, X()[h.Ib + 4 >>> 2 >>> 0] = l, X()[h.Ib + 8 >>> 2 >>> 0] = p, i;
    }
    function Zo2(i, l, p, h) {
      return u ? $e2(2, 1, i, l, p, h) : Qo2(i, l, p, h);
    }
    function Qo2(i, l, p, h) {
      if (i >>>= 0, p >>>= 0, h >>>= 0, d === void 0) return 6;
      var y = [];
      return u && y.length === 0 ? Zo2(i, l >>>= 0, p, h) : (i = { fc: p, Bb: i, Jb: h, Nb: y }, u ? (i.Db = "spawnThread", postMessage(i, y), 0) : Wo(i));
    }
    var Yo2 = typeof TextDecoder < "u" ? new TextDecoder() : void 0, Xo2 = (i, l = 0, p = NaN) => {
      var h = (l >>>= 0) + p;
      for (p = l; i[p] && !(p >= h); ) ++p;
      if (16 < p - l && i.buffer && Yo2) return Yo2.decode(i.buffer instanceof ArrayBuffer ? i.subarray(l, p) : i.slice(l, p));
      for (h = ""; l < p; ) {
        var y = i[l++];
        if (128 & y) {
          var S = 63 & i[l++];
          if ((224 & y) == 192) h += String.fromCharCode((31 & y) << 6 | S);
          else {
            var k = 63 & i[l++];
            65536 > (y = (240 & y) == 224 ? (15 & y) << 12 | S << 6 | k : (7 & y) << 18 | S << 12 | k << 6 | 63 & i[l++]) ? h += String.fromCharCode(y) : (y -= 65536, h += String.fromCharCode(55296 | y >> 10, 56320 | 1023 & y));
          }
        } else h += String.fromCharCode(y);
      }
      return h;
    }, Ce2 = (i, l) => (i >>>= 0) ? Xo2(pe2(), i, l) : "";
    function Jo2(i, l, p) {
      return u ? $e2(3, 1, i, l, p) : 0;
    }
    function ei(i, l) {
      if (u) return $e2(4, 1, i, l);
    }
    function ti(i, l) {
      if (u) return $e2(5, 1, i, l);
    }
    function ri(i, l, p) {
      if (u) return $e2(6, 1, i, l, p);
    }
    function ni(i, l, p) {
      return u ? $e2(7, 1, i, l, p) : 0;
    }
    function oi(i, l) {
      if (u) return $e2(8, 1, i, l);
    }
    function ii(i, l, p) {
      if (u) return $e2(9, 1, i, l, p);
    }
    function ai(i, l, p, h) {
      if (u) return $e2(10, 1, i, l, p, h);
    }
    function si(i, l, p, h) {
      if (u) return $e2(11, 1, i, l, p, h);
    }
    function ui(i, l, p, h) {
      if (u) return $e2(12, 1, i, l, p, h);
    }
    function li(i) {
      if (u) return $e2(13, 1, i);
    }
    function di(i, l) {
      if (u) return $e2(14, 1, i, l);
    }
    function ci(i, l, p) {
      if (u) return $e2(15, 1, i, l, p);
    }
    var pi, Tc = () => ht2(""), Ye = (i) => {
      for (var l = ""; pe2()[i >>> 0]; ) l += pi[pe2()[i++ >>> 0]];
      return l;
    }, vn2 = {}, $n2 = {}, Cc = {}, Vt2 = r.BindingError = class extends Error {
      constructor(i) {
        super(i), this.name = "BindingError";
      }
    };
    function st2(i, l, p = {}) {
      return (function(h, y, S = {}) {
        var k = y.name;
        if (!h) throw new Vt2(`type "${k}" must have a positive integer typeid pointer`);
        if ($n2.hasOwnProperty(h)) {
          if (S.Tb) return;
          throw new Vt2(`Cannot register type '${k}' twice`);
        }
        $n2[h] = y, delete Cc[h], vn2.hasOwnProperty(h) && (y = vn2[h], delete vn2[h], y.forEach((B) => B()));
      })(i, l, p);
    }
    var mi = (i, l, p) => {
      switch (l) {
        case 1:
          return p ? (h) => Te2()[h >>> 0] : (h) => pe2()[h >>> 0];
        case 2:
          return p ? (h) => J()[h >>> 1 >>> 0] : (h) => V()[h >>> 1 >>> 0];
        case 4:
          return p ? (h) => O()[h >>> 2 >>> 0] : (h) => X()[h >>> 2 >>> 0];
        case 8:
          return p ? (h) => q[h >>> 3] : (h) => Y[h >>> 3];
        default:
          throw new TypeError(`invalid integer width (${l}): ${i}`);
      }
    };
    function Ic(i, l, p) {
      p >>>= 0, st2(i >>>= 0, { name: l = Ye(l >>> 0), fromWireType: (h) => h, toWireType: function(h, y) {
        if (typeof y != "bigint" && typeof y != "number") throw y = y === null ? "null" : (h = typeof y) == "object" || h === "array" || h === "function" ? y.toString() : "" + y, new TypeError(`Cannot convert "${y}" to ${this.name}`);
        return typeof y == "number" && (y = BigInt(y)), y;
      }, Cb: bt2, readValueFromPointer: mi(l, p, l.indexOf("u") == -1), Eb: null });
    }
    var bt2 = 8;
    function Ac(i, l, p, h) {
      st2(i >>>= 0, { name: l = Ye(l >>> 0), fromWireType: function(y) {
        return !!y;
      }, toWireType: function(y, S) {
        return S ? p : h;
      }, Cb: bt2, readValueFromPointer: function(y) {
        return this.fromWireType(pe2()[y >>> 0]);
      }, Eb: null });
    }
    var xn2 = [], ut2 = [];
    function Sn2(i) {
      9 < (i >>>= 0) && --ut2[i + 1] == 0 && (ut2[i] = void 0, xn2.push(i));
    }
    var Be = (i) => {
      if (!i) throw new Vt2(`Cannot use deleted val. handle = ${i}`);
      return ut2[i];
    }, Ge2 = (i) => {
      switch (i) {
        case void 0:
          return 2;
        case null:
          return 4;
        case true:
          return 6;
        case false:
          return 8;
        default:
          let l = xn2.pop() || ut2.length;
          return ut2[l] = i, ut2[l + 1] = 1, l;
      }
    };
    function Tn2(i) {
      return this.fromWireType(X()[i >>> 2 >>> 0]);
    }
    var Ec = { name: "emscripten::val", fromWireType: (i) => {
      var l = Be(i);
      return Sn2(i), l;
    }, toWireType: (i, l) => Ge2(l), Cb: bt2, readValueFromPointer: Tn2, Eb: null };
    function kc(i) {
      return st2(i >>> 0, Ec);
    }
    var Pc = (i, l) => {
      switch (l) {
        case 4:
          return function(p) {
            return this.fromWireType(ze2()[p >>> 2 >>> 0]);
          };
        case 8:
          return function(p) {
            return this.fromWireType(Oe()[p >>> 3 >>> 0]);
          };
        default:
          throw new TypeError(`invalid float width (${l}): ${i}`);
      }
    };
    function Oc(i, l, p) {
      p >>>= 0, st2(i >>>= 0, { name: l = Ye(l >>> 0), fromWireType: (h) => h, toWireType: (h, y) => y, Cb: bt2, readValueFromPointer: Pc(l, p), Eb: null });
    }
    function zc(i, l, p, h, y) {
      if (i >>>= 0, p >>>= 0, l = Ye(l >>> 0), y === -1 && (y = 4294967295), y = (B) => B, h === 0) {
        var S = 32 - 8 * p;
        y = (B) => B << S >>> S;
      }
      var k = l.includes("unsigned") ? function(B, U) {
        return U >>> 0;
      } : function(B, U) {
        return U;
      };
      st2(i, { name: l, fromWireType: y, toWireType: k, Cb: bt2, readValueFromPointer: mi(l, p, h !== 0), Eb: null });
    }
    function Dc(i, l, p) {
      function h(S) {
        var k = X()[S >>> 2 >>> 0];
        return S = X()[S + 4 >>> 2 >>> 0], new y(Te2().buffer, S, k);
      }
      var y = [Int8Array, Uint8Array, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array][l];
      st2(i >>>= 0, { name: p = Ye(p >>> 0), fromWireType: h, Cb: bt2, readValueFromPointer: h }, { Tb: true });
    }
    var At = (i, l, p) => {
      var h = pe2();
      if (l >>>= 0, 0 < p) {
        var y = l;
        p = l + p - 1;
        for (var S = 0; S < i.length; ++S) {
          var k = i.charCodeAt(S);
          if (55296 <= k && 57343 >= k && (k = 65536 + ((1023 & k) << 10) | 1023 & i.charCodeAt(++S)), 127 >= k) {
            if (l >= p) break;
            h[l++ >>> 0] = k;
          } else {
            if (2047 >= k) {
              if (l + 1 >= p) break;
              h[l++ >>> 0] = 192 | k >> 6;
            } else {
              if (65535 >= k) {
                if (l + 2 >= p) break;
                h[l++ >>> 0] = 224 | k >> 12;
              } else {
                if (l + 3 >= p) break;
                h[l++ >>> 0] = 240 | k >> 18, h[l++ >>> 0] = 128 | k >> 12 & 63;
              }
              h[l++ >>> 0] = 128 | k >> 6 & 63;
            }
            h[l++ >>> 0] = 128 | 63 & k;
          }
        }
        h[l >>> 0] = 0, i = l - y;
      } else i = 0;
      return i;
    }, Cn2 = (i) => {
      for (var l = 0, p = 0; p < i.length; ++p) {
        var h = i.charCodeAt(p);
        127 >= h ? l++ : 2047 >= h ? l += 2 : 55296 <= h && 57343 >= h ? (l += 4, ++p) : l += 3;
      }
      return l;
    };
    function Bc(i, l) {
      st2(i >>>= 0, { name: l = Ye(l >>> 0), fromWireType: function(p) {
        for (var h, y = X()[p >>> 2 >>> 0], S = p + 4, k = S, B = 0; B <= y; ++B) {
          var U = S + B;
          B != y && pe2()[U >>> 0] != 0 || (k = Ce2(k, U - k), h === void 0 ? h = k : (h += "\0", h += k), k = U + 1);
        }
        return lt2(p), h;
      }, toWireType: function(p, h) {
        h instanceof ArrayBuffer && (h = new Uint8Array(h));
        var y = typeof h == "string";
        if (!(y || ArrayBuffer.isView(h) && h.BYTES_PER_ELEMENT == 1)) throw new Vt2("Cannot pass non-string to std::string");
        var S = y ? Cn2(h) : h.length, k = br(4 + S + 1), B = k + 4;
        return X()[k >>> 2 >>> 0] = S, y ? At(h, B, S + 1) : pe2().set(h, B >>> 0), p !== null && p.push(lt2, k), k;
      }, Cb: bt2, readValueFromPointer: Tn2, Eb(p) {
        lt2(p);
      } });
    }
    var fi = typeof TextDecoder < "u" ? new TextDecoder("utf-16le") : void 0, Mc = (i, l) => {
      for (var p = i >> 1, h = p + l / 2; !(p >= h) && V()[p >>> 0]; ) ++p;
      if (32 < (p <<= 1) - i && fi) return fi.decode(pe2().slice(i, p));
      for (p = "", h = 0; !(h >= l / 2); ++h) {
        var y = J()[i + 2 * h >>> 1 >>> 0];
        if (y == 0) break;
        p += String.fromCharCode(y);
      }
      return p;
    }, Rc = (i, l, p) => {
      if (p ?? (p = 2147483647), 2 > p) return 0;
      var h = l;
      p = (p -= 2) < 2 * i.length ? p / 2 : i.length;
      for (var y = 0; y < p; ++y) {
        var S = i.charCodeAt(y);
        J()[l >>> 1 >>> 0] = S, l += 2;
      }
      return J()[l >>> 1 >>> 0] = 0, l - h;
    }, Uc = (i) => 2 * i.length, Nc = (i, l) => {
      for (var p = 0, h = ""; !(p >= l / 4); ) {
        var y = O()[i + 4 * p >>> 2 >>> 0];
        if (y == 0) break;
        ++p, 65536 <= y ? (y -= 65536, h += String.fromCharCode(55296 | y >> 10, 56320 | 1023 & y)) : h += String.fromCharCode(y);
      }
      return h;
    }, Vc = (i, l, p) => {
      if (l >>>= 0, p ?? (p = 2147483647), 4 > p) return 0;
      var h = l;
      p = h + p - 4;
      for (var y = 0; y < i.length; ++y) {
        var S = i.charCodeAt(y);
        if (55296 <= S && 57343 >= S && (S = 65536 + ((1023 & S) << 10) | 1023 & i.charCodeAt(++y)), O()[l >>> 2 >>> 0] = S, (l += 4) + 4 > p) break;
      }
      return O()[l >>> 2 >>> 0] = 0, l - h;
    }, Lc = (i) => {
      for (var l = 0, p = 0; p < i.length; ++p) {
        var h = i.charCodeAt(p);
        55296 <= h && 57343 >= h && ++p, l += 4;
      }
      return l;
    };
    function Wc(i, l, p) {
      if (i >>>= 0, l >>>= 0, p = Ye(p >>>= 0), l === 2) var h = Mc, y = Rc, S = Uc, k = (B) => V()[B >>> 1 >>> 0];
      else l === 4 && (h = Nc, y = Vc, S = Lc, k = (B) => X()[B >>> 2 >>> 0]);
      st2(i, { name: p, fromWireType: (B) => {
        for (var U, G = X()[B >>> 2 >>> 0], Q = B + 4, re2 = 0; re2 <= G; ++re2) {
          var de = B + 4 + re2 * l;
          re2 != G && k(de) != 0 || (Q = h(Q, de - Q), U === void 0 ? U = Q : (U += "\0", U += Q), Q = de + l);
        }
        return lt2(B), U;
      }, toWireType: (B, U) => {
        if (typeof U != "string") throw new Vt2(`Cannot pass non-string to C++ string type ${p}`);
        var G = S(U), Q = br(4 + G + l);
        return X()[Q >>> 2 >>> 0] = G / l, y(U, Q + 4, G + l), B !== null && B.push(lt2, Q), Q;
      }, Cb: bt2, readValueFromPointer: Tn2, Eb(B) {
        lt2(B);
      } });
    }
    function Gc(i, l) {
      st2(i >>>= 0, { Ub: true, name: l = Ye(l >>> 0), Cb: 0, fromWireType: () => {
      }, toWireType: () => {
      } });
    }
    function Hc(i) {
      Mn2(i >>> 0, !s, 1, !a, 131072, false), qo2();
    }
    var In2 = (i) => {
      if (!Z) try {
        if (i(), !(0 < gt2)) try {
          u ? Rn2(T) : wn2(T);
        } catch (l) {
          l instanceof yn2 || l == "unwind" || _(0, l);
        }
      } catch (l) {
        l instanceof yn2 || l == "unwind" || _(0, l);
      }
    };
    function An2(i) {
      i >>>= 0, typeof Atomics.jc == "function" && (Atomics.jc(O(), i >>> 2, i).value.then(dr), i += 128, Atomics.store(O(), i >>> 2, 1));
    }
    var dr = () => {
      var i = Bn2();
      i && (An2(i), In2(Gi));
    };
    function Fc(i, l) {
      (i >>>= 0) == l >>> 0 ? setTimeout(dr) : u ? postMessage({ Hb: i, Db: "checkMailbox" }) : (i = It[i]) && i.postMessage({ Db: "checkMailbox" });
    }
    var En2 = [];
    function qc(i, l, p, h, y) {
      for (l >>>= 0, h /= 2, En2.length = h, p = y >>> 0 >>> 3, y = 0; y < h; y++) En2[y] = q[p + 2 * y] ? q[p + 2 * y + 1] : Oe()[p + 2 * y + 1 >>> 0];
      return (l ? Dn2[l] : Np[i])(...En2);
    }
    var jc = () => {
      gt2 = 0;
    };
    function Kc(i) {
      i >>>= 0, u ? postMessage({ Db: "cleanupThread", ic: i }) : Fo(It[i]);
    }
    function Zc(i) {
    }
    var cr = (i, l) => {
      var p = $n2[i];
      if (p === void 0) throw i = Ri(i), p = Ye(i), lt2(i), new Vt2(`${l} has unknown type ${p}`);
      return p;
    }, hi = (i, l, p) => {
      var h = [];
      return i = i.toWireType(h, p), h.length && (X()[l >>> 2 >>> 0] = Ge2(h)), i;
    };
    function Qc(i, l, p) {
      return l >>>= 0, p >>>= 0, i = Be(i >>> 0), l = cr(l, "emval::as"), hi(l, p, i);
    }
    function Yc(i, l) {
      return l >>>= 0, i = Be(i >>> 0), (l = cr(l, "emval::as")).toWireType(null, i);
    }
    var pr = (i) => {
      try {
        i();
      } catch (l) {
        ht2(l);
      }
    }, _t = 0, Xe2 = null, gi = 0, mr = [], yi = {}, bi = {}, Xc = 0, kn2 = null, Jc = [];
    function _i(i) {
      return (function(l) {
        if (!Z) {
          if (_t === 0) {
            var p = false, h = false;
            l((y = 0) => {
              if (!Z && (gi = y, p = true, h)) {
                _t = 2, pr(() => Ki(Xe2)), typeof MainLoop < "u" && MainLoop.Qb && MainLoop.resume(), y = false;
                try {
                  var S = (function() {
                    var U = O()[Xe2 + 8 >>> 2 >>> 0];
                    return U = M[bi[U]], --gt2, U();
                  })();
                } catch (U) {
                  S = U, y = true;
                }
                var k = false;
                if (!Xe2) {
                  var B = kn2;
                  B && (kn2 = null, (y ? B.reject : B.resolve)(S), k = true);
                }
                if (y && !k) throw S;
              }
            }), h = true, p || (_t = 1, Xe2 = (function() {
              var y = br(65548), S = y + 12;
              X()[y >>> 2 >>> 0] = S, X()[y + 4 >>> 2 >>> 0] = S + 65536, S = mr[0];
              var k = yi[S];
              return k === void 0 && (k = Xc++, yi[S] = k, bi[k] = S), S = k, O()[y + 8 >>> 2 >>> 0] = S, y;
            })(), typeof MainLoop < "u" && MainLoop.Qb && MainLoop.pause(), pr(() => qi(Xe2)));
          } else _t === 2 ? (_t = 0, pr(Zi), lt2(Xe2), Xe2 = null, Jc.forEach(In2)) : ht2(`invalid state: ${_t}`);
          return gi;
        }
      })((l) => {
        i().then(l);
      });
    }
    function ep(i) {
      return i >>>= 0, _i(async () => {
        var l = await Be(i);
        return Ge2(l);
      });
    }
    var fr = [];
    function tp(i, l, p, h) {
      return p >>>= 0, h >>>= 0, (i = fr[i >>> 0])(null, l = Be(l >>> 0), p, h);
    }
    var rp = {}, hr = (i) => {
      var l = rp[i];
      return l === void 0 ? Ye(i) : l;
    };
    function np(i, l, p, h, y) {
      return p >>>= 0, h >>>= 0, y >>>= 0, (i = fr[i >>> 0])(l = Be(l >>> 0), l[p = hr(p)], h, y);
    }
    function op(i, l) {
      return l >>>= 0, (i = Be(i >>> 0)) == Be(l);
    }
    var wi = () => typeof globalThis == "object" ? globalThis : Function("return this")();
    function ip(i) {
      return (i >>>= 0) == 0 ? Ge2(wi()) : (i = hr(i), Ge2(wi()[i]));
    }
    var ap = (i) => {
      var l = fr.length;
      return fr.push(i), l;
    }, sp = (i, l) => {
      for (var p = Array(i), h = 0; h < i; ++h) p[h] = cr(X()[l + 4 * h >>> 2 >>> 0], `parameter ${h}`);
      return p;
    };
    function up(i, l, p) {
      var h = (l = sp(i, l >>> 0)).shift();
      i--;
      var y = `return function (obj, func, destructorsRef, args) {
`, S = 0, k = [];
      p === 0 && k.push("obj");
      for (var B = ["retType"], U = [h], G = 0; G < i; ++G) k.push(`arg${G}`), B.push(`argType${G}`), U.push(l[G]), y += `  var arg${G} = argType${G}.readValueFromPointer(args${S ? "+" + S : ""});
`, S += l[G].Cb;
      return y += `  var rv = ${p === 1 ? "new func" : "func.call"}(${k.join(", ")});
`, h.Ub || (B.push("emval_returnValue"), U.push(hi), y += `  return emval_returnValue(retType, destructorsRef, rv);
`), i = new Function(...B, y + `};
`)(...U), p = `methodCaller<(${l.map((Q) => Q.name).join(", ")}) => ${h.name}>`, ap(Object.defineProperty(i, "name", { value: p }));
    }
    function lp(i) {
      return i = hr(i >>> 0), Ge2(r[i]);
    }
    function dp(i, l) {
      return l >>>= 0, i = Be(i >>> 0), l = Be(l), Ge2(i[l]);
    }
    function cp(i) {
      9 < (i >>>= 0) && (ut2[i + 1] += 1);
    }
    function pp() {
      return Ge2([]);
    }
    function mp(i) {
      i = Be(i >>> 0);
      for (var l = Array(i.length), p = 0; p < i.length; p++) l[p] = i[p];
      return Ge2(l);
    }
    function fp(i) {
      return Ge2(hr(i >>> 0));
    }
    function hp() {
      return Ge2({});
    }
    function gp(i) {
      for (var l = Be(i >>>= 0); l.length; ) {
        var p = l.pop();
        l.pop()(p);
      }
      Sn2(i);
    }
    function yp(i, l, p) {
      l >>>= 0, p >>>= 0, i = Be(i >>> 0), l = Be(l), p = Be(p), i[l] = p;
    }
    function bp(i, l) {
      return l >>>= 0, i = (i = cr(i >>> 0, "_emval_take_value")).readValueFromPointer(l), Ge2(i);
    }
    function _p(i, l) {
      i = -9007199254740992 > i || 9007199254740992 < i ? NaN : Number(i), l >>>= 0, i = new Date(1e3 * i), O()[l >>> 2 >>> 0] = i.getUTCSeconds(), O()[l + 4 >>> 2 >>> 0] = i.getUTCMinutes(), O()[l + 8 >>> 2 >>> 0] = i.getUTCHours(), O()[l + 12 >>> 2 >>> 0] = i.getUTCDate(), O()[l + 16 >>> 2 >>> 0] = i.getUTCMonth(), O()[l + 20 >>> 2 >>> 0] = i.getUTCFullYear() - 1900, O()[l + 24 >>> 2 >>> 0] = i.getUTCDay(), i = (i.getTime() - Date.UTC(i.getUTCFullYear(), 0, 1, 0, 0, 0, 0)) / 864e5 | 0, O()[l + 28 >>> 2 >>> 0] = i;
    }
    var vi = (i) => i % 4 == 0 && (i % 100 != 0 || i % 400 == 0), $i = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335], xi = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    function wp(i, l) {
      i = -9007199254740992 > i || 9007199254740992 < i ? NaN : Number(i), l >>>= 0, i = new Date(1e3 * i), O()[l >>> 2 >>> 0] = i.getSeconds(), O()[l + 4 >>> 2 >>> 0] = i.getMinutes(), O()[l + 8 >>> 2 >>> 0] = i.getHours(), O()[l + 12 >>> 2 >>> 0] = i.getDate(), O()[l + 16 >>> 2 >>> 0] = i.getMonth(), O()[l + 20 >>> 2 >>> 0] = i.getFullYear() - 1900, O()[l + 24 >>> 2 >>> 0] = i.getDay();
      var p = (vi(i.getFullYear()) ? $i : xi)[i.getMonth()] + i.getDate() - 1 | 0;
      O()[l + 28 >>> 2 >>> 0] = p, O()[l + 36 >>> 2 >>> 0] = -60 * i.getTimezoneOffset(), p = new Date(i.getFullYear(), 6, 1).getTimezoneOffset();
      var h = new Date(i.getFullYear(), 0, 1).getTimezoneOffset();
      i = 0 | (p != h && i.getTimezoneOffset() == Math.min(h, p)), O()[l + 32 >>> 2 >>> 0] = i;
    }
    function vp(i) {
      i >>>= 0;
      var l = new Date(O()[i + 20 >>> 2 >>> 0] + 1900, O()[i + 16 >>> 2 >>> 0], O()[i + 12 >>> 2 >>> 0], O()[i + 8 >>> 2 >>> 0], O()[i + 4 >>> 2 >>> 0], O()[i >>> 2 >>> 0], 0), p = O()[i + 32 >>> 2 >>> 0], h = l.getTimezoneOffset(), y = new Date(l.getFullYear(), 6, 1).getTimezoneOffset(), S = new Date(l.getFullYear(), 0, 1).getTimezoneOffset(), k = Math.min(S, y);
      return 0 > p ? O()[i + 32 >>> 2 >>> 0] = +(y != S && k == h) : 0 < p != (k == h) && (y = Math.max(S, y), l.setTime(l.getTime() + 6e4 * ((0 < p ? k : y) - h))), O()[i + 24 >>> 2 >>> 0] = l.getDay(), p = (vi(l.getFullYear()) ? $i : xi)[l.getMonth()] + l.getDate() - 1 | 0, O()[i + 28 >>> 2 >>> 0] = p, O()[i >>> 2 >>> 0] = l.getSeconds(), O()[i + 4 >>> 2 >>> 0] = l.getMinutes(), O()[i + 8 >>> 2 >>> 0] = l.getHours(), O()[i + 12 >>> 2 >>> 0] = l.getDate(), O()[i + 16 >>> 2 >>> 0] = l.getMonth(), O()[i + 20 >>> 2 >>> 0] = l.getYear(), i = l.getTime(), BigInt(isNaN(i) ? -1 : i / 1e3);
    }
    function Si(i, l, p, h, y, S, k) {
      return u ? $e2(16, 1, i, l, p, h, y, S, k) : -52;
    }
    function Ti(i, l, p, h, y, S) {
      if (u) return $e2(17, 1, i, l, p, h, y, S);
    }
    var Qt2 = {}, $p = () => performance.timeOrigin + performance.now();
    function Ci(i, l) {
      if (u) return $e2(18, 1, i, l);
      if (Qt2[i] && (clearTimeout(Qt2[i].id), delete Qt2[i]), !l) return 0;
      var p = setTimeout(() => {
        delete Qt2[i], In2(() => Wi(i, performance.timeOrigin + performance.now()));
      }, l);
      return Qt2[i] = { id: p, rc: l }, 0;
    }
    function xp(i, l, p, h) {
      i >>>= 0, l >>>= 0, p >>>= 0, h >>>= 0;
      var y = (/* @__PURE__ */ new Date()).getFullYear(), S = new Date(y, 0, 1).getTimezoneOffset();
      y = new Date(y, 6, 1).getTimezoneOffset();
      var k = Math.max(S, y);
      X()[i >>> 2 >>> 0] = 60 * k, O()[l >>> 2 >>> 0] = +(S != y), i = (l = (B) => {
        var U = Math.abs(B);
        return `UTC${0 <= B ? "-" : "+"}${String(Math.floor(U / 60)).padStart(2, "0")}${String(U % 60).padStart(2, "0")}`;
      })(S), l = l(y), y < S ? (At(i, p, 17), At(l, h, 17)) : (At(i, h, 17), At(l, p, 17));
    }
    var Sp = () => Date.now(), Tp = 1;
    function Cp(i, l, p) {
      if (!(0 <= i && 3 >= i)) return 28;
      if (i === 0) i = Date.now();
      else {
        if (!Tp) return 52;
        i = performance.timeOrigin + performance.now();
      }
      return q[p >>> 0 >>> 3] = BigInt(Math.round(1e6 * i)), 0;
    }
    var Pn2 = [], Ii = (i, l) => {
      Pn2.length = 0;
      for (var p; p = pe2()[i++ >>> 0]; ) {
        var h = p != 105;
        l += (h &= p != 112) && l % 8 ? 4 : 0, Pn2.push(p == 112 ? X()[l >>> 2 >>> 0] : p == 106 ? q[l >>> 3] : p == 105 ? O()[l >>> 2 >>> 0] : Oe()[l >>> 3 >>> 0]), l += h ? 8 : 4;
      }
      return Pn2;
    };
    function Ip(i, l, p) {
      return i >>>= 0, l = Ii(l >>> 0, p >>> 0), Dn2[i](...l);
    }
    function Ap(i, l, p) {
      return i >>>= 0, l = Ii(l >>> 0, p >>> 0), Dn2[i](...l);
    }
    var Ep = () => {
    };
    function kp(i, l) {
      return ie(Ce2(i >>> 0, l >>> 0));
    }
    var Pp = () => {
      throw gt2 += 1, "unwind";
    };
    function Op() {
      return 4294901760;
    }
    var zp = () => navigator.hardwareConcurrency;
    function Dp() {
      return ht2("Cannot use emscripten_pc_get_function without -sUSE_OFFSET_CONVERTER"), 0;
    }
    function Bp(i) {
      i >>>= 0;
      var l = pe2().length;
      if (i <= l || 4294901760 < i) return false;
      for (var p = 1; 4 >= p; p *= 2) {
        var h = l * (1 + 0.2 / p);
        h = Math.min(h, i + 100663296);
        e: {
          h = (Math.min(4294901760, 65536 * Math.ceil(Math.max(i, h) / 65536)) - v.buffer.byteLength + 65535) / 65536 | 0;
          try {
            v.grow(h), fe();
            var y = 1;
            break e;
          } catch {
          }
          y = void 0;
        }
        if (y) return true;
      }
      return false;
    }
    var gr = () => (ht2("Cannot use convertFrameToPC (needed by __builtin_return_address) without -sUSE_OFFSET_CONVERTER"), 0), Lt = {}, Ai = (i) => {
      i.forEach((l) => {
        var p = gr();
        p && (Lt[p] = l);
      });
    };
    function Mp() {
      var i = Error().stack.toString().split(`
`);
      return i[0] == "Error" && i.shift(), Ai(i), Lt.Mb = gr(), Lt.dc = i, Lt.Mb;
    }
    function Rp(i, l, p) {
      if (i >>>= 0, l >>>= 0, Lt.Mb == i) var h = Lt.dc;
      else (h = Error().stack.toString().split(`
`))[0] == "Error" && h.shift(), Ai(h);
      for (var y = 3; h[y] && gr() != i; ) ++y;
      for (i = 0; i < p && h[i + y]; ++i) O()[l + 4 * i >>> 2 >>> 0] = gr();
      return i;
    }
    var On2, zn2 = {}, Ei = () => {
      if (!On2) {
        var i, l = { USER: "web_user", LOGNAME: "web_user", PATH: "/", PWD: "/", HOME: "/home/web_user", LANG: (typeof navigator == "object" && navigator.languages && navigator.languages[0] || "C").replace("-", "_") + ".UTF-8", _: "./this.program" };
        for (i in zn2) zn2[i] === void 0 ? delete l[i] : l[i] = zn2[i];
        var p = [];
        for (i in l) p.push(`${i}=${l[i]}`);
        On2 = p;
      }
      return On2;
    };
    function ki(i, l) {
      if (u) return $e2(19, 1, i, l);
      i >>>= 0, l >>>= 0;
      var p, h = 0, y = 0;
      for (p of Ei()) {
        var S = l + h;
        X()[i + y >>> 2 >>> 0] = S, h += At(p, S, 1 / 0) + 1, y += 4;
      }
      return 0;
    }
    function Pi(i, l) {
      if (u) return $e2(20, 1, i, l);
      i >>>= 0, l >>>= 0;
      var p = Ei();
      for (var h of (X()[i >>> 2 >>> 0] = p.length, i = 0, p)) i += Cn2(h) + 1;
      return X()[l >>> 2 >>> 0] = i, 0;
    }
    function Oi(i) {
      return u ? $e2(21, 1, i) : 52;
    }
    function zi(i, l, p, h) {
      return u ? $e2(22, 1, i, l, p, h) : 52;
    }
    function Di(i, l, p, h) {
      return u ? $e2(23, 1, i, l, p, h) : 70;
    }
    var Up = [null, [], []];
    function Bi(i, l, p, h) {
      if (u) return $e2(24, 1, i, l, p, h);
      l >>>= 0, p >>>= 0, h >>>= 0;
      for (var y = 0, S = 0; S < p; S++) {
        var k = X()[l >>> 2 >>> 0], B = X()[l + 4 >>> 2 >>> 0];
        l += 8;
        for (var U = 0; U < B; U++) {
          var G = i, Q = pe2()[k + U >>> 0], re2 = Up[G];
          Q === 0 || Q === 10 ? ((G === 1 ? j2 : ie)(Xo2(re2)), re2.length = 0) : re2.push(Q);
        }
        y += B;
      }
      return X()[h >>> 2 >>> 0] = y, 0;
    }
    u || (function() {
      for (var i = r.numThreads - 1; i--; ) Ko2();
      bn2.push(() => {
        ft2++, (function(l) {
          u ? l() : Promise.all(yt2.map(jo2)).then(l);
        })(() => No());
      });
    })();
    for (var Mi = Array(256), yr = 0; 256 > yr; ++yr) Mi[yr] = String.fromCharCode(yr);
    pi = Mi, ut2.push(0, 1, void 0, 1, null, 1, true, 1, false, 1), r.count_emval_handles = () => ut2.length / 2 - 5 - xn2.length, u || (v = new WebAssembly.Memory({ initial: 256, maximum: 65536, shared: true }), fe()), r.wasmBinary && (x2 = r.wasmBinary), r.stackSave = () => Nn2(), r.stackRestore = (i) => _r(i), r.stackAlloc = (i) => Un2(i), r.setValue = function(i, l, p = "i8") {
      switch (p.endsWith("*") && (p = "*"), p) {
        case "i1":
        case "i8":
          Te2()[i >>> 0] = l;
          break;
        case "i16":
          J()[i >>> 1 >>> 0] = l;
          break;
        case "i32":
          O()[i >>> 2 >>> 0] = l;
          break;
        case "i64":
          q[i >>> 3] = BigInt(l);
          break;
        case "float":
          ze2()[i >>> 2 >>> 0] = l;
          break;
        case "double":
          Oe()[i >>> 3 >>> 0] = l;
          break;
        case "*":
          X()[i >>> 2 >>> 0] = l;
          break;
        default:
          ht2(`invalid type for setValue: ${p}`);
      }
    }, r.getValue = function(i, l = "i8") {
      switch (l.endsWith("*") && (l = "*"), l) {
        case "i1":
        case "i8":
          return Te2()[i >>> 0];
        case "i16":
          return J()[i >>> 1 >>> 0];
        case "i32":
          return O()[i >>> 2 >>> 0];
        case "i64":
          return q[i >>> 3];
        case "float":
          return ze2()[i >>> 2 >>> 0];
        case "double":
          return Oe()[i >>> 3 >>> 0];
        case "*":
          return X()[i >>> 2 >>> 0];
        default:
          ht2(`invalid type for getValue: ${l}`);
      }
    }, r.UTF8ToString = Ce2, r.stringToUTF8 = At, r.lengthBytesUTF8 = Cn2;
    var Np = [_n2, Go, Zo2, Jo2, ei, ti, ri, ni, oi, ii, ai, si, ui, li, di, ci, Si, Ti, Ci, ki, Pi, Oi, zi, Di, Bi], Dn2 = { 893836: (i, l, p, h, y) => {
      if (r === void 0 || !r.Fb) return 1;
      if ((i = Ce2(Number(i >>> 0))).startsWith("./") && (i = i.substring(2)), !(i = r.Fb.get(i))) return 2;
      if (l = Number(l >>> 0), p = Number(p >>> 0), h = Number(h >>> 0), l + p > i.byteLength) return 3;
      try {
        let S = i.subarray(l, l + p);
        switch (y) {
          case 0:
            pe2().set(S, h >>> 0);
            break;
          case 1:
            r.mc ? r.mc(h, S) : r.cc(h, S);
            break;
          default:
            return 4;
        }
        return 0;
      } catch {
        return 4;
      }
    }, 894660: (i, l, p) => {
      r.Pb(i, pe2().subarray(l >>> 0, l + p >>> 0));
    }, 894724: () => r.oc(), 894766: (i) => {
      r.Ob(i);
    }, 894803: () => {
      r.Wb();
    }, 894834: () => {
      r.Xb();
    }, 894863: () => {
      r.ac();
    }, 894888: (i) => r.Vb(i), 894921: (i) => r.Zb(i), 894953: (i, l, p) => {
      r.Lb(Number(i), Number(l), Number(p), true);
    }, 895016: (i, l, p) => {
      r.Lb(Number(i), Number(l), Number(p));
    }, 895073: () => typeof wasmOffsetConverter < "u", 895130: (i) => {
      r.Ab("Abs", i, void 0);
    }, 895181: (i) => {
      r.Ab("Neg", i, void 0);
    }, 895232: (i) => {
      r.Ab("Floor", i, void 0);
    }, 895285: (i) => {
      r.Ab("Ceil", i, void 0);
    }, 895337: (i) => {
      r.Ab("Reciprocal", i, void 0);
    }, 895395: (i) => {
      r.Ab("Sqrt", i, void 0);
    }, 895447: (i) => {
      r.Ab("Exp", i, void 0);
    }, 895498: (i) => {
      r.Ab("Erf", i, void 0);
    }, 895549: (i) => {
      r.Ab("Sigmoid", i, void 0);
    }, 895604: (i, l, p) => {
      r.Ab("HardSigmoid", i, { alpha: l, beta: p });
    }, 895683: (i) => {
      r.Ab("Log", i, void 0);
    }, 895734: (i) => {
      r.Ab("Sin", i, void 0);
    }, 895785: (i) => {
      r.Ab("Cos", i, void 0);
    }, 895836: (i) => {
      r.Ab("Tan", i, void 0);
    }, 895887: (i) => {
      r.Ab("Asin", i, void 0);
    }, 895939: (i) => {
      r.Ab("Acos", i, void 0);
    }, 895991: (i) => {
      r.Ab("Atan", i, void 0);
    }, 896043: (i) => {
      r.Ab("Sinh", i, void 0);
    }, 896095: (i) => {
      r.Ab("Cosh", i, void 0);
    }, 896147: (i) => {
      r.Ab("Asinh", i, void 0);
    }, 896200: (i) => {
      r.Ab("Acosh", i, void 0);
    }, 896253: (i) => {
      r.Ab("Atanh", i, void 0);
    }, 896306: (i) => {
      r.Ab("Tanh", i, void 0);
    }, 896358: (i) => {
      r.Ab("Not", i, void 0);
    }, 896409: (i, l, p) => {
      r.Ab("Clip", i, { min: l, max: p });
    }, 896478: (i) => {
      r.Ab("Clip", i, void 0);
    }, 896530: (i, l) => {
      r.Ab("Elu", i, { alpha: l });
    }, 896588: (i) => {
      r.Ab("Gelu", i, void 0);
    }, 896640: (i) => {
      r.Ab("Relu", i, void 0);
    }, 896692: (i, l) => {
      r.Ab("LeakyRelu", i, { alpha: l });
    }, 896756: (i, l) => {
      r.Ab("ThresholdedRelu", i, { alpha: l });
    }, 896826: (i, l) => {
      r.Ab("Cast", i, { to: l });
    }, 896884: (i) => {
      r.Ab("Add", i, void 0);
    }, 896935: (i) => {
      r.Ab("Sub", i, void 0);
    }, 896986: (i) => {
      r.Ab("Mul", i, void 0);
    }, 897037: (i) => {
      r.Ab("Div", i, void 0);
    }, 897088: (i) => {
      r.Ab("Pow", i, void 0);
    }, 897139: (i) => {
      r.Ab("Equal", i, void 0);
    }, 897192: (i) => {
      r.Ab("Greater", i, void 0);
    }, 897247: (i) => {
      r.Ab("GreaterOrEqual", i, void 0);
    }, 897309: (i) => {
      r.Ab("Less", i, void 0);
    }, 897361: (i) => {
      r.Ab("LessOrEqual", i, void 0);
    }, 897420: (i, l, p, h, y) => {
      r.Ab("ReduceMean", i, { keepDims: !!l, noopWithEmptyAxes: !!p, axes: h ? Array.from(O().subarray(Number(h) >>> 0, Number(y) >>> 0)) : [] });
    }, 897595: (i, l, p, h, y) => {
      r.Ab("ReduceMax", i, { keepDims: !!l, noopWithEmptyAxes: !!p, axes: h ? Array.from(O().subarray(Number(h) >>> 0, Number(y) >>> 0)) : [] });
    }, 897769: (i, l, p, h, y) => {
      r.Ab("ReduceMin", i, { keepDims: !!l, noopWithEmptyAxes: !!p, axes: h ? Array.from(O().subarray(Number(h) >>> 0, Number(y) >>> 0)) : [] });
    }, 897943: (i, l, p, h, y) => {
      r.Ab("ReduceProd", i, { keepDims: !!l, noopWithEmptyAxes: !!p, axes: h ? Array.from(O().subarray(Number(h) >>> 0, Number(y) >>> 0)) : [] });
    }, 898118: (i, l, p, h, y) => {
      r.Ab("ReduceSum", i, { keepDims: !!l, noopWithEmptyAxes: !!p, axes: h ? Array.from(O().subarray(Number(h) >>> 0, Number(y) >>> 0)) : [] });
    }, 898292: (i, l, p, h, y) => {
      r.Ab("ReduceL1", i, { keepDims: !!l, noopWithEmptyAxes: !!p, axes: h ? Array.from(O().subarray(Number(h) >>> 0, Number(y) >>> 0)) : [] });
    }, 898465: (i, l, p, h, y) => {
      r.Ab("ReduceL2", i, { keepDims: !!l, noopWithEmptyAxes: !!p, axes: h ? Array.from(O().subarray(Number(h) >>> 0, Number(y) >>> 0)) : [] });
    }, 898638: (i, l, p, h, y) => {
      r.Ab("ReduceLogSum", i, { keepDims: !!l, noopWithEmptyAxes: !!p, axes: h ? Array.from(O().subarray(Number(h) >>> 0, Number(y) >>> 0)) : [] });
    }, 898815: (i, l, p, h, y) => {
      r.Ab("ReduceSumSquare", i, { keepDims: !!l, noopWithEmptyAxes: !!p, axes: h ? Array.from(O().subarray(Number(h) >>> 0, Number(y) >>> 0)) : [] });
    }, 898995: (i, l, p, h, y) => {
      r.Ab("ReduceLogSumExp", i, { keepDims: !!l, noopWithEmptyAxes: !!p, axes: h ? Array.from(O().subarray(Number(h) >>> 0, Number(y) >>> 0)) : [] });
    }, 899175: (i) => {
      r.Ab("Where", i, void 0);
    }, 899228: (i, l, p) => {
      r.Ab("Transpose", i, { perm: l ? Array.from(O().subarray(Number(l) >>> 0, Number(p) >>> 0)) : [] });
    }, 899352: (i, l, p, h) => {
      r.Ab("DepthToSpace", i, { blocksize: l, mode: Ce2(p), format: h ? "NHWC" : "NCHW" });
    }, 899485: (i, l, p, h) => {
      r.Ab("DepthToSpace", i, { blocksize: l, mode: Ce2(p), format: h ? "NHWC" : "NCHW" });
    }, 899618: (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie) => {
      r.Ab("ConvTranspose", i, { format: U ? "NHWC" : "NCHW", autoPad: l, dilations: [p], group: h, kernelShape: [y], pads: [S, k], strides: [B], wIsConst: () => !!Te2()[G >>> 0], outputPadding: Q ? Array.from(O().subarray(Number(Q) >>> 0, Number(re2) >>> 0)) : [], outputShape: de ? Array.from(O().subarray(Number(de) >>> 0, Number(ge2) >>> 0)) : [], activation: Ce2(Ie) });
    }, 900051: (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2) => {
      r.Ab("ConvTranspose", i, { format: B ? "NHWC" : "NCHW", autoPad: l, dilations: Array.from(O().subarray(Number(p) >>> 0, 2 + (Number(p) >>> 0) >>> 0)), group: h, kernelShape: Array.from(O().subarray(Number(y) >>> 0, 2 + (Number(y) >>> 0) >>> 0)), pads: Array.from(O().subarray(Number(S) >>> 0, 4 + (Number(S) >>> 0) >>> 0)), strides: Array.from(O().subarray(Number(k) >>> 0, 2 + (Number(k) >>> 0) >>> 0)), wIsConst: () => !!Te2()[U >>> 0], outputPadding: G ? Array.from(O().subarray(Number(G) >>> 0, Number(Q) >>> 0)) : [], outputShape: re2 ? Array.from(O().subarray(Number(re2) >>> 0, Number(de) >>> 0)) : [], activation: Ce2(ge2) });
    }, 900712: (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie) => {
      r.Ab("ConvTranspose", i, { format: U ? "NHWC" : "NCHW", autoPad: l, dilations: [p], group: h, kernelShape: [y], pads: [S, k], strides: [B], wIsConst: () => !!Te2()[G >>> 0], outputPadding: Q ? Array.from(O().subarray(Number(Q) >>> 0, Number(re2) >>> 0)) : [], outputShape: de ? Array.from(O().subarray(Number(de) >>> 0, Number(ge2) >>> 0)) : [], activation: Ce2(Ie) });
    }, 901145: (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2) => {
      r.Ab("ConvTranspose", i, { format: B ? "NHWC" : "NCHW", autoPad: l, dilations: Array.from(O().subarray(Number(p) >>> 0, 2 + (Number(p) >>> 0) >>> 0)), group: h, kernelShape: Array.from(O().subarray(Number(y) >>> 0, 2 + (Number(y) >>> 0) >>> 0)), pads: Array.from(O().subarray(Number(S) >>> 0, 4 + (Number(S) >>> 0) >>> 0)), strides: Array.from(O().subarray(Number(k) >>> 0, 2 + (Number(k) >>> 0) >>> 0)), wIsConst: () => !!Te2()[U >>> 0], outputPadding: G ? Array.from(O().subarray(Number(G) >>> 0, Number(Q) >>> 0)) : [], outputShape: re2 ? Array.from(O().subarray(Number(re2) >>> 0, Number(de) >>> 0)) : [], activation: Ce2(ge2) });
    }, 901806: (i, l) => {
      r.Ab("GlobalAveragePool", i, { format: l ? "NHWC" : "NCHW" });
    }, 901897: (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2) => {
      r.Ab("AveragePool", i, { format: ge2 ? "NHWC" : "NCHW", auto_pad: l, ceil_mode: p, count_include_pad: h, storage_order: y, dilations: S ? Array.from(O().subarray(Number(S) >>> 0, Number(k) >>> 0)) : [], kernel_shape: B ? Array.from(O().subarray(Number(B) >>> 0, Number(U) >>> 0)) : [], pads: G ? Array.from(O().subarray(Number(G) >>> 0, Number(Q) >>> 0)) : [], strides: re2 ? Array.from(O().subarray(Number(re2) >>> 0, Number(de) >>> 0)) : [] });
    }, 902376: (i, l) => {
      r.Ab("GlobalAveragePool", i, { format: l ? "NHWC" : "NCHW" });
    }, 902467: (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2) => {
      r.Ab("AveragePool", i, { format: ge2 ? "NHWC" : "NCHW", auto_pad: l, ceil_mode: p, count_include_pad: h, storage_order: y, dilations: S ? Array.from(O().subarray(Number(S) >>> 0, Number(k) >>> 0)) : [], kernel_shape: B ? Array.from(O().subarray(Number(B) >>> 0, Number(U) >>> 0)) : [], pads: G ? Array.from(O().subarray(Number(G) >>> 0, Number(Q) >>> 0)) : [], strides: re2 ? Array.from(O().subarray(Number(re2) >>> 0, Number(de) >>> 0)) : [] });
    }, 902946: (i, l) => {
      r.Ab("GlobalMaxPool", i, { format: l ? "NHWC" : "NCHW" });
    }, 903033: (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2) => {
      r.Ab("MaxPool", i, { format: ge2 ? "NHWC" : "NCHW", auto_pad: l, ceil_mode: p, count_include_pad: h, storage_order: y, dilations: S ? Array.from(O().subarray(Number(S) >>> 0, Number(k) >>> 0)) : [], kernel_shape: B ? Array.from(O().subarray(Number(B) >>> 0, Number(U) >>> 0)) : [], pads: G ? Array.from(O().subarray(Number(G) >>> 0, Number(Q) >>> 0)) : [], strides: re2 ? Array.from(O().subarray(Number(re2) >>> 0, Number(de) >>> 0)) : [] });
    }, 903508: (i, l) => {
      r.Ab("GlobalMaxPool", i, { format: l ? "NHWC" : "NCHW" });
    }, 903595: (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2) => {
      r.Ab("MaxPool", i, { format: ge2 ? "NHWC" : "NCHW", auto_pad: l, ceil_mode: p, count_include_pad: h, storage_order: y, dilations: S ? Array.from(O().subarray(Number(S) >>> 0, Number(k) >>> 0)) : [], kernel_shape: B ? Array.from(O().subarray(Number(B) >>> 0, Number(U) >>> 0)) : [], pads: G ? Array.from(O().subarray(Number(G) >>> 0, Number(Q) >>> 0)) : [], strides: re2 ? Array.from(O().subarray(Number(re2) >>> 0, Number(de) >>> 0)) : [] });
    }, 904070: (i, l, p, h, y) => {
      r.Ab("Gemm", i, { alpha: l, beta: p, transA: h, transB: y });
    }, 904174: (i) => {
      r.Ab("MatMul", i, void 0);
    }, 904228: (i, l, p, h) => {
      r.Ab("ArgMax", i, { keepDims: !!l, selectLastIndex: !!p, axis: h });
    }, 904336: (i, l, p, h) => {
      r.Ab("ArgMin", i, { keepDims: !!l, selectLastIndex: !!p, axis: h });
    }, 904444: (i, l) => {
      r.Ab("Softmax", i, { axis: l });
    }, 904507: (i, l) => {
      r.Ab("Concat", i, { axis: l });
    }, 904567: (i, l, p, h, y) => {
      r.Ab("Split", i, { axis: l, numOutputs: p, splitSizes: h ? Array.from(O().subarray(Number(h) >>> 0, Number(y) >>> 0)) : [] });
    }, 904723: (i) => {
      r.Ab("Expand", i, void 0);
    }, 904777: (i, l) => {
      r.Ab("Gather", i, { axis: Number(l) });
    }, 904848: (i, l) => {
      r.Ab("GatherElements", i, { axis: Number(l) });
    }, 904927: (i, l) => {
      r.Ab("GatherND", i, { batch_dims: Number(l) });
    }, 905006: (i, l, p, h, y, S, k, B, U, G, Q) => {
      r.Ab("Resize", i, { antialias: l, axes: p ? Array.from(O().subarray(Number(p) >>> 0, Number(h) >>> 0)) : [], coordinateTransformMode: Ce2(y), cubicCoeffA: S, excludeOutside: k, extrapolationValue: B, keepAspectRatioPolicy: Ce2(U), mode: Ce2(G), nearestMode: Ce2(Q) });
    }, 905368: (i, l, p, h, y, S, k) => {
      r.Ab("Slice", i, { starts: l ? Array.from(O().subarray(Number(l) >>> 0, Number(p) >>> 0)) : [], ends: h ? Array.from(O().subarray(Number(h) >>> 0, Number(y) >>> 0)) : [], axes: S ? Array.from(O().subarray(Number(S) >>> 0, Number(k) >>> 0)) : [] });
    }, 905632: (i) => {
      r.Ab("Tile", i, void 0);
    }, 905684: (i, l, p) => {
      r.Ab("InstanceNormalization", i, { epsilon: l, format: p ? "NHWC" : "NCHW" });
    }, 905798: (i, l, p) => {
      r.Ab("InstanceNormalization", i, { epsilon: l, format: p ? "NHWC" : "NCHW" });
    }, 905912: (i) => {
      r.Ab("Range", i, void 0);
    }, 905965: (i, l) => {
      r.Ab("Einsum", i, { equation: Ce2(l) });
    }, 906046: (i, l, p, h, y) => {
      r.Ab("Pad", i, { mode: l, value: p, pads: h ? Array.from(O().subarray(Number(h) >>> 0, Number(y) >>> 0)) : [] });
    }, 906189: (i, l, p, h, y, S) => {
      r.Ab("BatchNormalization", i, { epsilon: l, momentum: p, spatial: !!y, trainingMode: !!h, format: S ? "NHWC" : "NCHW" });
    }, 906358: (i, l, p, h, y, S) => {
      r.Ab("BatchNormalization", i, { epsilon: l, momentum: p, spatial: !!y, trainingMode: !!h, format: S ? "NHWC" : "NCHW" });
    }, 906527: (i, l, p) => {
      r.Ab("CumSum", i, { exclusive: Number(l), reverse: Number(p) });
    }, 906624: (i, l, p) => {
      r.Ab("DequantizeLinear", i, { axis: l, blockSize: p });
    }, 906714: (i, l, p, h, y) => {
      r.Ab("GridSample", i, { align_corners: l, mode: Ce2(p), padding_mode: Ce2(h), format: y ? "NHWC" : "NCHW" });
    }, 906884: (i, l, p, h, y) => {
      r.Ab("GridSample", i, { align_corners: l, mode: Ce2(p), padding_mode: Ce2(h), format: y ? "NHWC" : "NCHW" });
    }, 907054: (i, l) => {
      r.Ab("ScatterND", i, { reduction: Ce2(l) });
    }, 907139: (i, l, p, h, y, S, k, B, U) => {
      r.Ab("Attention", i, { numHeads: l, isUnidirectional: p, maskFilterValue: h, scale: y, doRotary: S, qkvHiddenSizes: k ? Array.from(O().subarray(Number(B) >>> 0, Number(B) + k >>> 0)) : [], pastPresentShareBuffer: !!U });
    }, 907411: (i) => {
      r.Ab("BiasAdd", i, void 0);
    }, 907466: (i) => {
      r.Ab("BiasSplitGelu", i, void 0);
    }, 907527: (i) => {
      r.Ab("FastGelu", i, void 0);
    }, 907583: (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie, Ue2) => {
      r.Ab("Conv", i, { format: re2 ? "NHWC" : "NCHW", auto_pad: l, dilations: p ? Array.from(O().subarray(Number(p) >>> 0, Number(h) >>> 0)) : [], group: y, kernel_shape: S ? Array.from(O().subarray(Number(S) >>> 0, Number(k) >>> 0)) : [], pads: B ? Array.from(O().subarray(Number(B) >>> 0, Number(U) >>> 0)) : [], strides: G ? Array.from(O().subarray(Number(G) >>> 0, Number(Q) >>> 0)) : [], w_is_const: () => !!Te2()[Number(de) >>> 0], activation: Ce2(ge2), activation_params: Ie ? Array.from(ze2().subarray(Number(Ie) >>> 0, Number(Ue2) >>> 0)) : [] });
    }, 908167: (i) => {
      r.Ab("Gelu", i, void 0);
    }, 908219: (i, l, p, h, y, S, k, B, U) => {
      r.Ab("GroupQueryAttention", i, { numHeads: l, kvNumHeads: p, scale: h, softcap: y, doRotary: S, rotaryInterleaved: k, smoothSoftmax: B, localWindowSize: U });
    }, 908436: (i, l, p, h) => {
      r.Ab("LayerNormalization", i, { axis: l, epsilon: p, simplified: !!h });
    }, 908547: (i, l, p, h) => {
      r.Ab("LayerNormalization", i, { axis: l, epsilon: p, simplified: !!h });
    }, 908658: (i, l, p, h, y, S) => {
      r.Ab("MatMulNBits", i, { k: l, n: p, accuracyLevel: h, bits: y, blockSize: S });
    }, 908785: (i, l, p, h, y, S) => {
      r.Ab("MultiHeadAttention", i, { numHeads: l, isUnidirectional: p, maskFilterValue: h, scale: y, doRotary: S });
    }, 908944: (i, l) => {
      r.Ab("QuickGelu", i, { alpha: l });
    }, 909008: (i, l, p, h, y) => {
      r.Ab("RotaryEmbedding", i, { interleaved: !!l, numHeads: p, rotaryEmbeddingDim: h, scale: y });
    }, 909147: (i, l, p) => {
      r.Ab("SkipLayerNormalization", i, { epsilon: l, simplified: !!p });
    }, 909249: (i, l, p) => {
      r.Ab("SkipLayerNormalization", i, { epsilon: l, simplified: !!p });
    }, 909351: (i, l, p, h) => {
      r.Ab("GatherBlockQuantized", i, { gatherAxis: l, quantizeAxis: p, blockSize: h });
    }, 909472: (i) => {
      r.$b(i);
    }, 909506: (i, l) => r.bc(Number(i), Number(l), r.Gb.ec, r.Gb.errors) };
    function Vp(i, l, p) {
      return _i(async () => {
        await r.Yb(Number(i), Number(l), Number(p));
      });
    }
    function Lp() {
      return typeof wasmOffsetConverter < "u";
    }
    var M = await (async function() {
      function i(h, y) {
        return M = h.exports, M = (function() {
          var S = M, k = {};
          for (let [B, U] of Object.entries(S)) k[B] = typeof U == "function" ? (...G) => {
            mr.push(B);
            try {
              return U(...G);
            } finally {
              Z || (mr.pop(), Xe2 && _t === 1 && mr.length === 0 && (_t = 0, gt2 += 1, pr(ji), typeof Fibers < "u" && Fibers.sc()));
            }
          } : U;
          return k;
        })(), M = (function() {
          var S = M, k = (U) => (G) => U(G) >>> 0, B = (U) => () => U() >>> 0;
          return (S = Object.assign({}, S)).Ea = k(S.Ea), S.gb = B(S.gb), S.ib = k(S.ib), S.tb = k(S.tb), S.ub = B(S.ub), S.__cxa_get_exception_ptr = k(S.__cxa_get_exception_ptr), S;
        })(), Ho2.push(M.jb), $ = y, No(), M;
      }
      ft2++;
      var l = Vo2();
      if (r.instantiateWasm) return new Promise((h) => {
        r.instantiateWasm(l, (y, S) => {
          h(i(y, S));
        });
      });
      if (u) return new Promise((h) => {
        F2 = (y) => {
          var S = new WebAssembly.Instance(y, Vo2());
          h(i(S, y));
        };
      });
      mt2 ?? (mt2 = r.locateFile ? r.locateFile ? r.locateFile("ort-wasm-simd-threaded.jsep.wasm", w) : w + "ort-wasm-simd-threaded.jsep.wasm" : new URL("ort-wasm-simd-threaded.jsep.wasm", import.meta.url).href);
      try {
        var p = await (async function(h) {
          var y = mt2;
          if (!x2 && typeof WebAssembly.instantiateStreaming == "function" && !ce(y)) try {
            var S = fetch(y, { credentials: "same-origin" });
            return await WebAssembly.instantiateStreaming(S, h);
          } catch (k) {
            ie(`wasm streaming compile failed: ${k}`), ie("falling back to ArrayBuffer instantiation");
          }
          return (async function(k, B) {
            try {
              var U = await (async function(G) {
                if (!x2) try {
                  var Q = await f(G);
                  return new Uint8Array(Q);
                } catch {
                }
                if (G == mt2 && x2) G = new Uint8Array(x2);
                else {
                  if (!g) throw "both async and sync fetching of the wasm failed";
                  G = g(G);
                }
                return G;
              })(k);
              return await WebAssembly.instantiate(U, B);
            } catch (G) {
              ie(`failed to asynchronously prepare wasm: ${G}`), ht2(G);
            }
          })(y, h);
        })(l);
        return i(p.instance, p.module);
      } catch (h) {
        return n(h), Promise.reject(h);
      }
    })(), Ri = (i) => (Ri = M.Ea)(i), Ui = () => (Ui = M.Fa)();
    r._OrtInit = (i, l) => (r._OrtInit = M.Ga)(i, l), r._OrtGetLastError = (i, l) => (r._OrtGetLastError = M.Ha)(i, l), r._OrtCreateSessionOptions = (i, l, p, h, y, S, k, B, U, G) => (r._OrtCreateSessionOptions = M.Ia)(i, l, p, h, y, S, k, B, U, G), r._OrtAppendExecutionProvider = (i, l, p, h, y) => (r._OrtAppendExecutionProvider = M.Ja)(i, l, p, h, y), r._OrtAddFreeDimensionOverride = (i, l, p) => (r._OrtAddFreeDimensionOverride = M.Ka)(i, l, p), r._OrtAddSessionConfigEntry = (i, l, p) => (r._OrtAddSessionConfigEntry = M.La)(i, l, p), r._OrtReleaseSessionOptions = (i) => (r._OrtReleaseSessionOptions = M.Ma)(i), r._OrtCreateSession = (i, l, p) => (r._OrtCreateSession = M.Na)(i, l, p), r._OrtReleaseSession = (i) => (r._OrtReleaseSession = M.Oa)(i), r._OrtGetInputOutputCount = (i, l, p) => (r._OrtGetInputOutputCount = M.Pa)(i, l, p), r._OrtGetInputOutputMetadata = (i, l, p, h) => (r._OrtGetInputOutputMetadata = M.Qa)(i, l, p, h), r._OrtFree = (i) => (r._OrtFree = M.Ra)(i), r._OrtCreateTensor = (i, l, p, h, y, S) => (r._OrtCreateTensor = M.Sa)(i, l, p, h, y, S), r._OrtGetTensorData = (i, l, p, h, y) => (r._OrtGetTensorData = M.Ta)(i, l, p, h, y), r._OrtReleaseTensor = (i) => (r._OrtReleaseTensor = M.Ua)(i), r._OrtCreateRunOptions = (i, l, p, h) => (r._OrtCreateRunOptions = M.Va)(i, l, p, h), r._OrtAddRunConfigEntry = (i, l, p) => (r._OrtAddRunConfigEntry = M.Wa)(i, l, p), r._OrtReleaseRunOptions = (i) => (r._OrtReleaseRunOptions = M.Xa)(i), r._OrtCreateBinding = (i) => (r._OrtCreateBinding = M.Ya)(i), r._OrtBindInput = (i, l, p) => (r._OrtBindInput = M.Za)(i, l, p), r._OrtBindOutput = (i, l, p, h) => (r._OrtBindOutput = M._a)(i, l, p, h), r._OrtClearBoundOutputs = (i) => (r._OrtClearBoundOutputs = M.$a)(i), r._OrtReleaseBinding = (i) => (r._OrtReleaseBinding = M.ab)(i), r._OrtRunWithBinding = (i, l, p, h, y) => (r._OrtRunWithBinding = M.bb)(i, l, p, h, y), r._OrtRun = (i, l, p, h, y, S, k, B) => (r._OrtRun = M.cb)(i, l, p, h, y, S, k, B), r._OrtEndProfiling = (i) => (r._OrtEndProfiling = M.db)(i), r._JsepOutput = (i, l, p) => (r._JsepOutput = M.eb)(i, l, p), r._JsepGetNodeName = (i) => (r._JsepGetNodeName = M.fb)(i);
    var Bn2 = () => (Bn2 = M.gb)(), lt2 = r._free = (i) => (lt2 = r._free = M.hb)(i), br = r._malloc = (i) => (br = r._malloc = M.ib)(i), Mn2 = (i, l, p, h, y, S) => (Mn2 = M.kb)(i, l, p, h, y, S), Ni = () => (Ni = M.lb)(), Vi = (i, l, p, h, y) => (Vi = M.mb)(i, l, p, h, y), Li = (i) => (Li = M.nb)(i), Rn2 = (i) => (Rn2 = M.ob)(i), Wi = (i, l) => (Wi = M.pb)(i, l), Gi = () => (Gi = M.qb)(), Hi = (i, l) => (Hi = M.rb)(i, l), _r = (i) => (_r = M.sb)(i), Un2 = (i) => (Un2 = M.tb)(i), Nn2 = () => (Nn2 = M.ub)(), Fi = r.dynCall_ii = (i, l) => (Fi = r.dynCall_ii = M.vb)(i, l);
    r.dynCall_vii = (i, l, p) => (r.dynCall_vii = M.dynCall_vii)(i, l, p), r.dynCall_iiiii = (i, l, p, h, y) => (r.dynCall_iiiii = M.dynCall_iiiii)(i, l, p, h, y), r.dynCall_iii = (i, l, p) => (r.dynCall_iii = M.dynCall_iii)(i, l, p), r.dynCall_iiiiii = (i, l, p, h, y, S) => (r.dynCall_iiiiii = M.dynCall_iiiiii)(i, l, p, h, y, S), r.dynCall_iiiiiiii = (i, l, p, h, y, S, k, B) => (r.dynCall_iiiiiiii = M.dynCall_iiiiiiii)(i, l, p, h, y, S, k, B), r.dynCall_iiiiiii = (i, l, p, h, y, S, k) => (r.dynCall_iiiiiii = M.dynCall_iiiiiii)(i, l, p, h, y, S, k), r.dynCall_vi = (i, l) => (r.dynCall_vi = M.dynCall_vi)(i, l), r.dynCall_iiii = (i, l, p, h) => (r.dynCall_iiii = M.dynCall_iiii)(i, l, p, h), r.dynCall_i = (i) => (r.dynCall_i = M.dynCall_i)(i), r.dynCall_viiiiiiii = (i, l, p, h, y, S, k, B, U) => (r.dynCall_viiiiiiii = M.dynCall_viiiiiiii)(i, l, p, h, y, S, k, B, U), r.dynCall_viii = (i, l, p, h) => (r.dynCall_viii = M.dynCall_viii)(i, l, p, h), r.dynCall_viijj = (i, l, p, h, y) => (r.dynCall_viijj = M.dynCall_viijj)(i, l, p, h, y), r.dynCall_viiiiii = (i, l, p, h, y, S, k) => (r.dynCall_viiiiii = M.dynCall_viiiiii)(i, l, p, h, y, S, k), r.dynCall_viiii = (i, l, p, h, y) => (r.dynCall_viiii = M.dynCall_viiii)(i, l, p, h, y), r.dynCall_viiiii = (i, l, p, h, y, S) => (r.dynCall_viiiii = M.dynCall_viiiii)(i, l, p, h, y, S), r.dynCall_vfiii = (i, l, p, h, y) => (r.dynCall_vfiii = M.dynCall_vfiii)(i, l, p, h, y), r.dynCall_viiiiff = (i, l, p, h, y, S, k) => (r.dynCall_viiiiff = M.dynCall_viiiiff)(i, l, p, h, y, S, k), r.dynCall_viiiiiff = (i, l, p, h, y, S, k, B) => (r.dynCall_viiiiiff = M.dynCall_viiiiiff)(i, l, p, h, y, S, k, B), r.dynCall_ffff = (i, l, p, h) => (r.dynCall_ffff = M.dynCall_ffff)(i, l, p, h), r.dynCall_viiff = (i, l, p, h, y) => (r.dynCall_viiff = M.dynCall_viiff)(i, l, p, h, y), r.dynCall_fffffff = (i, l, p, h, y, S, k) => (r.dynCall_fffffff = M.dynCall_fffffff)(i, l, p, h, y, S, k), r.dynCall_jjjjjjj = (i, l, p, h, y, S, k) => (r.dynCall_jjjjjjj = M.dynCall_jjjjjjj)(i, l, p, h, y, S, k), r.dynCall_jjjjjj = (i, l, p, h, y, S) => (r.dynCall_jjjjjj = M.dynCall_jjjjjj)(i, l, p, h, y, S), r.dynCall_iijjii = (i, l, p, h, y, S) => (r.dynCall_iijjii = M.dynCall_iijjii)(i, l, p, h, y, S), r.dynCall_viiiiiiiiiiiii = (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2) => (r.dynCall_viiiiiiiiiiiii = M.dynCall_viiiiiiiiiiiii)(i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2), r.dynCall_viiiiiiiiii = (i, l, p, h, y, S, k, B, U, G, Q) => (r.dynCall_viiiiiiiiii = M.dynCall_viiiiiiiiii)(i, l, p, h, y, S, k, B, U, G, Q), r.dynCall_viiiiiiiiiii = (i, l, p, h, y, S, k, B, U, G, Q, re2) => (r.dynCall_viiiiiiiiiii = M.dynCall_viiiiiiiiiii)(i, l, p, h, y, S, k, B, U, G, Q, re2), r.dynCall_viiiiiiiiiiii = (i, l, p, h, y, S, k, B, U, G, Q, re2, de) => (r.dynCall_viiiiiiiiiiii = M.dynCall_viiiiiiiiiiii)(i, l, p, h, y, S, k, B, U, G, Q, re2, de), r.dynCall_viiiiiiiiiiiiiiiiii = (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie, Ue2, dt2, Et2, Yt2) => (r.dynCall_viiiiiiiiiiiiiiiiii = M.dynCall_viiiiiiiiiiiiiiiiii)(i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie, Ue2, dt2, Et2, Yt2), r.dynCall_viiiiiiiii = (i, l, p, h, y, S, k, B, U, G) => (r.dynCall_viiiiiiiii = M.dynCall_viiiiiiiii)(i, l, p, h, y, S, k, B, U, G), r.dynCall_viiiiiiiiiiiiiiiiiii = (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie, Ue2, dt2, Et2, Yt2, Vn2) => (r.dynCall_viiiiiiiiiiiiiiiiiii = M.dynCall_viiiiiiiiiiiiiiiiiii)(i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie, Ue2, dt2, Et2, Yt2, Vn2), r.dynCall_viiiiiii = (i, l, p, h, y, S, k, B) => (r.dynCall_viiiiiii = M.dynCall_viiiiiii)(i, l, p, h, y, S, k, B), r.dynCall_viiiiiiiiiiiiiii = (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie, Ue2) => (r.dynCall_viiiiiiiiiiiiiii = M.dynCall_viiiiiiiiiiiiiii)(i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie, Ue2), r.dynCall_jiji = (i, l, p, h) => (r.dynCall_jiji = M.dynCall_jiji)(i, l, p, h), r.dynCall_v = (i) => (r.dynCall_v = M.dynCall_v)(i), r.dynCall_iidiiii = (i, l, p, h, y, S, k) => (r.dynCall_iidiiii = M.dynCall_iidiiii)(i, l, p, h, y, S, k), r.dynCall_iiiiiiiii = (i, l, p, h, y, S, k, B, U) => (r.dynCall_iiiiiiiii = M.dynCall_iiiiiiiii)(i, l, p, h, y, S, k, B, U), r.dynCall_iiij = (i, l, p, h) => (r.dynCall_iiij = M.dynCall_iiij)(i, l, p, h), r.dynCall_iiiiiiiiii = (i, l, p, h, y, S, k, B, U, G) => (r.dynCall_iiiiiiiiii = M.dynCall_iiiiiiiiii)(i, l, p, h, y, S, k, B, U, G), r.dynCall_iiiiiiiiiiiii = (i, l, p, h, y, S, k, B, U, G, Q, re2, de) => (r.dynCall_iiiiiiiiiiiii = M.dynCall_iiiiiiiiiiiii)(i, l, p, h, y, S, k, B, U, G, Q, re2, de), r.dynCall_iiiiiiiiiii = (i, l, p, h, y, S, k, B, U, G, Q) => (r.dynCall_iiiiiiiiiii = M.dynCall_iiiiiiiiiii)(i, l, p, h, y, S, k, B, U, G, Q), r.dynCall_ji = (i, l) => (r.dynCall_ji = M.dynCall_ji)(i, l), r.dynCall_iijii = (i, l, p, h, y) => (r.dynCall_iijii = M.dynCall_iijii)(i, l, p, h, y), r.dynCall_vij = (i, l, p) => (r.dynCall_vij = M.dynCall_vij)(i, l, p), r.dynCall_viiijii = (i, l, p, h, y, S, k) => (r.dynCall_viiijii = M.dynCall_viiijii)(i, l, p, h, y, S, k), r.dynCall_viijiiiiiiiiiiiiii = (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie, Ue2, dt2, Et2) => (r.dynCall_viijiiiiiiiiiiiiii = M.dynCall_viijiiiiiiiiiiiiii)(i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie, Ue2, dt2, Et2), r.dynCall_viiiji = (i, l, p, h, y, S) => (r.dynCall_viiiji = M.dynCall_viiiji)(i, l, p, h, y, S), r.dynCall_fiii = (i, l, p, h) => (r.dynCall_fiii = M.dynCall_fiii)(i, l, p, h), r.dynCall_viijii = (i, l, p, h, y, S) => (r.dynCall_viijii = M.dynCall_viijii)(i, l, p, h, y, S), r.dynCall_viij = (i, l, p, h) => (r.dynCall_viij = M.dynCall_viij)(i, l, p, h), r.dynCall_jiij = (i, l, p, h) => (r.dynCall_jiij = M.dynCall_jiij)(i, l, p, h), r.dynCall_fi = (i, l) => (r.dynCall_fi = M.dynCall_fi)(i, l), r.dynCall_fii = (i, l, p) => (r.dynCall_fii = M.dynCall_fii)(i, l, p), r.dynCall_jii = (i, l, p) => (r.dynCall_jii = M.dynCall_jii)(i, l, p), r.dynCall_dii = (i, l, p) => (r.dynCall_dii = M.dynCall_dii)(i, l, p), r.dynCall_fiiii = (i, l, p, h, y) => (r.dynCall_fiiii = M.dynCall_fiiii)(i, l, p, h, y), r.dynCall_fif = (i, l, p) => (r.dynCall_fif = M.dynCall_fif)(i, l, p), r.dynCall_jfi = (i, l, p) => (r.dynCall_jfi = M.dynCall_jfi)(i, l, p), r.dynCall_viiiiiiiiiiiiii = (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie) => (r.dynCall_viiiiiiiiiiiiii = M.dynCall_viiiiiiiiiiiiii)(i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie), r.dynCall_viiiiiiiiiiiiiiiiiiii = (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie, Ue2, dt2, Et2, Yt2, Vn2, Wp) => (r.dynCall_viiiiiiiiiiiiiiiiiiii = M.dynCall_viiiiiiiiiiiiiiiiiiii)(i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie, Ue2, dt2, Et2, Yt2, Vn2, Wp), r.dynCall_viiiiiiiiiiiiiiii = (i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie, Ue2, dt2) => (r.dynCall_viiiiiiiiiiiiiiii = M.dynCall_viiiiiiiiiiiiiiii)(i, l, p, h, y, S, k, B, U, G, Q, re2, de, ge2, Ie, Ue2, dt2), r.dynCall_iif = (i, l, p) => (r.dynCall_iif = M.dynCall_iif)(i, l, p), r.dynCall_jiiii = (i, l, p, h, y) => (r.dynCall_jiiii = M.dynCall_jiiii)(i, l, p, h, y), r.dynCall_jiii = (i, l, p, h) => (r.dynCall_jiii = M.dynCall_jiii)(i, l, p, h), r.dynCall_viif = (i, l, p, h) => (r.dynCall_viif = M.dynCall_viif)(i, l, p, h), r.dynCall_viiij = (i, l, p, h, y) => (r.dynCall_viiij = M.dynCall_viiij)(i, l, p, h, y), r.dynCall_viiiijii = (i, l, p, h, y, S, k, B) => (r.dynCall_viiiijii = M.dynCall_viiiijii)(i, l, p, h, y, S, k, B), r.dynCall_iiiiij = (i, l, p, h, y, S) => (r.dynCall_iiiiij = M.dynCall_iiiiij)(i, l, p, h, y, S), r.dynCall_iiiiid = (i, l, p, h, y, S) => (r.dynCall_iiiiid = M.dynCall_iiiiid)(i, l, p, h, y, S), r.dynCall_iiiiijj = (i, l, p, h, y, S, k) => (r.dynCall_iiiiijj = M.dynCall_iiiiijj)(i, l, p, h, y, S, k), r.dynCall_iiiiiijj = (i, l, p, h, y, S, k, B) => (r.dynCall_iiiiiijj = M.dynCall_iiiiiijj)(i, l, p, h, y, S, k, B);
    var qi = (i) => (qi = M.wb)(i), ji = () => (ji = M.xb)(), Ki = (i) => (Ki = M.yb)(i), Zi = () => (Zi = M.zb)();
    return (function i() {
      if (0 < ft2) Nt2 = i;
      else if (u) t(r), Fe();
      else {
        for (; 0 < bn2.length; ) bn2.shift()(r);
        0 < ft2 ? Nt2 = i : (r.calledRun = true, Z || (Fe(), t(r)));
      }
    })(), r.PTR_SIZE = 4, o;
  }, Qp = Ea, Yp = globalThis.self?.name?.startsWith("em-pthread");
  Yp && Ea();
});
var Da;
var Yn;
var Xp;
var Le;
var Ba;
var Qn;
var Jp;
var em;
var Ma;
var tm;
var Oa;
var Ra;
var za;
var Ua;
var Tr = L(() => {
  "use strict";
  Sr();
  Da = typeof location > "u" ? void 0 : location.origin, Yn = import.meta.url > "file:" && import.meta.url < "file;", Xp = () => {
    if (true) {
      if (Yn) {
        let e = URL;
        return new URL(new e("ort.bundle.min.mjs", import.meta.url).href, Da).href;
      }
      return import.meta.url;
    }
  }, Le = Xp(), Ba = () => {
    if (Le && !Le.startsWith("blob:")) return Le.substring(0, Le.lastIndexOf("/") + 1);
  }, Qn = (e, t) => {
    try {
      let n = t ?? Le;
      return (n ? new URL(e, n) : new URL(e)).origin === Da;
    } catch {
      return false;
    }
  }, Jp = (e, t) => {
    let n = t ?? Le;
    try {
      return (n ? new URL(e, n) : new URL(e)).href;
    } catch {
      return;
    }
  }, em = (e, t) => `${t ?? "./"}${e}`, Ma = async (e) => {
    let n = await (await fetch(e, { credentials: "same-origin" })).blob();
    return URL.createObjectURL(n);
  }, tm = async (e) => (await import(
    /*webpackIgnore:true*/
    e
  )).default, Oa = (Aa(), Xt(Ia)).default, Ra = async () => {
    if (!Le) throw new Error("Failed to load proxy worker: cannot determine the script source URL.");
    if (Qn(Le)) return [void 0, Oa()];
    let e = await Ma(Le);
    return [e, Oa(e)];
  }, za = (Pa(), Xt(ka)).default, Ua = async (e, t, n, r) => {
    let o = za && !(e || t);
    if (o) if (Le) o = Qn(Le);
    else if (r && !n) o = true;
    else throw new Error("cannot determine the script source URL.");
    if (o) return [void 0, za];
    {
      let a = "ort-wasm-simd-threaded.jsep.mjs", s = e ?? Jp(a, t), u = n && s && !Qn(s, t), d = u ? await Ma(s) : s ?? em(a, t);
      return [u ? d : void 0, await tm(d)];
    }
  };
});
var Xn;
var Jn;
var Dr;
var Na;
var rm;
var nm;
var om;
var Cr;
var _e;
var $t = L(() => {
  "use strict";
  Tr();
  Jn = false, Dr = false, Na = false, rm = () => {
    if (typeof SharedArrayBuffer > "u") return false;
    try {
      return typeof MessageChannel < "u" && new MessageChannel().port1.postMessage(new SharedArrayBuffer(1)), WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 5, 4, 1, 3, 1, 1, 10, 11, 1, 9, 0, 65, 0, 254, 16, 2, 0, 26, 11]));
    } catch {
      return false;
    }
  }, nm = () => {
    try {
      return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 10, 30, 1, 28, 0, 65, 0, 253, 15, 253, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 253, 186, 1, 26, 11]));
    } catch {
      return false;
    }
  }, om = () => {
    try {
      return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 19, 1, 17, 0, 65, 1, 253, 15, 65, 2, 253, 15, 65, 3, 253, 15, 253, 147, 2, 11]));
    } catch {
      return false;
    }
  }, Cr = async (e) => {
    if (Jn) return Promise.resolve();
    if (Dr) throw new Error("multiple calls to 'initializeWebAssembly()' detected.");
    if (Na) throw new Error("previous call to 'initializeWebAssembly()' failed.");
    Dr = true;
    let t = e.initTimeout, n = e.numThreads;
    if (e.simd !== false) {
      if (e.simd === "relaxed") {
        if (!om()) throw new Error("Relaxed WebAssembly SIMD is not supported in the current environment.");
      } else if (!nm()) throw new Error("WebAssembly SIMD is not supported in the current environment.");
    }
    let r = rm();
    n > 1 && !r && (typeof self < "u" && !self.crossOriginIsolated && console.warn("env.wasm.numThreads is set to " + n + ", but this will not work unless you enable crossOriginIsolated mode. See https://web.dev/cross-origin-isolation-guide/ for more info."), console.warn("WebAssembly multi-threading is not supported in the current environment. Falling back to single-threading."), e.numThreads = n = 1);
    let o = e.wasmPaths, a = typeof o == "string" ? o : void 0, s = o?.mjs, u = s?.href ?? s, d = o?.wasm, c = d?.href ?? d, m = e.wasmBinary, [f, g] = await Ua(u, a, n > 1, !!m || !!c), _ = false, b = [];
    if (t > 0 && b.push(new Promise((w) => {
      setTimeout(() => {
        _ = true, w();
      }, t);
    })), b.push(new Promise((w, x2) => {
      let v = { numThreads: n };
      if (m) v.wasmBinary = m;
      else if (c || a) v.locateFile = ($) => c ?? a + $;
      else if (u && u.indexOf("blob:") !== 0) v.locateFile = ($) => new URL($, u).href;
      else if (f) {
        let $ = Ba();
        $ && (v.locateFile = (T) => $ + T);
      }
      g(v).then(($) => {
        Dr = false, Jn = true, Xn = $, w(), f && URL.revokeObjectURL(f);
      }, ($) => {
        Dr = false, Na = true, x2($);
      });
    })), await Promise.race(b), _) throw new Error(`WebAssembly backend initializing failed due to timeout: ${t}ms`);
  }, _e = () => {
    if (Jn && Xn) return Xn;
    throw new Error("WebAssembly is not initialized yet.");
  };
});
var We;
var tr;
var ye;
var Br = L(() => {
  "use strict";
  $t();
  We = (e, t) => {
    let n = _e(), r = n.lengthBytesUTF8(e) + 1, o = n._malloc(r);
    return n.stringToUTF8(e, o, r), t.push(o), o;
  }, tr = (e, t, n, r) => {
    if (typeof e == "object" && e !== null) {
      if (n.has(e)) throw new Error("Circular reference in options");
      n.add(e);
    }
    Object.entries(e).forEach(([o, a]) => {
      let s = t ? t + o : o;
      if (typeof a == "object") tr(a, s + ".", n, r);
      else if (typeof a == "string" || typeof a == "number") r(s, a.toString());
      else if (typeof a == "boolean") r(s, a ? "1" : "0");
      else throw new Error(`Can't handle extra config type: ${typeof a}`);
    });
  }, ye = (e) => {
    let t = _e(), n = t.stackSave();
    try {
      let r = t.PTR_SIZE, o = t.stackAlloc(2 * r);
      t._OrtGetLastError(o, o + r);
      let a = Number(t.getValue(o, r === 4 ? "i32" : "i64")), s = t.getValue(o + r, "*"), u = s ? t.UTF8ToString(s) : "";
      throw new Error(`${e} ERROR_CODE: ${a}, ERROR_MESSAGE: ${u}`);
    } finally {
      t.stackRestore(n);
    }
  };
});
var Va;
var La = L(() => {
  "use strict";
  $t();
  Br();
  Va = (e) => {
    let t = _e(), n = 0, r = [], o = e || {};
    try {
      if (e?.logSeverityLevel === void 0) o.logSeverityLevel = 2;
      else if (typeof e.logSeverityLevel != "number" || !Number.isInteger(e.logSeverityLevel) || e.logSeverityLevel < 0 || e.logSeverityLevel > 4) throw new Error(`log severity level is not valid: ${e.logSeverityLevel}`);
      if (e?.logVerbosityLevel === void 0) o.logVerbosityLevel = 0;
      else if (typeof e.logVerbosityLevel != "number" || !Number.isInteger(e.logVerbosityLevel)) throw new Error(`log verbosity level is not valid: ${e.logVerbosityLevel}`);
      e?.terminate === void 0 && (o.terminate = false);
      let a = 0;
      return e?.tag !== void 0 && (a = We(e.tag, r)), n = t._OrtCreateRunOptions(o.logSeverityLevel, o.logVerbosityLevel, !!o.terminate, a), n === 0 && ye("Can't create run options."), e?.extra !== void 0 && tr(e.extra, "", /* @__PURE__ */ new WeakSet(), (s, u) => {
        let d = We(s, r), c = We(u, r);
        t._OrtAddRunConfigEntry(n, d, c) !== 0 && ye(`Can't set a run config entry: ${s} - ${u}.`);
      }), [n, r];
    } catch (a) {
      throw n !== 0 && t._OrtReleaseRunOptions(n), r.forEach((s) => t._free(s)), a;
    }
  };
});
var im;
var am;
var sm;
var Mr;
var um;
var Wa;
var Ga = L(() => {
  "use strict";
  $t();
  Br();
  im = (e) => {
    switch (e) {
      case "disabled":
        return 0;
      case "basic":
        return 1;
      case "extended":
        return 2;
      case "layout":
        return 3;
      case "all":
        return 99;
      default:
        throw new Error(`unsupported graph optimization level: ${e}`);
    }
  }, am = (e) => {
    switch (e) {
      case "sequential":
        return 0;
      case "parallel":
        return 1;
      default:
        throw new Error(`unsupported execution mode: ${e}`);
    }
  }, sm = (e) => {
    e.extra || (e.extra = {}), e.extra.session || (e.extra.session = {});
    let t = e.extra.session;
    t.use_ort_model_bytes_directly || (t.use_ort_model_bytes_directly = "1"), e.executionProviders && e.executionProviders.some((n) => (typeof n == "string" ? n : n.name) === "webgpu") && (e.enableMemPattern = false);
  }, Mr = (e, t, n, r) => {
    let o = We(t, r), a = We(n, r);
    _e()._OrtAddSessionConfigEntry(e, o, a) !== 0 && ye(`Can't set a session config entry: ${t} - ${n}.`);
  }, um = async (e, t, n) => {
    for (let r of t) {
      let o = typeof r == "string" ? r : r.name, a = [];
      switch (o) {
        case "webnn":
          if (o = "WEBNN", typeof r != "string") {
            let f = r?.deviceType;
            f && Mr(e, "deviceType", f, n);
          }
          break;
        case "webgpu":
          if (o = "JS", typeof r != "string") {
            let m = r;
            if (m?.preferredLayout) {
              if (m.preferredLayout !== "NCHW" && m.preferredLayout !== "NHWC") throw new Error(`preferredLayout must be either 'NCHW' or 'NHWC': ${m.preferredLayout}`);
              Mr(e, "preferredLayout", m.preferredLayout, n);
            }
          }
          break;
        case "wasm":
        case "cpu":
          continue;
        default:
          throw new Error(`not supported execution provider: ${o}`);
      }
      let s = We(o, n), u = a.length, d = 0, c = 0;
      if (u > 0) {
        d = _e()._malloc(u * _e().PTR_SIZE), n.push(d), c = _e()._malloc(u * _e().PTR_SIZE), n.push(c);
        for (let m = 0; m < u; m++) _e().setValue(d + m * _e().PTR_SIZE, a[m][0], "*"), _e().setValue(c + m * _e().PTR_SIZE, a[m][1], "*");
      }
      await _e()._OrtAppendExecutionProvider(e, s, d, c, u) !== 0 && ye(`Can't append execution provider: ${o}.`);
    }
  }, Wa = async (e) => {
    let t = _e(), n = 0, r = [], o = e || {};
    sm(o);
    try {
      let a = im(o.graphOptimizationLevel ?? "all"), s = am(o.executionMode ?? "sequential"), u = typeof o.logId == "string" ? We(o.logId, r) : 0, d = o.logSeverityLevel ?? 2;
      if (!Number.isInteger(d) || d < 0 || d > 4) throw new Error(`log severity level is not valid: ${d}`);
      let c = o.logVerbosityLevel ?? 0;
      if (!Number.isInteger(c) || c < 0 || c > 4) throw new Error(`log verbosity level is not valid: ${c}`);
      let m = typeof o.optimizedModelFilePath == "string" ? We(o.optimizedModelFilePath, r) : 0;
      if (n = t._OrtCreateSessionOptions(a, !!o.enableCpuMemArena, !!o.enableMemPattern, s, !!o.enableProfiling, 0, u, d, c, m), n === 0 && ye("Can't create session options."), o.executionProviders && await um(n, o.executionProviders, r), o.enableGraphCapture !== void 0) {
        if (typeof o.enableGraphCapture != "boolean") throw new Error(`enableGraphCapture must be a boolean value: ${o.enableGraphCapture}`);
        Mr(n, "enableGraphCapture", o.enableGraphCapture.toString(), r);
      }
      if (o.freeDimensionOverrides) for (let [f, g] of Object.entries(o.freeDimensionOverrides)) {
        if (typeof f != "string") throw new Error(`free dimension override name must be a string: ${f}`);
        if (typeof g != "number" || !Number.isInteger(g) || g < 0) throw new Error(`free dimension override value must be a non-negative integer: ${g}`);
        let _ = We(f, r);
        t._OrtAddFreeDimensionOverride(n, _, g) !== 0 && ye(`Can't set a free dimension override: ${f} - ${g}.`);
      }
      return o.extra !== void 0 && tr(o.extra, "", /* @__PURE__ */ new WeakSet(), (f, g) => {
        Mr(n, f, g, r);
      }), [n, r];
    } catch (a) {
      throw n !== 0 && t._OrtReleaseSessionOptions(n) !== 0 && ye("Can't release session options."), r.forEach((s) => t._free(s)), a;
    }
  };
});
var xt;
var Je;
var St;
var Gt;
var rr;
var Rr;
var Ur;
var eo;
var ee = L(() => {
  "use strict";
  xt = (e) => {
    switch (e) {
      case "int8":
        return 3;
      case "uint8":
        return 2;
      case "bool":
        return 9;
      case "int16":
        return 5;
      case "uint16":
        return 4;
      case "int32":
        return 6;
      case "uint32":
        return 12;
      case "float16":
        return 10;
      case "float32":
        return 1;
      case "float64":
        return 11;
      case "string":
        return 8;
      case "int64":
        return 7;
      case "uint64":
        return 13;
      case "int4":
        return 22;
      case "uint4":
        return 21;
      default:
        throw new Error(`unsupported data type: ${e}`);
    }
  }, Je = (e) => {
    switch (e) {
      case 3:
        return "int8";
      case 2:
        return "uint8";
      case 9:
        return "bool";
      case 5:
        return "int16";
      case 4:
        return "uint16";
      case 6:
        return "int32";
      case 12:
        return "uint32";
      case 10:
        return "float16";
      case 1:
        return "float32";
      case 11:
        return "float64";
      case 8:
        return "string";
      case 7:
        return "int64";
      case 13:
        return "uint64";
      case 22:
        return "int4";
      case 21:
        return "uint4";
      default:
        throw new Error(`unsupported data type: ${e}`);
    }
  }, St = (e, t) => {
    let n = [-1, 4, 1, 1, 2, 2, 4, 8, -1, 1, 2, 8, 4, 8, -1, -1, -1, -1, -1, -1, -1, 0.5, 0.5][e], r = typeof t == "number" ? t : t.reduce((o, a) => o * a, 1);
    return n > 0 ? Math.ceil(r * n) : void 0;
  }, Gt = (e) => {
    switch (e) {
      case "float16":
        return typeof Float16Array < "u" && Float16Array.from ? Float16Array : Uint16Array;
      case "float32":
        return Float32Array;
      case "uint8":
        return Uint8Array;
      case "int8":
        return Int8Array;
      case "uint16":
        return Uint16Array;
      case "int16":
        return Int16Array;
      case "int32":
        return Int32Array;
      case "bool":
        return Uint8Array;
      case "float64":
        return Float64Array;
      case "uint32":
        return Uint32Array;
      case "int64":
        return BigInt64Array;
      case "uint64":
        return BigUint64Array;
      default:
        throw new Error(`unsupported type: ${e}`);
    }
  }, rr = (e) => {
    switch (e) {
      case "verbose":
        return 0;
      case "info":
        return 1;
      case "warning":
        return 2;
      case "error":
        return 3;
      case "fatal":
        return 4;
      default:
        throw new Error(`unsupported logging level: ${e}`);
    }
  }, Rr = (e) => e === "float32" || e === "float16" || e === "int32" || e === "int64" || e === "uint32" || e === "uint8" || e === "bool" || e === "uint4" || e === "int4", Ur = (e) => e === "float32" || e === "float16" || e === "int32" || e === "int64" || e === "uint32" || e === "uint64" || e === "int8" || e === "uint8" || e === "bool" || e === "uint4" || e === "int4", eo = (e) => {
    switch (e) {
      case "none":
        return 0;
      case "cpu":
        return 1;
      case "cpu-pinned":
        return 2;
      case "texture":
        return 3;
      case "gpu-buffer":
        return 4;
      case "ml-tensor":
        return 5;
      default:
        throw new Error(`unsupported data location: ${e}`);
    }
  };
});
var nr;
var to = L(() => {
  "use strict";
  Sr();
  nr = async (e) => {
    if (typeof e == "string") if (false) try {
      let { readFile: t } = Wn("node:fs/promises");
      return new Uint8Array(await t(e));
    } catch (t) {
      if (t.code === "ERR_FS_FILE_TOO_LARGE") {
        let { createReadStream: n } = Wn("node:fs"), r = n(e), o = [];
        for await (let a of r) o.push(a);
        return new Uint8Array(Buffer.concat(o));
      }
      throw t;
    }
    else {
      let t = await fetch(e);
      if (!t.ok) throw new Error(`failed to load external data file: ${e}`);
      let n = t.headers.get("Content-Length"), r = n ? parseInt(n, 10) : 0;
      if (r < 1073741824) return new Uint8Array(await t.arrayBuffer());
      {
        if (!t.body) throw new Error(`failed to load external data file: ${e}, no response body.`);
        let o = t.body.getReader(), a;
        try {
          a = new ArrayBuffer(r);
        } catch (u) {
          if (u instanceof RangeError) {
            let d = Math.ceil(r / 65536);
            a = new WebAssembly.Memory({ initial: d, maximum: d }).buffer;
          } else throw u;
        }
        let s = 0;
        for (; ; ) {
          let { done: u, value: d } = await o.read();
          if (u) break;
          let c = d.byteLength;
          new Uint8Array(a, s, c).set(d), s += c;
        }
        return new Uint8Array(a, 0, r);
      }
    }
    else return e instanceof Blob ? new Uint8Array(await e.arrayBuffer()) : e instanceof Uint8Array ? e : new Uint8Array(e);
  };
});
var lm;
var dm;
var Ha;
var Fa;
var Nr;
var cm;
var le;
var et = L(() => {
  "use strict";
  ee();
  lm = ["V", "I", "W", "E", "F"], dm = (e, t) => {
    console.log(`[${lm[e]},${(/* @__PURE__ */ new Date()).toISOString()}]${t}`);
  }, Nr = (e, t) => {
    Ha = e, Fa = t;
  }, cm = (e, t) => {
    let n = rr(e), r = rr(Ha);
    n >= r && dm(n, typeof t == "function" ? t() : t);
  }, le = (...e) => {
    Fa && cm(...e);
  };
});
var ro;
var tt;
var E;
var Dt;
var Vr;
var qa;
var ja;
var ae = L(() => {
  "use strict";
  ro = class {
    static calcMatMulShape(t, n) {
      return t[1] !== n[0] ? void 0 : [t[0], n[1]];
    }
  }, tt = class {
    static calcShape(t, n, r = false) {
      let o = t.length, a = n.length;
      if (o === 0) return n;
      if (a === 0) return t;
      let s = Math.max(t.length, n.length), u = new Array(s);
      if (r) {
        if (o < 2 || a < 2) return;
        let d = ro.calcMatMulShape([t[o - 2], t[o - 1]], [n[a - 2], n[a - 1]]);
        if (d === void 0) return;
        [u[s - 2], u[s - 1]] = d;
      }
      for (let d = r ? 3 : 1; d <= s; d++) {
        let c = o - d < 0 ? 1 : t[o - d], m = a - d < 0 ? 1 : n[a - d];
        if (c !== m && c > 1 && m > 1) return;
        let f = Math.max(c, m);
        if (c && m) u[s - d] = Math.max(c, m);
        else {
          if (f > 1) return;
          u[s - d] = 0;
        }
      }
      return u;
    }
    static isValidBroadcast(t, n) {
      let r = t.length, o = n.length;
      if (r > o) return false;
      for (let a = 1; a <= r; a++) if (t[r - a] !== 1 && t[r - a] !== n[o - a]) return false;
      return true;
    }
  }, E = class e {
    static size(t) {
      return e.getSizeFromDimensionRange(t, 0, t.length);
    }
    static convertShape(t, n = 4) {
      let r = t.length;
      if (r === 0) return [];
      let o = new Array(r), a = r - 1;
      for (; a >= 0; ) {
        if (t[a] % n === 0) {
          o[a] = t[a] / n;
          break;
        }
        if (n % t[a] !== 0) throw new Error("cannot convert shape");
        o[a] = 1, n /= t[a], a--;
      }
      for (a--; a >= 0; a--) o[a] = t[a];
      return o;
    }
    static sizeFromDimension(t, n) {
      if (n < 0 || n > t.length) throw new Error(`invalid dimension of ${n} for sizeFromDimension as Tensor has ${t.length} dimensions.`);
      return e.getSizeFromDimensionRange(t, n, t.length);
    }
    static sizeToDimension(t, n) {
      if (n < 0 || n > t.length) throw new Error(`invalid dimension of ${n} for sizeToDimension as Tensor has ${t.length} dimensions.`);
      return e.getSizeFromDimensionRange(t, 0, n);
    }
    static getSizeFromDimensionRange(t, n, r) {
      let o = 1;
      for (let a = n; a < r; a++) {
        if (t[a] < 0) throw new Error("cannot get valid size from specified dimension range. Most likely the range contains negative values in them.");
        o *= Number(t[a]);
      }
      return o;
    }
    static computeStrides(t) {
      let n = t.length;
      if (n === 0) return [];
      if (n === 1) return [1];
      let r = new Array(n);
      r[n - 1] = 1, r[n - 2] = t[n - 1];
      for (let o = n - 3; o >= 0; --o) r[o] = r[o + 1] * t[o + 1];
      return r;
    }
    static normalizeAxis(t, n) {
      if (t < -n && t >= n) throw new Error("unsupported axis for this operation.");
      return t < 0 ? t + n : t;
    }
    static normalizeAxes(t, n) {
      return t.map((r) => this.normalizeAxis(r, n ?? t.length));
    }
    static sortBasedOnPerm(t, n) {
      return n ? n.map((r) => t[r]) : t.slice().reverse();
    }
    static padShape(t, n) {
      let r = t.length;
      return t.map((o, a) => o + n[a] + n[a + r]);
    }
    static areEqual(t, n) {
      return t.length !== n.length ? false : t.every((r, o) => r === n[o]);
    }
  }, Dt = class e {
    static adjustPoolAttributes(t, n, r, o, a, s) {
      if (!t && r.length !== n.length - 2) throw new Error("length of specified kernel shapes should be 2 less than length of input dimensions");
      if (t) for (let u = 0; u < n.length - 2; u++) u >= r.length ? r.push(n[u + 2]) : r[u] = n[u + 2];
      for (let u = 0; u < r.length; u++) if (u < o.length) {
        if (o[u] < 0) throw new Error("strides should be greater than or equal to 1");
      } else o.push(1);
      for (let u = 0; u < r.length; u++) if (u < a.length) {
        if (a[u] < 0) throw new Error("dilations should be greater than or equal to 1");
      } else a.push(1);
      for (let u = 0; u < r.length * 2; u++) if (u < s.length) {
        if (s[u] < 0) throw new Error("pad should be greater than or equal to 1");
      } else s.push(0);
      for (let u = 0; u < r.length; u++) {
        if (r[u] <= 0) throw new Error("kernel shapes need to be greater than 0");
        if (s[u] >= r[u] || s[u + r.length] >= r[u]) throw new Error("pads should be smaller than kernel");
      }
    }
    static adjustPadsBasedOnAutoPad(t, n, r, o, a, s, u) {
      if (u) {
        if (a.length !== 2 * (t.length - 2)) throw new Error("length of pads should be twice the length of data dimensions");
        if (n.length !== t.length - 2) throw new Error("length of strides should be the length of data dimensions");
        if (o.length !== t.length - 2) throw new Error("length of kernel shapes should be the length of data dimensions");
        for (let d = 0; d < t.length - 2; d++) e.adjustPadAndReturnShape(t[d + (s ? 1 : 2)], n[d], r[d], o[d], a, d, d + t.length - 2, u);
      }
    }
    static computePoolOutputShape(t, n, r, o, a, s, u) {
      if (n.length <= 0) throw new Error("input shape must be of size greater than 0");
      let d = [n[0], n[1]];
      return e.computeShapeHelper(t, n, d, r, o, a, s, u), d;
    }
    static computeConvOutputShape(t, n, r, o, a, s, u) {
      if (t.length <= 0 || n.length <= 0) throw new Error("invalid input tensor dims or invalid filter tensor dims");
      let d = [t[0], n[0]];
      return e.computeShapeHelper(false, t, d, r, o, a, s, u), d;
    }
    static computeShapeHelper(t, n, r, o, a, s, u, d) {
      if (t) for (let c = 0; c < n.length - 2; c++) r.push(1);
      else for (let c = 0; c < n.length - 2; c++) r.push(e.adjustPadAndReturnShape(n[c + 2], o[c], a[c], s[c], u, c, c + n.length - 2, d));
    }
    static adjustPadAndReturnShape(t, n, r, o, a, s, u, d) {
      let c = r * (o - 1) + 1;
      if (d && d !== "NOTSET") switch (d) {
        case "VALID":
          return a[s] = 0, a[u] = 0, Math.floor((t - c) / n + 1);
        case "SAME_LOWER":
        case "SAME_UPPER":
          if (r !== 1) throw new Error("Dilation not supported for SAME_UPPER or SAME_LOWER");
          {
            let f = ((t + n - 1) / n - 1) * n + o - t;
            return a[s] = Math.floor(d === "SAME_LOWER" ? (f + 1) / 2 : f / 2), a[u] = f - a[s], Math.floor((t + f - o) / n + 1);
          }
        default:
          throw new Error("Unsupported AutoPad type");
      }
      else return Math.floor((t + a[s] + a[u] - c) / n + 1);
    }
  }, Vr = class {
    static getShapeOfGemmResult(t, n, r, o, a) {
      if (t.length !== 2 || r.length !== 2) throw new Error("shape need to be of size 2");
      let s, u, d;
      n ? (s = t[1], u = t[0]) : (s = t[0], u = t[1]);
      let c = -1;
      if (o ? (d = r[0], c = 1) : (d = r[1], c = 0), r[c] !== u) throw new Error("dimension mismatch");
      if (s <= 0 || d <= 0 || u <= 0) throw new Error("invalid shape specified");
      if (a && !tt.isValidBroadcast(a, [s, d])) throw new Error("gemm: invalid bias shape for broadcast");
      return [s, d, u];
    }
  }, qa = -34028234663852886e22, ja = 34028234663852886e22;
});
var Lr;
var no = L(() => {
  "use strict";
  ee();
  Lr = (e, t) => new (Gt(t))(e);
});
var Za;
var io;
var Qa;
var pm;
var Ka;
var mm;
var Ya;
var Wr;
var Gr;
var oo;
var Xa;
var Ja = L(() => {
  "use strict";
  ee();
  et();
  Za = /* @__PURE__ */ new Map([["float32", 32], ["float16", 16], ["int32", 32], ["uint32", 32], ["int64", 64], ["uint64", 64], ["int8", 8], ["uint8", 8], ["int4", 4], ["uint4", 4]]), io = (e, t) => {
    if (t === "int32") return e;
    let n = Za.get(t);
    if (!n) throw new Error(`WebNN backend does not support data type: ${t}`);
    let r = n / 8;
    if (e.byteLength % r !== 0) throw new Error(`Invalid Uint8Array length - must be a multiple of ${r}.`);
    let o = e.byteLength / r, a = new (Gt(t))(e.buffer, e.byteOffset, o);
    switch (t) {
      case "int64":
      case "uint64": {
        let s = new Int32Array(o);
        for (let u = 0; u < o; u++) {
          let d = a[u];
          if (d > 2147483647n || d < -2147483648n) throw new Error("Can not convert int64 data to int32 - value out of range.");
          s[u] = Number(d);
        }
        return new Uint8Array(s.buffer);
      }
      case "int8":
      case "uint8":
      case "uint32": {
        if (t === "uint32" && a.some((u) => u > 2147483647)) throw new Error("Can not convert uint32 data to int32 - value out of range.");
        let s = Int32Array.from(a, Number);
        return new Uint8Array(s.buffer);
      }
      default:
        throw new Error(`Unsupported data conversion from ${t} to 'int32'`);
    }
  }, Qa = (e, t) => {
    if (t === "int32") return e;
    if (e.byteLength % 4 !== 0) throw new Error("Invalid Uint8Array length - must be a multiple of 4 (int32).");
    let n = e.byteLength / 4, r = new Int32Array(e.buffer, e.byteOffset, n);
    switch (t) {
      case "int64": {
        let o = BigInt64Array.from(r, BigInt);
        return new Uint8Array(o.buffer);
      }
      case "uint64": {
        if (r.some((a) => a < 0)) throw new Error("Can not convert int32 data to uin64 - negative value found.");
        let o = BigUint64Array.from(r, BigInt);
        return new Uint8Array(o.buffer);
      }
      case "int8": {
        if (r.some((a) => a < -128 || a > 127)) throw new Error("Can not convert int32 data to int8 - value out of range.");
        let o = Int8Array.from(r, Number);
        return new Uint8Array(o.buffer);
      }
      case "uint8": {
        if (r.some((o) => o < 0 || o > 255)) throw new Error("Can not convert int32 data to uint8 - value out of range.");
        return Uint8Array.from(r, Number);
      }
      case "uint32": {
        if (r.some((a) => a < 0)) throw new Error("Can not convert int32 data to uint32 - negative value found.");
        let o = Uint32Array.from(r, Number);
        return new Uint8Array(o.buffer);
      }
      default:
        throw new Error(`Unsupported data conversion from 'int32' to ${t}`);
    }
  }, pm = 1, Ka = () => pm++, mm = /* @__PURE__ */ new Map([["int8", "int32"], ["uint8", "int32"], ["uint32", "int32"], ["int64", "int32"]]), Ya = (e, t) => {
    let n = Za.get(e);
    if (!n) throw new Error(`WebNN backend does not support data type: ${e}`);
    return t.length > 0 ? Math.ceil(t.reduce((r, o) => r * o) * n / 8) : 0;
  }, Wr = class {
    constructor(t) {
      this.isDataConverted = false;
      let { sessionId: n, context: r, tensor: o, dataType: a, shape: s, fallbackDataType: u } = t;
      this.sessionId = n, this.mlContext = r, this.mlTensor = o, this.dataType = a, this.tensorShape = s, this.fallbackDataType = u;
    }
    get tensor() {
      return this.mlTensor;
    }
    get type() {
      return this.dataType;
    }
    get fallbackType() {
      return this.fallbackDataType;
    }
    get shape() {
      return this.tensorShape;
    }
    get byteLength() {
      return Ya(this.dataType, this.tensorShape);
    }
    destroy() {
      le("verbose", () => "[WebNN] TensorWrapper.destroy"), this.mlTensor.destroy();
    }
    write(t) {
      this.mlContext.writeTensor(this.mlTensor, t);
    }
    async read(t) {
      if (this.fallbackDataType) {
        let n = await this.mlContext.readTensor(this.mlTensor), r = Qa(new Uint8Array(n), this.dataType);
        if (t) {
          (t instanceof ArrayBuffer ? new Uint8Array(t) : new Uint8Array(t.buffer, t.byteOffset, t.byteLength)).set(r);
          return;
        } else return r.buffer;
      } else return t ? this.mlContext.readTensor(this.mlTensor, t) : this.mlContext.readTensor(this.mlTensor);
    }
    canReuseTensor(t, n, r) {
      return this.mlContext === t && this.dataType === n && this.tensorShape.length === r.length && this.tensorShape.every((o, a) => o === r[a]);
    }
    setIsDataConverted(t) {
      this.isDataConverted = t;
    }
  }, Gr = class {
    constructor(t, n) {
      this.tensorManager = t;
      this.wrapper = n;
    }
    get tensorWrapper() {
      return this.wrapper;
    }
    releaseTensor() {
      this.tensorWrapper && (this.tensorManager.releaseTensor(this.tensorWrapper), this.wrapper = void 0);
    }
    async ensureTensor(t, n, r, o) {
      let a = this.tensorManager.getMLContext(t), s;
      if (!a.opSupportLimits().input.dataTypes.includes(n)) {
        if (s = mm.get(n), !s || !a.opSupportLimits().input.dataTypes.includes(s)) throw new Error(`WebNN backend does not support data type: ${n}`);
        le("verbose", () => `[WebNN] TensorIdTracker.ensureTensor: fallback dataType from ${n} to ${s}`);
      }
      if (this.wrapper) {
        if (this.wrapper.canReuseTensor(a, n, r)) return this.wrapper.tensor;
        if (o) {
          if (this.wrapper.byteLength !== Ya(n, r)) throw new Error("Unable to copy data to tensor with different size.");
          this.activeUpload = new Uint8Array(await this.wrapper.read());
        }
        this.tensorManager.releaseTensor(this.wrapper);
      }
      let u = typeof MLTensorUsage > "u" ? void 0 : MLTensorUsage.READ | MLTensorUsage.WRITE;
      return this.wrapper = await this.tensorManager.getCachedTensor(t, n, r, u, true, true, s), o && this.activeUpload && (this.wrapper.write(this.activeUpload), this.activeUpload = void 0), this.wrapper.tensor;
    }
    upload(t) {
      let n = t;
      if (this.wrapper) {
        if (this.wrapper.fallbackType) if (this.wrapper.fallbackType === "int32") n = io(t, this.wrapper.type), this.wrapper.setIsDataConverted(true);
        else throw new Error(`Unsupported fallback data type: ${this.wrapper.fallbackType}`);
        if (t.byteLength === this.wrapper.byteLength) {
          this.wrapper.write(n);
          return;
        } else le("verbose", () => "Data size does not match tensor size. Releasing tensor."), this.releaseTensor();
      }
      this.activeUpload ? this.activeUpload.set(n) : this.activeUpload = new Uint8Array(n);
    }
    async download(t) {
      if (this.activeUpload) {
        let n = this.wrapper?.isDataConverted ? Qa(this.activeUpload, this.wrapper?.type) : this.activeUpload;
        if (t) {
          t instanceof ArrayBuffer ? new Uint8Array(t).set(n) : new Uint8Array(t.buffer, t.byteOffset, t.byteLength).set(n);
          return;
        } else return n.buffer;
      }
      if (!this.wrapper) throw new Error("Tensor has not been created.");
      return t ? this.wrapper.read(t) : this.wrapper.read();
    }
  }, oo = class {
    constructor(t) {
      this.backend = t;
      this.tensorTrackersById = /* @__PURE__ */ new Map();
      this.freeTensors = [];
      this.externalTensors = /* @__PURE__ */ new Set();
    }
    getMLContext(t) {
      let n = this.backend.getMLContext(t);
      if (!n) throw new Error("MLContext not found for session.");
      return n;
    }
    reserveTensorId() {
      let t = Ka();
      return this.tensorTrackersById.set(t, new Gr(this)), t;
    }
    releaseTensorId(t) {
      let n = this.tensorTrackersById.get(t);
      n && (this.tensorTrackersById.delete(t), n.tensorWrapper && this.releaseTensor(n.tensorWrapper));
    }
    async ensureTensor(t, n, r, o, a) {
      le("verbose", () => `[WebNN] TensorManager.ensureTensor {tensorId: ${n}, dataType: ${r}, shape: ${o}, copyOld: ${a}}`);
      let s = this.tensorTrackersById.get(n);
      if (!s) throw new Error("Tensor not found.");
      return s.ensureTensor(t, r, o, a);
    }
    upload(t, n) {
      let r = this.tensorTrackersById.get(t);
      if (!r) throw new Error("Tensor not found.");
      r.upload(n);
    }
    async download(t, n) {
      le("verbose", () => `[WebNN] TensorManager.download {tensorId: ${t}, dstBuffer: ${n?.byteLength}}`);
      let r = this.tensorTrackersById.get(t);
      if (!r) throw new Error("Tensor not found.");
      return r.download(n);
    }
    releaseTensorsForSession(t) {
      for (let n of this.freeTensors) n.sessionId === t && n.destroy();
      this.freeTensors = this.freeTensors.filter((n) => n.sessionId !== t);
    }
    registerTensor(t, n, r, o) {
      let a = this.getMLContext(t), s = Ka(), u = new Wr({ sessionId: t, context: a, tensor: n, dataType: r, shape: o });
      return this.tensorTrackersById.set(s, new Gr(this, u)), this.externalTensors.add(u), s;
    }
    async getCachedTensor(t, n, r, o, a, s, u) {
      let d = this.getMLContext(t);
      for (let [m, f] of this.freeTensors.entries()) if (f.canReuseTensor(d, n, r)) {
        le("verbose", () => `[WebNN] Reusing tensor {dataType: ${n}, ${u ? `fallbackDataType: ${u},` : ""} shape: ${r}`);
        let g = this.freeTensors.splice(m, 1)[0];
        return g.sessionId = t, g;
      }
      le("verbose", () => `[WebNN] MLContext.createTensor {dataType: ${n}, ${u ? `fallbackDataType: ${u},` : ""} shape: ${r}}`);
      let c = await d.createTensor({ dataType: u ?? n, shape: r, dimensions: r, usage: o, writable: a, readable: s });
      return new Wr({ sessionId: t, context: d, tensor: c, dataType: n, shape: r, fallbackDataType: u });
    }
    releaseTensor(t) {
      this.externalTensors.has(t) && this.externalTensors.delete(t), this.freeTensors.push(t);
    }
  }, Xa = (...e) => new oo(...e);
});
var Hr;
var fm;
var Fr;
var es = L(() => {
  "use strict";
  ee();
  $t();
  no();
  Ja();
  et();
  Hr = /* @__PURE__ */ new Map([[1, "float32"], [10, "float16"], [6, "int32"], [12, "uint32"], [7, "int64"], [13, "uint64"], [22, "int4"], [21, "uint4"], [3, "int8"], [2, "uint8"], [9, "uint8"]]), fm = (e, t) => {
    if (e === t) return true;
    if (e === void 0 || t === void 0) return false;
    let n = Object.keys(e).sort(), r = Object.keys(t).sort();
    return n.length === r.length && n.every((o, a) => o === r[a] && e[o] === t[o]);
  }, Fr = class {
    constructor(t) {
      this.tensorManager = Xa(this);
      this.mlContextBySessionId = /* @__PURE__ */ new Map();
      this.sessionIdsByMLContext = /* @__PURE__ */ new Map();
      this.mlContextCache = [];
      this.sessionGraphInputs = /* @__PURE__ */ new Map();
      this.sessionGraphOutputs = /* @__PURE__ */ new Map();
      this.temporaryGraphInputs = [];
      this.temporaryGraphOutputs = [];
      this.temporarySessionTensorIds = /* @__PURE__ */ new Map();
      Nr(t.logLevel, !!t.debug);
    }
    get currentSessionId() {
      if (this.activeSessionId === void 0) throw new Error("No active session");
      return this.activeSessionId;
    }
    onRunStart(t) {
      le("verbose", () => `[WebNN] onRunStart {sessionId: ${t}}`), this.activeSessionId = t;
    }
    onRunEnd(t) {
      le("verbose", () => `[WebNN] onRunEnd {sessionId: ${t}}`);
      let n = this.temporarySessionTensorIds.get(t);
      if (n) {
        for (let r of n) le("verbose", () => `[WebNN] releasing temporary tensor {tensorId: ${r}}`), this.tensorManager.releaseTensorId(r);
        this.temporarySessionTensorIds.delete(t), this.activeSessionId = void 0;
      }
    }
    async createMLContext(t) {
      if (t instanceof GPUDevice) {
        let r = this.mlContextCache.findIndex((o) => o.gpuDevice === t);
        if (r !== -1) return this.mlContextCache[r].mlContext;
        {
          let o = await navigator.ml.createContext(t);
          return this.mlContextCache.push({ gpuDevice: t, mlContext: o }), o;
        }
      } else if (t === void 0) {
        let r = this.mlContextCache.findIndex((o) => o.options === void 0 && o.gpuDevice === void 0);
        if (r !== -1) return this.mlContextCache[r].mlContext;
        {
          let o = await navigator.ml.createContext();
          return this.mlContextCache.push({ mlContext: o }), o;
        }
      }
      let n = this.mlContextCache.findIndex((r) => fm(r.options, t));
      if (n !== -1) return this.mlContextCache[n].mlContext;
      {
        let r = await navigator.ml.createContext(t);
        return this.mlContextCache.push({ options: t, mlContext: r }), r;
      }
    }
    registerMLContext(t, n) {
      this.mlContextBySessionId.set(t, n);
      let r = this.sessionIdsByMLContext.get(n);
      r || (r = /* @__PURE__ */ new Set(), this.sessionIdsByMLContext.set(n, r)), r.add(t), this.temporaryGraphInputs.length > 0 && (this.sessionGraphInputs.set(t, this.temporaryGraphInputs), this.temporaryGraphInputs = []), this.temporaryGraphOutputs.length > 0 && (this.sessionGraphOutputs.set(t, this.temporaryGraphOutputs), this.temporaryGraphOutputs = []);
    }
    onReleaseSession(t) {
      this.sessionGraphInputs.delete(t), this.sessionGraphOutputs.delete(t);
      let n = this.mlContextBySessionId.get(t);
      if (!n) return;
      this.tensorManager.releaseTensorsForSession(t), this.mlContextBySessionId.delete(t);
      let r = this.sessionIdsByMLContext.get(n);
      if (r.delete(t), r.size === 0) {
        this.sessionIdsByMLContext.delete(n);
        let o = this.mlContextCache.findIndex((a) => a.mlContext === n);
        o !== -1 && this.mlContextCache.splice(o, 1);
      }
    }
    getMLContext(t) {
      return this.mlContextBySessionId.get(t);
    }
    reserveTensorId() {
      return this.tensorManager.reserveTensorId();
    }
    releaseTensorId(t) {
      le("verbose", () => `[WebNN] releaseTensorId {tensorId: ${t}}`), this.tensorManager.releaseTensorId(t);
    }
    async ensureTensor(t, n, r, o, a) {
      let s = Hr.get(r);
      if (!s) throw new Error(`Unsupported ONNX data type: ${r}`);
      return this.tensorManager.ensureTensor(t ?? this.currentSessionId, n, s, o, a);
    }
    async createTemporaryTensor(t, n, r) {
      le("verbose", () => `[WebNN] createTemporaryTensor {onnxDataType: ${n}, shape: ${r}}`);
      let o = Hr.get(n);
      if (!o) throw new Error(`Unsupported ONNX data type: ${n}`);
      let a = this.tensorManager.reserveTensorId();
      await this.tensorManager.ensureTensor(t, a, o, r, false);
      let s = this.temporarySessionTensorIds.get(t);
      return s ? s.push(a) : this.temporarySessionTensorIds.set(t, [a]), a;
    }
    uploadTensor(t, n) {
      if (!_e().shouldTransferToMLTensor) throw new Error("Trying to upload to a MLTensor while shouldTransferToMLTensor is false");
      le("verbose", () => `[WebNN] uploadTensor {tensorId: ${t}, data: ${n.byteLength}}`), this.tensorManager.upload(t, n);
    }
    async downloadTensor(t, n) {
      return this.tensorManager.download(t, n);
    }
    createMLTensorDownloader(t, n) {
      return async () => {
        let r = await this.tensorManager.download(t);
        return Lr(r, n);
      };
    }
    registerMLTensor(t, n, r, o) {
      let a = Hr.get(r);
      if (!a) throw new Error(`Unsupported ONNX data type: ${r}`);
      let s = this.tensorManager.registerTensor(t, n, a, o);
      return le("verbose", () => `[WebNN] registerMLTensor {tensor: ${n}, dataType: ${a}, dimensions: ${o}} -> {tensorId: ${s}}`), s;
    }
    registerMLConstant(t, n, r, o, a, s, u = false) {
      if (!s) throw new Error("External mounted files are not available.");
      let d = t;
      t.startsWith("./") && (d = t.substring(2));
      let c = s.get(d);
      if (!c) throw new Error(`File with name ${d} not found in preloaded files.`);
      if (n + r > c.byteLength) throw new Error("Out of bounds: data offset and length exceed the external file data size.");
      let m = c.slice(n, n + r).buffer, f;
      switch (a.dataType) {
        case "float32":
          f = new Float32Array(m);
          break;
        case "float16":
          f = typeof Float16Array < "u" && Float16Array.from ? new Float16Array(m) : new Uint16Array(m);
          break;
        case "int32":
          f = new Int32Array(m);
          break;
        case "uint32":
          f = new Uint32Array(m);
          break;
        case "int64":
          if (u) {
            let g = io(new Uint8Array(m), "int64");
            f = new Int32Array(g.buffer), a.dataType = "int32";
          } else f = new BigInt64Array(m);
          break;
        case "uint64":
          f = new BigUint64Array(m);
          break;
        case "int8":
          f = new Int8Array(m);
          break;
        case "int4":
        case "uint4":
        case "uint8":
          f = new Uint8Array(m);
          break;
        default:
          throw new Error(`Unsupported data type: ${a.dataType} in creating WebNN Constant from external data.`);
      }
      return le("verbose", () => `[WebNN] registerMLConstant {dataType: ${a.dataType}, shape: ${a.shape}}} ${u ? "(Note: it was int64 data type and registered to int32 as workaround)" : ""}`), o.constant(a, f);
    }
    registerGraphInput(t) {
      this.temporaryGraphInputs.push(t);
    }
    registerGraphOutput(t) {
      this.temporaryGraphOutputs.push(t);
    }
    isGraphInput(t, n) {
      let r = this.sessionGraphInputs.get(t);
      return r ? r.includes(n) : false;
    }
    isGraphOutput(t, n) {
      let r = this.sessionGraphOutputs.get(t);
      return r ? r.includes(n) : false;
    }
    isGraphInputOutputTypeSupported(t, n, r = true) {
      let o = this.mlContextBySessionId.get(t), a = Hr.get(xt(n));
      return typeof a > "u" ? false : r ? !!o?.opSupportLimits().input.dataTypes.includes(a) : !!o?.opSupportLimits().output.dataTypes.includes(a);
    }
    flush() {
    }
  };
});
var qr = L(() => {
  "use strict";
});
var ts;
var ao;
var so;
var hm;
var gm;
var rs;
var lo;
var uo;
var os;
var is = L(() => {
  "use strict";
  et();
  qr();
  ts = /* @__PURE__ */ new Map([[64, 250], [128, 200], [256, 200], [512, 200], [2048, 230], [4096, 200], [8192, 50], [16384, 50], [32768, 50], [65536, 50], [131072, 50], [262144, 50], [524288, 50], [1048576, 50], [2097152, 30], [4194304, 20], [8388608, 10], [12582912, 10], [16777216, 10], [26214400, 15], [33554432, 22], [44236800, 2], [58982400, 6], [67108864, 6], [134217728, 6], [167772160, 6]]), ao = [], so = (e) => Math.ceil(Number(e) / 16) * 16, hm = (e) => {
    for (let t = 0; t < ao.length; t++) {
      let n = ao[t];
      if (e <= n) return n;
    }
    return Math.ceil(e / 16) * 16;
  }, gm = 1, rs = () => gm++, lo = async (e, t, n, r) => {
    let o = so(n), a = e.device.createBuffer({ size: o, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    try {
      let s = e.getCommandEncoder();
      e.endComputePass(), s.copyBufferToBuffer(t, 0, a, 0, o), e.flush(), await a.mapAsync(GPUMapMode.READ);
      let u = a.getMappedRange();
      if (r) {
        let d = r();
        return d.set(new Uint8Array(u, 0, n)), d;
      } else return new Uint8Array(u.slice(0, n));
    } finally {
      a.destroy();
    }
  }, uo = class {
    constructor(t) {
      this.backend = t;
      this.storageCache = /* @__PURE__ */ new Map(), this.freeBuffers = /* @__PURE__ */ new Map(), this.freeUniformBuffers = /* @__PURE__ */ new Map(), this.buffersPending = [], this.capturedPendingBuffers = /* @__PURE__ */ new Map();
      for (let [n] of ts) ao.push(n), this.freeBuffers.set(n, []), this.freeUniformBuffers.set(n, []);
      this.sessionCount = 0;
    }
    upload(t, n) {
      let r = n.buffer, o = n.byteOffset, a = n.byteLength, s = so(a), u = this.storageCache.get(t);
      if (!u) throw new Error("gpu data for uploading does not exist");
      if (Number(u.originalSize) !== a) throw new Error(`inconsistent data size. gpu data size=${u.originalSize}, data size=${a}`);
      let d = this.backend.device.createBuffer({ mappedAtCreation: true, size: s, usage: GPUBufferUsage.MAP_WRITE | GPUBufferUsage.COPY_SRC }), c = d.getMappedRange();
      new Uint8Array(c).set(new Uint8Array(r, o, a)), d.unmap();
      let m = this.backend.device.createCommandEncoder();
      m.copyBufferToBuffer(d, 0, u.gpuData.buffer, 0, s), this.backend.device.queue.submit([m.finish()]), d.destroy(), le("verbose", () => `[WebGPU] GpuDataManager.upload(id=${t})`);
    }
    memcpy(t, n) {
      let r = this.storageCache.get(t);
      if (!r) throw new Error("source gpu data for memcpy does not exist");
      let o = this.storageCache.get(n);
      if (!o) throw new Error("destination gpu data for memcpy does not exist");
      if (r.originalSize !== o.originalSize) throw new Error("inconsistent source and destination gpu data size");
      let a = so(r.originalSize), s = this.backend.getCommandEncoder();
      this.backend.endComputePass(), s.copyBufferToBuffer(r.gpuData.buffer, 0, o.gpuData.buffer, 0, a);
    }
    registerExternalBuffer(t, n, r) {
      let o;
      if (r) {
        if (o = r[0], t === r[1]) return le("verbose", () => `[WebGPU] GpuDataManager.registerExternalBuffer(size=${n}) => id=${o}, buffer is the same, skip.`), o;
        if (this.backend.capturedCommandList.has(this.backend.currentSessionId)) throw new Error(`Registering a different external buffer under graph capture mode is not supported yet.
             Please use the previous external buffer!`);
      } else o = rs();
      return this.storageCache.set(o, { gpuData: { id: o, type: 0, buffer: t }, originalSize: n }), le("verbose", () => `[WebGPU] GpuDataManager.registerExternalBuffer(size=${n}) => id=${o}, registered.`), o;
    }
    unregisterExternalBuffer(t) {
      t !== void 0 && (this.storageCache.delete(t), le("verbose", () => `[WebGPU] GpuDataManager.unregisterExternalBuffer() => id=${t}`));
    }
    create(t, n = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST) {
      let r = hm(t), o, a = (n & GPUBufferUsage.STORAGE) === GPUBufferUsage.STORAGE, s = (n & GPUBufferUsage.UNIFORM) === GPUBufferUsage.UNIFORM;
      if (a || s) {
        let c = (a ? this.freeBuffers : this.freeUniformBuffers).get(r);
        c ? c.length > 0 ? o = c.pop() : o = this.backend.device.createBuffer({ size: r, usage: n }) : o = this.backend.device.createBuffer({ size: r, usage: n });
      } else o = this.backend.device.createBuffer({ size: r, usage: n });
      let u = { id: rs(), type: 0, buffer: o };
      return this.storageCache.set(u.id, { gpuData: u, originalSize: Number(t) }), le("verbose", () => `[WebGPU] GpuDataManager.create(size=${t}) => id=${u.id}`), u;
    }
    get(t) {
      return this.storageCache.get(t)?.gpuData;
    }
    release(t) {
      let n = typeof t == "bigint" ? Number(t) : t, r = this.storageCache.get(n);
      if (!r) {
        if (this.storageCache.size === 0) return 0;
        throw new Error("releasing data does not exist");
      }
      return le("verbose", () => `[WebGPU] GpuDataManager.release(id=${n}), gpuDataId=${r.gpuData.id}`), this.storageCache.delete(n), this.buffersPending.push(r.gpuData.buffer), r.originalSize;
    }
    async download(t, n) {
      let r = this.storageCache.get(Number(t));
      if (!r) throw new Error("data does not exist");
      await lo(this.backend, r.gpuData.buffer, r.originalSize, n);
    }
    refreshPendingBuffers() {
      if (this.buffersPending.length !== 0) if (this.backend.sessionStatus === "default") {
        for (let t of this.buffersPending) {
          let n = ts.get(t.size);
          if ((t.usage & GPUBufferUsage.STORAGE) === GPUBufferUsage.STORAGE) {
            let r = this.freeBuffers.get(t.size) || [];
            n === void 0 || r.length >= n ? t.destroy() : r.push(t);
          } else if ((t.usage & GPUBufferUsage.UNIFORM) === GPUBufferUsage.UNIFORM) {
            let r = this.freeUniformBuffers.get(t.size) || [];
            n === void 0 || r.length >= n ? t.destroy() : r.push(t);
          } else t.destroy();
        }
        this.buffersPending = [];
      } else {
        let t = this.capturedPendingBuffers.get(this.backend.currentSessionId);
        t || (t = [], this.capturedPendingBuffers.set(this.backend.currentSessionId, t));
        for (let n of this.buffersPending) t.push(n);
        this.buffersPending = [];
      }
    }
    dispose() {
      this.freeBuffers.forEach((t) => {
        t.forEach((n) => {
          n.destroy();
        });
      }), this.freeUniformBuffers.forEach((t) => {
        t.forEach((n) => {
          n.destroy();
        });
      }), this.storageCache.forEach((t) => {
        t.gpuData.buffer.destroy();
      }), this.capturedPendingBuffers.forEach((t) => {
        t.forEach((n) => {
          n.destroy();
        });
      }), this.storageCache = /* @__PURE__ */ new Map(), this.freeBuffers = /* @__PURE__ */ new Map(), this.freeUniformBuffers = /* @__PURE__ */ new Map(), this.capturedPendingBuffers = /* @__PURE__ */ new Map();
    }
    onCreateSession() {
      this.sessionCount += 1;
    }
    onReleaseSession(t) {
      let n = this.capturedPendingBuffers.get(t);
      n && (n.forEach((r) => {
        r.destroy();
      }), this.capturedPendingBuffers.delete(t)), this.sessionCount -= 1, this.sessionCount === 0 && (le("warning", () => "[WebGPU] Clearing webgpu buffer cache"), this.storageCache.forEach((r) => {
        r.gpuData.buffer.destroy();
      }), this.storageCache = /* @__PURE__ */ new Map());
    }
  }, os = (...e) => new uo(...e);
});
var co;
var te;
var Se = L(() => {
  "use strict";
  co = class {
    constructor(t) {
      Object.assign(this, t);
    }
    get cacheKey() {
      return this.key || (this.key = Object.getOwnPropertyNames(this).sort().map((t) => `${this[t]}`).join(";")), this.key;
    }
  }, te = (e) => new co(e);
});
var Bt;
var mo;
var ve;
var ke;
var W;
var he;
var fo;
var Mt;
var je;
var K;
var jr;
var P;
var N;
var as;
var Kr;
var po;
var ss;
var ue = L(() => {
  "use strict";
  ee();
  ae();
  Bt = 64, mo = (e, t) => {
    if (t === 3) throw new Error("vec3 has same alignment as vec4, use vec4 instead");
    switch (Number(e)) {
      case 10:
        return t > 1 ? `vec${t}<f16>` : "f16";
      case 1:
        return t > 1 ? `vec${t}<f32>` : "f32";
      case 6:
        return t > 1 ? `vec${t}<i32>` : "i32";
      case 12:
        return t > 1 ? `vec${t}<u32>` : "u32";
      case 7:
        if (t > 1) throw new Error("currently not supported vecX of uint64 yet");
        return ["vec2<u32>", "i32"];
      case 13:
        if (t > 1) throw new Error("currently not supported vecX of uint64 yet");
        return ["vec2<u32>", "u32"];
      case 9:
        if (t !== 4) throw new Error("bool must be vec4");
        return ["u32", "vec4<bool>"];
      case 22:
        return "i32";
      case 21:
        return "u32";
      default:
        throw new Error(`Unknown data type: ${e}`);
    }
  }, ve = (e, t = 1) => {
    let n = mo(e, t);
    return typeof n == "string" ? n : n[0];
  }, ke = (e, t = 1) => {
    let n = mo(e, t);
    return typeof n == "string" ? n : n[1];
  }, W = (...e) => {
    let t = [];
    return e.forEach((n) => {
      n.length !== 0 && t.push({ type: 12, data: n }, { type: 12, data: E.computeStrides(n) });
    }), t;
  }, he = (e) => e % 4 === 0 ? 4 : e % 2 === 0 ? 2 : 1, fo = (e = "f32", t, n = "0") => !t || t === 1 ? `${e}(${n})` : `vec${t}<${e}>(${n})`, Mt = (e, t, n) => e === "f32" ? n : t === 1 ? `f32(${n})` : `vec${t}<f32>(${n})`, je = (e, t) => t === 4 ? `(${e}.x + ${e}.y + ${e}.z + ${e}.w)` : t === 2 ? `(${e}.x + ${e}.y)` : t === 3 ? `(${e}.x + ${e}.y + ${e}.z)` : e, K = (e, t, n, r) => e.startsWith("uniforms.") && n > 4 ? typeof t == "string" ? r === "f16" ? `${e}[(${t}) / 8][(${t}) % 8 / 4][(${t}) % 8 % 4]` : `${e}[(${t}) / 4][(${t}) % 4]` : r === "f16" ? `${e}[${Math.floor(t / 8)}][${Math.floor(t % 8 / 4)}][${t % 8 % 4}]` : `${e}[${Math.floor(t / 4)}][${t % 4}]` : n > 1 ? `${e}[${t}]` : e, jr = (e, t, n, r, o) => {
    let a = typeof n == "number", s = a ? n : n.length, u = [...new Array(s).keys()], d = s < 2 ? "u32" : s <= 4 ? `vec${s}<u32>` : `array<u32, ${s}>`, c = mo(t, o), m = typeof c == "string" ? c : c[1], f = typeof c == "string" ? c : c[0], g = { indices: d, value: m, storage: f, tensor: t }, _ = (V) => typeof V == "string" ? V : `${V}u`, b = { offsetToIndices: false, indicesToOffset: false, broadcastedIndicesToOffset: false, set: false, setByIndices: false, get: false, getByIndices: false }, w = a ? "uniforms." : "", x2 = `${w}${e}_shape`, v = `${w}${e}_strides`, $ = "";
    for (let V = 0; V < s - 1; V++) $ += `
    let dim${V} = current / ${K(v, V, s)};
    let rest${V} = current % ${K(v, V, s)};
    indices[${V}] = dim${V};
    current = rest${V};
    `;
    $ += `indices[${s - 1}] = current;`;
    let T = s < 2 ? "" : `
  fn o2i_${e}(offset: u32) -> ${g.indices} {
    var indices: ${g.indices};
    var current = offset;
    ${$}
    return indices;
  }`, C = (V) => (b.offsetToIndices = true, s < 2 ? V : `o2i_${e}(${V})`), A = [];
    if (s >= 2) for (let V = s - 1; V >= 0; V--) A.push(`${K(v, V, s)} * (indices[${V}])`);
    let I = s < 2 ? "" : `
  fn i2o_${e}(indices: ${g.indices}) -> u32 {
    return ${A.join("+")};
  }`, z2 = (V) => (b.indicesToOffset = true, s < 2 ? V : `i2o_${e}(${V})`), D = (...V) => s === 0 ? "0u" : `${g.indices}(${V.map(_).join(",")})`, R = (V, O) => s < 2 ? `${V}` : `${K(V, O, s)}`, H = (V, O, X) => s < 2 ? `${V}=${X};` : `${K(V, O, s)}=${X};`, q = {}, Y = (V, O) => {
      b.broadcastedIndicesToOffset = true;
      let X = `${O.name}broadcastedIndicesTo${e}Offset`;
      if (X in q) return `${X}(${V})`;
      let ze2 = [];
      for (let Oe = s - 1; Oe >= 0; Oe--) {
        let xe2 = O.indicesGet("outputIndices", Oe + O.rank - s);
        ze2.push(`${R(v, Oe)} * (${xe2} % ${R(x2, Oe)})`);
      }
      return q[X] = `fn ${X}(outputIndices: ${O.type.indices}) -> u32 {
             return ${ze2.length > 0 ? ze2.join("+") : "0u"};
           }`, `${X}(${V})`;
    }, ne = (V, O) => (() => {
      if (g.storage === g.value) return `${e}[${V}]=${O};`;
      if (g.storage === "vec2<u32>" && g.value === "i32") return `${e}[${V}]=vec2<u32>(u32(${O}), select(0u, 0xFFFFFFFFu, ${O} < 0));`;
      if (g.storage === "vec2<u32>" && g.value === "u32") return `${e}[${V}]=vec2<u32>(u32(${O}), 0u);`;
      if (g.storage === "u32" && g.value === "vec4<bool>") return `${e}[${V}]=dot(vec4<u32>(0x1, 0x100, 0x10000, 0x1000000), vec4<u32>(${O}));`;
      throw new Error(`not supported combination of storage type ${g.storage} and value type ${g.value} yet`);
    })(), F2 = (V) => (() => {
      if (g.storage === g.value) return `${e}[${V}]`;
      if (g.storage === "vec2<u32>" && g.value === "i32") return `i32(${e}[${V}].x)`;
      if (g.storage === "vec2<u32>" && g.value === "u32") return `u32(${e}[${V}].x)`;
      if (g.storage === "u32" && g.value === "vec4<bool>") return `vec4<bool>(bool(${e}[${V}] & 0xFFu), bool(${e}[${V}] & 0xFF00u), bool(${e}[${V}] & 0xFF0000u), bool(${e}[${V}] & 0xFF000000u))`;
      throw new Error(`not supported combination of storage type ${g.storage} and value type ${g.value} yet`);
    })(), me = s < 2 ? "" : `
  fn get_${e}ByIndices(indices: ${g.indices}) -> ${m} {
    return ${F2(`i2o_${e}(indices)`)};
  }`, oe2 = s < 2 ? "" : (() => {
      let V = u.map((X) => `d${X}: u32`).join(", "), O = u.map((X) => `d${X}`).join(", ");
      return `
  fn get_${e}(${V}) -> ${m} {
    return get_${e}ByIndices(${D(O)});
  }`;
    })(), j2 = (...V) => {
      if (V.length !== s) throw new Error(`indices length must be ${s}`);
      let O = V.map(_).join(",");
      return s === 0 ? F2("0u") : s === 1 ? F2(O[0]) : (b.get = true, b.getByIndices = true, b.indicesToOffset = true, `get_${e}(${O})`);
    }, ie = (V) => s < 2 ? F2(V) : (b.getByIndices = true, b.indicesToOffset = true, `get_${e}ByIndices(${V})`), Z = s < 2 ? "" : `
  fn set_${e}ByIndices(indices: ${g.indices}, value: ${m}) {
    ${ne(`i2o_${e}(indices)`, "value")}
  }`, ce = s < 2 ? "" : (() => {
      let V = u.map((X) => `d${X}: u32`).join(", "), O = u.map((X) => `d${X}`).join(", ");
      return `
  fn set_${e}(${V}, value: ${m}) {
    set_${e}ByIndices(${D(O)}, value);
  }`;
    })();
    return { impl: () => {
      let V = [], O = false;
      return b.offsetToIndices && (V.push(T), O = true), b.indicesToOffset && (V.push(I), O = true), b.broadcastedIndicesToOffset && (Object.values(q).forEach((X) => V.push(X)), O = true), b.set && (V.push(ce), O = true), b.setByIndices && (V.push(Z), O = true), b.get && (V.push(oe2), O = true), b.getByIndices && (V.push(me), O = true), !a && O && V.unshift(`const ${x2} = ${g.indices}(${n.join(",")});`, `const ${v} = ${g.indices}(${E.computeStrides(n).join(",")});`), V.join(`
`);
    }, type: g, offsetToIndices: C, indicesToOffset: z2, broadcastedIndicesToOffset: Y, indices: D, indicesGet: R, indicesSet: H, set: (...V) => {
      if (V.length !== s + 1) throw new Error(`indices length must be ${s}`);
      let O = V[s];
      if (typeof O != "string") throw new Error("value must be string");
      let X = V.slice(0, s).map(_).join(",");
      return s === 0 ? ne("0u", O) : s === 1 ? ne(X[0], O) : (b.set = true, b.setByIndices = true, b.indicesToOffset = true, `set_${e}(${X}, ${O})`);
    }, setByOffset: ne, setByIndices: (V, O) => s < 2 ? ne(V, O) : (b.setByIndices = true, b.indicesToOffset = true, `set_${e}ByIndices(${V}, ${O});`), get: j2, getByOffset: F2, getByIndices: ie, usage: r, name: e, strides: v, shape: x2, rank: s };
  }, P = (e, t, n, r = 1) => jr(e, t, n, "input", r), N = (e, t, n, r = 1) => jr(e, t, n, "output", r), as = (e, t, n) => jr(e, t, n, "atomicOutput", 1), Kr = (e, t, n, r = 1) => jr(e, t, n, "internal", r), po = class {
    constructor(t, n) {
      this.normalizedDispatchGroup = t;
      this.limits = n;
      this.internalVariables = [];
      this.variables = [];
      this.uniforms = [];
      this.variableIndex = 0;
    }
    guardAgainstOutOfBoundsWorkgroupSizes(t) {
      return `if (global_idx >= ${typeof t == "number" ? `${t}u` : t}) { return; }`;
    }
    mainStart(t = Bt) {
      let n = typeof t == "number" ? t : t[0], r = typeof t == "number" ? 1 : t[1], o = typeof t == "number" ? 1 : t[2];
      if (n > this.limits.maxComputeWorkgroupSizeX || r > this.limits.maxComputeWorkgroupSizeY || o > this.limits.maxComputeWorkgroupSizeZ) throw new Error(`workgroup size [${n}, ${r}, ${o}] exceeds the maximum workgroup size [${this.limits.maxComputeWorkgroupSizeX}, ${this.limits.maxComputeWorkgroupSizeY}, ${this.limits.maxComputeWorkgroupSizeZ}].`);
      if (n * r * o > this.limits.maxComputeInvocationsPerWorkgroup) throw new Error(`workgroup size [${n}, ${r}, ${o}] exceeds the maximum workgroup invocations ${this.limits.maxComputeInvocationsPerWorkgroup}.`);
      let a = this.normalizedDispatchGroup[1] === 1 && this.normalizedDispatchGroup[2] === 1, s = a ? `@builtin(global_invocation_id) global_id : vec3<u32>,
    @builtin(workgroup_id) workgroup_id : vec3<u32>,
    @builtin(local_invocation_index) local_idx : u32,
    @builtin(local_invocation_id) local_id : vec3<u32>` : `@builtin(global_invocation_id) global_id : vec3<u32>,
                                             @builtin(local_invocation_id) local_id : vec3<u32>,
    @builtin(local_invocation_index) local_idx : u32,
    @builtin(workgroup_id) workgroup_id : vec3<u32>,
    @builtin(num_workgroups) num_workgroups : vec3<u32>`, u = a ? `let global_idx = global_id.x;
         let workgroup_index = workgroup_id.x;` : `let workgroup_index = workgroup_id.z * num_workgroups[0] * num_workgroups[1] +
             workgroup_id.y * num_workgroups[0] + workgroup_id.x;
         let global_idx = workgroup_index * ${n * r * o}u + local_idx;`;
      return `@compute @workgroup_size(${n}, ${r}, ${o})
  fn main(${s}) {
    ${u}
  `;
    }
    appendVariableUniforms(t) {
      t.rank !== 0 && (t.shape.startsWith("uniforms.") && this.uniforms.push({ name: t.shape.replace("uniforms.", ""), type: "u32", length: t.rank }), t.strides.startsWith("uniforms.") && this.uniforms.push({ name: t.strides.replace("uniforms.", ""), type: "u32", length: t.rank }));
    }
    declareVariable(t, n) {
      if (t.usage === "internal") throw new Error("cannot use internal variable with declareVariable(). use registerInternalVariables() instead.");
      this.variables.push(t), this.appendVariableUniforms(t);
      let r = t.usage === "input" ? "read" : "read_write", o = t.usage === "atomicOutput" ? "atomic<i32>" : t.type.storage;
      return `@group(0) @binding(${n}) var<storage, ${r}> ${t.name}: array<${o}>;`;
    }
    declareVariables(...t) {
      return t.map((n) => this.declareVariable(n, this.variableIndex++)).join(`
`);
    }
    registerInternalVariable(t) {
      if (t.usage !== "internal") throw new Error("cannot use input or output variable with registerInternalVariable(). use declareVariables() instead.");
      this.internalVariables.push(t), this.appendVariableUniforms(t);
    }
    registerInternalVariables(...t) {
      return t.forEach((n) => this.registerInternalVariable(n)), this;
    }
    registerUniform(t, n, r = 1) {
      return this.uniforms.push({ name: t, type: n, length: r }), this;
    }
    registerUniforms(t) {
      return this.uniforms = this.uniforms.concat(t), this;
    }
    uniformDeclaration() {
      if (this.uniforms.length === 0) return "";
      let t = [];
      for (let { name: n, type: r, length: o } of this.uniforms) if (o && o > 4) r === "f16" ? t.push(`@align(16) ${n}:array<mat2x4<${r}>, ${Math.ceil(o / 8)}>`) : t.push(`${n}:array<vec4<${r}>, ${Math.ceil(o / 4)}>`);
      else {
        let a = o == null || o === 1 ? r : `vec${o}<${r}>`;
        t.push(`${n}:${a}`);
      }
      return `
      struct Uniforms { ${t.join(", ")} };
      @group(0) @binding(${this.variableIndex}) var<uniform> uniforms: Uniforms;`;
    }
    get additionalImplementations() {
      return this.uniformDeclaration() + this.variables.map((t) => t.impl()).join(`
`) + this.internalVariables.map((t) => t.impl()).join(`
`);
    }
    get variablesInfo() {
      if (this.uniforms.length === 0) return;
      let t = (n) => [12, 10, 1, 6][["u32", "f16", "f32", "i32"].indexOf(n)];
      return this.uniforms.map((n) => [t(n.type), n.length ?? 1]);
    }
  }, ss = (e, t) => new po(e, t);
});
var ym;
var us;
var bm;
var _m;
var wm;
var vm;
var Pe;
var ls;
var ds;
var ct = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  ym = (e, t) => {
    if (!e || e.length !== 1) throw new Error("Transpose requires 1 input.");
    if (t.length !== 0 && t.length !== e[0].dims.length) throw new Error(`perm size ${t.length} does not match input rank ${e[0].dims.length}`);
  }, us = (e, t) => t.length !== 0 ? t : [...new Array(e).keys()].reverse(), bm = (e, t) => E.sortBasedOnPerm(e, us(e.length, t)), _m = (e, t, n, r) => {
    let o = `fn perm(i: ${r.type.indices}) -> ${n.type.indices} {
    var a: ${n.type.indices};`;
    for (let a = 0; a < t; ++a) o += `a[${e[a]}]=i[${a}];`;
    return o += "return a;}";
  }, wm = (e, t) => {
    let n = [], r = [];
    for (let o = 0; o < e.length; ++o) e[o] !== 1 && n.push(e[o]), e[t[o]] !== 1 && r.push(t[o]);
    return { newShape: n, newPerm: r };
  }, vm = (e, t) => {
    let n = 0;
    for (let r = 0; r < e.length; ++r) if (t[e[r]] !== 1) {
      if (e[r] < n) return false;
      n = e[r];
    }
    return true;
  }, Pe = (e, t) => {
    let n = e.dataType, r = e.dims.length, o = us(r, t), a = bm(e.dims, o), s = e.dims, u = a, d = r < 2 || vm(o, e.dims), c;
    if (d) return c = (w) => {
      let x2 = P("input", n, s, 4), v = N("output", n, u, 4);
      return `
  ${w.registerUniform("output_size", "u32").declareVariables(x2, v)}
  ${w.mainStart()}
    ${w.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
    output[global_idx] = input[global_idx];
  }`;
    }, { name: "TransposeCopy", shaderCache: { inputDependencies: ["type"] }, getRunData: () => {
      let w = E.size(a);
      return { outputs: [{ dims: a, dataType: e.dataType }], dispatchGroup: { x: Math.ceil(w / 64 / 4) }, programUniforms: [{ type: 12, data: Math.ceil(w / 4) }] };
    }, getShaderSource: c };
    let { newShape: m, newPerm: f } = wm(e.dims, o), g = E.areEqual(f, [2, 3, 1]), _ = E.areEqual(f, [3, 1, 2]);
    if (m.length === 2 || g || _) {
      s = g ? [m[0], m[1] * m[2]] : _ ? [m[0] * m[1], m[2]] : m, u = [s[1], s[0]];
      let w = 16;
      return c = (x2) => {
        let v = P("a", n, s.length), $ = N("output", n, u.length);
        return `
  ${x2.registerUniform("output_size", "u32").declareVariables(v, $)}
  var<workgroup> tile : array<array<${$.type.value}, ${w + 1}>, ${w}>;
  ${x2.mainStart([w, w, 1])}
    let stride = (uniforms.output_shape[1] - 1) / ${w} + 1;
    let workgroup_id_x = workgroup_index % stride;
    let workgroup_id_y = workgroup_index / stride;
    let input_col = workgroup_id_y * ${w}u + local_id.x;
    let input_row = workgroup_id_x * ${w}u + local_id.y;
    if (input_row < uniforms.a_shape[0] && input_col < uniforms.a_shape[1]) {
      tile[local_id.y][local_id.x] = ${v.getByIndices(`${v.type.indices}(input_row, input_col)`)};
    }
    workgroupBarrier();

    let output_col = workgroup_id_x * ${w}u + local_id.x;
    let output_row = workgroup_id_y * ${w}u + local_id.y;
    if (output_row < uniforms.output_shape[0] && output_col < uniforms.output_shape[1]) {
      ${$.setByIndices(`${$.type.indices}(output_row, output_col)`, "tile[local_id.x][local_id.y]")}
    }
  }`;
      }, { name: "TransposeShared", shaderCache: { inputDependencies: ["type"] }, getRunData: () => {
        let x2 = E.size(a);
        return { outputs: [{ dims: a, dataType: e.dataType }], dispatchGroup: { x: Math.ceil(u[1] / w), y: Math.ceil(u[0] / w) }, programUniforms: [{ type: 12, data: x2 }, ...W(s, u)] };
      }, getShaderSource: c };
    }
    return c = (w) => {
      let x2 = P("a", n, s.length), v = N("output", n, u.length);
      return `
  ${w.registerUniform("output_size", "u32").declareVariables(x2, v)}

  ${_m(o, r, x2, v)}

  ${w.mainStart()}
    ${w.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}

    let indices = ${v.offsetToIndices("global_idx")};
    let aIndices = perm(indices);

    ${v.setByOffset("global_idx", x2.getByIndices("aIndices"))}
  }`;
    }, { name: "Transpose", shaderCache: { hint: `${t}`, inputDependencies: ["rank"] }, getRunData: () => {
      let w = E.size(a);
      return { outputs: [{ dims: a, dataType: e.dataType }], dispatchGroup: { x: Math.ceil(w / 64) }, programUniforms: [{ type: 12, data: w }, ...W(s, u)] };
    }, getShaderSource: c };
  }, ls = (e, t) => {
    ym(e.inputs, t.perm), e.compute(Pe(e.inputs[0], t.perm));
  }, ds = (e) => te({ perm: e.perm });
});
var $m;
var xm;
var Sm;
var Tm;
var Cm;
var Im;
var Am;
var Em;
var km;
var Pm;
var rt;
var cs;
var ps;
var ms;
var fs;
var hs;
var gs;
var ys;
var bs;
var _s;
var ws;
var vs = L(() => {
  "use strict";
  ee();
  ae();
  ue();
  Zr();
  ct();
  $m = { max: "select(bestValue, candidate, candidate > bestValue)", min: "select(bestValue, candidate, candidate < bestValue)", mean: "bestValue + candidate", sum: "bestValue + candidate", prod: "bestValue * candidate", sumSquare: "bestValue + candidate * candidate", logSumExp: "bestValue + exp(candidate)", l1: "bestValue + abs(candidate)", l2: "bestValue + candidate * candidate", logSum: "bestValue + candidate" }, xm = { max: "select(bestValue, candidate, candidate > bestValue)", min: "select(bestValue, candidate, candidate < bestValue)", mean: "bestValue + candidate", sum: "bestValue + candidate", prod: "bestValue * candidate", sumSquare: "bestValue + candidate", logSumExp: "bestValue + candidate", l1: "bestValue + candidate", l2: "bestValue + candidate", logSum: "bestValue + candidate" }, Sm = { max: "_A[offset]", min: "_A[offset]", mean: "0", sum: "0", prod: "1", sumSquare: "0", logSumExp: "0", l1: "0", l2: "0", logSum: "0" }, Tm = { max: "bestValue", min: "bestValue", sum: "bestValue", prod: "bestValue", sumSquare: "bestValue", logSumExp: "log(bestValue)", l1: "bestValue", l2: "sqrt(bestValue)", logSum: "log(bestValue)" }, Cm = (e, t) => {
    let n = [];
    for (let r = t - e; r < t; ++r) n.push(r);
    return n;
  }, Im = (e, t) => {
    let n = [], r = e.length;
    for (let a = 0; a < r; a++) t.indexOf(a) === -1 && n.push(e[a]);
    let o = t.map((a) => e[a]);
    return [n, o];
  }, Am = (e, t) => {
    let n = e.length + t.length, r = [], o = 0;
    for (let a = 0; a < n; a++) t.indexOf(a) === -1 ? r.push(e[o++]) : r.push(1);
    return r;
  }, Em = (e, t) => {
    for (let n = 0; n < e.length; ++n) if (e[e.length - n - 1] !== t - 1 - n) return false;
    return true;
  }, km = (e, t) => {
    let n = [];
    if (!Em(e, t)) {
      for (let r = 0; r < t; ++r) e.indexOf(r) === -1 && n.push(r);
      e.forEach((r) => n.push(r));
    }
    return n;
  }, Pm = (e, t, n, r, o, a, s) => {
    let u = n[0].dims, d = E.size(a), c = E.size(s), m = P("_A", n[0].dataType, u), f = N("output", o, a), g = 64;
    d === 1 && (g = 256);
    let _ = `
          var<workgroup> aBestValues : array<f32, ${g}>;
       `, b = (w) => `
        ${w.registerUniform("reduceSize", "u32").declareVariables(m, f)}
        ${_}
        fn DIV_CEIL(a : u32, b : u32) -> u32 {
          return ((a - 1u) / b + 1u);
         }
         ${w.mainStart(g)}

          let outputIndex = global_idx / ${g};
          let offset = outputIndex * uniforms.reduceSize;

          var bestValue = f32(${Sm[r]});
          let Length = uniforms.reduceSize;
          for (var k = local_idx; k < Length; k = k + ${g}) {
           let candidate = f32(${m.getByOffset("offset + k")});
           bestValue = ${$m[r]};
          }
          aBestValues[local_idx] = bestValue;
          workgroupBarrier();

         var reduceSize = min(Length, ${g}u);
         for (var currentSize = reduceSize / 2u; reduceSize > 1u;
             currentSize = reduceSize / 2u) {
           let interval = DIV_CEIL(reduceSize, 2u);
           if (local_idx < currentSize) {
            let candidate = aBestValues[local_idx + interval];
            bestValue = ${xm[r]};
            aBestValues[local_idx] = bestValue;
           }
           reduceSize = interval;
           workgroupBarrier();
         }

         if (local_idx == 0u) {
          ${f.setByOffset("outputIndex", `${r === "mean" ? `${f.type.storage}(bestValue / f32(uniforms.reduceSize))` : `${f.type.storage}(${Tm[r]})`}`)};
         }
        }`;
    return { name: e, shaderCache: { hint: `${t};${g}`, inputDependencies: ["type"] }, getShaderSource: b, getRunData: () => ({ outputs: [{ dims: a, dataType: o }], dispatchGroup: { x: d }, programUniforms: [{ type: 12, data: c }] }) };
  }, rt = (e, t, n, r) => {
    let o = e.inputs.length === 1 ? n : ho(e.inputs, n), a = o.axes;
    a.length === 0 && !o.noopWithEmptyAxes && (a = e.inputs[0].dims.map((_, b) => b));
    let s = E.normalizeAxes(a, e.inputs[0].dims.length), u = s, d = e.inputs[0], c = km(u, e.inputs[0].dims.length);
    c.length > 0 && (d = e.compute(Pe(e.inputs[0], c), { inputs: [0], outputs: [-1] })[0], u = Cm(u.length, d.dims.length));
    let [m, f] = Im(d.dims, u), g = m;
    o.keepDims && (g = Am(m, s)), e.compute(Pm(t, o.cacheKey, [d], r, e.inputs[0].dataType, g, f), { inputs: [d] });
  }, cs = (e, t) => {
    rt(e, "ReduceMeanShared", t, "mean");
  }, ps = (e, t) => {
    rt(e, "ReduceL1Shared", t, "l1");
  }, ms = (e, t) => {
    rt(e, "ReduceL2Shared", t, "l2");
  }, fs = (e, t) => {
    rt(e, "ReduceLogSumExpShared", t, "logSumExp");
  }, hs = (e, t) => {
    rt(e, "ReduceMaxShared", t, "max");
  }, gs = (e, t) => {
    rt(e, "ReduceMinShared", t, "min");
  }, ys = (e, t) => {
    rt(e, "ReduceProdShared", t, "prod");
  }, bs = (e, t) => {
    rt(e, "ReduceSumShared", t, "sum");
  }, _s = (e, t) => {
    rt(e, "ReduceSumSquareShared", t, "sumSquare");
  }, ws = (e, t) => {
    rt(e, "ReduceLogSumShared", t, "logSum");
  };
});
var nt;
var Om;
var Qr;
var ho;
var ot;
var zm;
var Dm;
var Bm;
var Mm;
var Rm;
var Um;
var Nm;
var Vm;
var Lm;
var Wm;
var it;
var $s;
var xs;
var Ss;
var Ts;
var Cs;
var Is;
var As;
var Es;
var ks;
var Ps;
var Zr = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  vs();
  nt = (e) => {
    if (!e || e.length === 0 || e.length > 2) throw new Error("Reduce op requires 1 or 2 inputs.");
    if (e.length === 2 && e[1].dims.length !== 1) throw new Error("Invalid axes input dims.");
  }, Om = (e) => ["", "", `var value = ${e.getByIndices("input_indices")};`, ""], Qr = (e, t, n, r, o, a, s = false, u = false) => {
    let d = [], c = n[0].dims, m = c.length, f = E.normalizeAxes(o, m), g = !u && f.length === 0;
    c.forEach((x2, v) => {
      g || f.indexOf(v) >= 0 ? s && d.push(1) : d.push(x2);
    });
    let _ = d.length, b = E.size(d);
    return { name: e, shaderCache: t, getShaderSource: (x2) => {
      let v = [], $ = P("_A", n[0].dataType, m), T = N("output", a, _), C = r($, T, f), A = C[2];
      for (let I = 0, z2 = 0; I < m; I++) g || f.indexOf(I) >= 0 ? (s && z2++, A = `for(var j${I}: u32 = 0; j${I} < ${c[I]}; j${I}++) {
                  ${C[2].includes("last_index") ? `let last_index = j${I};` : ""}
                  ${$.indicesSet("input_indices", I, `j${I}`)}
                  ${A}
                }`) : (v.push(`${$.indicesSet("input_indices", I, T.indicesGet("output_indices", z2))};`), z2++);
      return `

        ${x2.registerUniform("output_size", "u32").declareVariables($, T)}

        ${x2.mainStart()}
          ${x2.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
          var input_indices: ${$.type.indices};
          let output_indices = ${T.offsetToIndices("global_idx")};

          ${v.join(`
`)}
          ${C[0]}       // init ops for reduce max/min
          ${C[1]}
          ${A}
          ${C[3]}
          ${C.length === 4 ? T.setByOffset("global_idx", "value") : C.slice(4).join(`
`)}
        }`;
    }, getRunData: () => ({ outputs: [{ dims: d, dataType: a }], dispatchGroup: { x: Math.ceil(b / 64) }, programUniforms: [{ type: 12, data: b }, ...W(c, d)] }) };
  }, ho = (e, t) => {
    let n = [];
    return e[1].dims[0] > 0 && e[1].getBigInt64Array().forEach((r) => n.push(Number(r))), te({ axes: n, keepDims: t.keepDims, noopWithEmptyAxes: t.noopWithEmptyAxes });
  }, ot = (e, t, n, r) => {
    let o = e.inputs, a = o.length === 1 ? n : ho(o, n);
    e.compute(Qr(t, { hint: a.cacheKey, inputDependencies: ["rank"] }, [o[0]], a.noopWithEmptyAxes && a.axes.length === 0 ? Om : r, a.axes, o[0].dataType, a.keepDims, a.noopWithEmptyAxes), { inputs: [0] });
  }, zm = (e, t) => {
    nt(e.inputs), ot(e, "ReduceLogSum", t, (r, o) => [`var value = ${o.type.storage}(0);`, "", `value += ${r.getByIndices("input_indices")};`, "value = log(value);"]);
  }, Dm = (e, t) => {
    nt(e.inputs), ot(e, "ReduceL1", t, (r, o) => [`var value = ${o.type.storage}(0);`, "", `value += abs(${r.getByIndices("input_indices")});`, ""]);
  }, Bm = (e, t) => {
    nt(e.inputs), ot(e, "ReduceL2", t, (r, o) => [`var t = ${o.type.value}(0); var value = ${o.type.value}(0);`, "", `t = ${r.getByIndices("input_indices")}; value += (t * t);`, "value = sqrt(value);"]);
  }, Mm = (e, t) => {
    nt(e.inputs), ot(e, "ReduceLogSumExp", t, (r, o) => [`var value = ${o.type.storage}(0);`, "", `value += exp(${r.getByIndices("input_indices")});`, "value = log(value);"]);
  }, Rm = (e, t) => {
    nt(e.inputs), ot(e, "ReduceMax", t, (r, o, a) => {
      let s = [];
      for (let u = 0; u < r.rank; u++) (a.indexOf(u) >= 0 || a.length === 0) && s.push(r.indicesSet("input_indices", u, 0));
      return [`${s.join(`
`)}`, `var value = ${r.getByIndices("input_indices")};`, `value = max(value, ${r.getByIndices("input_indices")});`, ""];
    });
  }, Um = (e, t) => {
    nt(e.inputs), ot(e, "ReduceMean", t, (r, o, a) => {
      let s = 1;
      for (let u = 0; u < r.rank; u++) (a.indexOf(u) >= 0 || a.length === 0) && (s *= e.inputs[0].dims[u]);
      return ["var sum = f32(0);", "", `sum += f32(${r.getByIndices("input_indices")});`, `let value = ${o.type.value}(sum / ${s});`];
    });
  }, Nm = (e, t) => {
    nt(e.inputs), ot(e, "ReduceMin", t, (r, o, a) => {
      let s = [];
      for (let u = 0; u < r.rank; u++) (a.indexOf(u) >= 0 || a.length === 0) && s.push(`input_indices[${u}] = 0;`);
      return [`${s.join(`
`)}`, `var value = ${r.getByIndices("input_indices")};`, `value = min(value, ${r.getByIndices("input_indices")});`, ""];
    });
  }, Vm = (e, t) => {
    nt(e.inputs), ot(e, "ReduceProd", t, (r, o) => [`var value = ${o.type.storage}(1);`, "", `value *= ${r.getByIndices("input_indices")};`, ""]);
  }, Lm = (e, t) => {
    nt(e.inputs), ot(e, "ReduceSum", t, (r, o) => [`var value = ${o.type.storage}(0);`, "", `value += ${r.getByIndices("input_indices")};`, ""]);
  }, Wm = (e, t) => {
    nt(e.inputs), ot(e, "ReduceSumSquare", t, (r, o) => [`var t = ${o.type.value}(0); var value = ${o.type.value}(0);`, "", `t = ${r.getByIndices("input_indices")}; value += t * t;`, ""]);
  }, it = (e, t, n) => {
    if (t.length === 0) return n;
    let r = 1, o = 1;
    for (let a = 0; a < t.length; a++) t.indexOf(a) === -1 ? r *= e[a] : o *= e[a];
    return o < 32 && r > 1024;
  }, $s = (e, t) => {
    it(e.inputs[0].dims, t.axes, t.noopWithEmptyAxes) ? Um(e, t) : cs(e, t);
  }, xs = (e, t) => {
    it(e.inputs[0].dims, t.axes, t.noopWithEmptyAxes) ? Dm(e, t) : ps(e, t);
  }, Ss = (e, t) => {
    it(e.inputs[0].dims, t.axes, t.noopWithEmptyAxes) ? Bm(e, t) : ms(e, t);
  }, Ts = (e, t) => {
    it(e.inputs[0].dims, t.axes, t.noopWithEmptyAxes) ? Mm(e, t) : fs(e, t);
  }, Cs = (e, t) => {
    it(e.inputs[0].dims, t.axes, t.noopWithEmptyAxes) ? Rm(e, t) : hs(e, t);
  }, Is = (e, t) => {
    it(e.inputs[0].dims, t.axes, t.noopWithEmptyAxes) ? Nm(e, t) : gs(e, t);
  }, As = (e, t) => {
    it(e.inputs[0].dims, t.axes, t.noopWithEmptyAxes) ? Vm(e, t) : ys(e, t);
  }, Es = (e, t) => {
    it(e.inputs[0].dims, t.axes, t.noopWithEmptyAxes) ? Lm(e, t) : bs(e, t);
  }, ks = (e, t) => {
    it(e.inputs[0].dims, t.axes, t.noopWithEmptyAxes) ? Wm(e, t) : _s(e, t);
  }, Ps = (e, t) => {
    it(e.inputs[0].dims, t.axes, t.noopWithEmptyAxes) ? zm(e, t) : ws(e, t);
  };
});
var Os;
var zs;
var Ds;
var go;
var Bs = L(() => {
  "use strict";
  ee();
  Se();
  Zr();
  Os = (e) => {
    if (!e || e.length === 0 || e.length > 2) throw new Error("ArgMinMaxOp op requires 1 or 2 inputs.");
    if (e[0].dataType !== 1) throw new Error("Invalid input type.");
  }, zs = (e, t) => {
    Os(e.inputs);
    let n = (r, o, a) => {
      let s = [];
      for (let u = 0; u < r.rank; u++) (a.indexOf(u) >= 0 || a.length === 0) && s.push(`input_indices[${u}] = 0;`);
      return [`${s.join(`
`)}`, `var value = ${r.getByIndices("input_indices")};
var best_index : i32 = 0;`, `if (${r.getByIndices("input_indices")} ${t.selectLastIndex > 0 ? "<=" : "<"} value) {
         value = ${r.getByIndices("input_indices")};
         best_index = i32(last_index);
       }`, "", o.setByOffset("global_idx", "best_index")];
    };
    e.compute(Qr("ArgMin", { hint: t.cacheKey, inputDependencies: ["rank"] }, [e.inputs[0]], n, [t.axis], 7, t.keepDims), { inputs: [0] });
  }, Ds = (e, t) => {
    Os(e.inputs);
    let n = (r, o, a) => {
      let s = [];
      for (let u = 0; u < r.rank; u++) (a.indexOf(u) >= 0 || a.length === 0) && s.push(`input_indices[${u}] = 0;`);
      return [`${s.join(`
`)}`, `var value = ${r.getByIndices("input_indices")};
var best_index : i32 = 0;`, `if (${r.getByIndices("input_indices")} ${t.selectLastIndex > 0 ? ">=" : ">"} value) {
         value = ${r.getByIndices("input_indices")};
         best_index = i32(last_index);
       }`, "", o.setByOffset("global_idx", "best_index")];
    };
    e.compute(Qr("argMax", { hint: t.cacheKey, inputDependencies: ["rank"] }, [e.inputs[0]], n, [t.axis], 7, t.keepDims), { inputs: [0] });
  }, go = (e) => te(e);
});
var Gm;
var yo;
var Hm;
var Fm;
var qm;
var Ht;
var jm;
var Ms;
var Yr = L(() => {
  "use strict";
  ee();
  ae();
  qr();
  ue();
  Gm = (e, t) => {
    let n = e[0], r = e[1], o = e[2], a = e[3], s = e[4], u = e[5];
    if (s && u) throw new Error("Attention cannot have both past and attention_bias");
    if (n.dims.length !== 3) throw new Error('Input "input" must have 3 dimensions');
    let d = n.dims[0], c = n.dims[1], m = n.dims[2];
    if (o.dims.length !== 1) throw new Error('Input "bias" is expected to have 1 dimensions');
    if (r.dims.length !== 2) throw new Error('Input "weights" is expected to have 2 dimensions');
    if (r.dims[0] !== m) throw new Error("Input 1 dimension 0 should have same length as dimension 2 of input 0");
    if (o.dims[0] !== r.dims[1]) throw new Error('Input "bias" dimension 0 should have same length as dimension 1 of input "weights"');
    let f = o.dims[0] / 3, g = f, _ = g;
    if (t.qkvHiddenSizes.length > 0) {
      if (t.qkvHiddenSizes.length !== 3) throw new Error("qkv_hidden_sizes attribute should have 3 elements");
      for (let T of t.qkvHiddenSizes) if (T % t.numHeads !== 0) throw new Error("qkv_hidden_sizes should be divisible by num_heads");
      f = t.qkvHiddenSizes[0], g = t.qkvHiddenSizes[1], _ = t.qkvHiddenSizes[2];
    }
    let b = c;
    if (f !== g) throw new Error("qkv_hidden_sizes first element should be same as the second");
    if (o.dims[0] !== f + g + _) throw new Error('Input "bias" dimension 0 should have same length as sum of Q/K/V hidden sizes');
    let w = 0;
    if (s) {
      if (g !== _) throw new Error('Input "past" expect k_hidden_size == v_hidden_size');
      if (s.dims.length !== 5) throw new Error('Input "past" must have 5 dimensions');
      if (s.dims[0] !== 2) throw new Error('Input "past" first dimension must be 2');
      if (s.dims[1] !== d) throw new Error('Input "past" second dimension must be batch_size');
      if (s.dims[2] !== t.numHeads) throw new Error('Input "past" third dimension must be num_heads');
      if (s.dims[4] !== g / t.numHeads) throw new Error('Input "past" fifth dimension must be k_hidden_size / num_heads');
      t.pastPresentShareBuffer || (w = s.dims[3]);
    }
    let x2 = b + w, v = -1, $ = 0;
    if (a) throw new Error("Mask not supported");
    if (s) throw new Error("past is not supported");
    if (u) {
      if (u.dims.length !== 4) throw new Error('Input "attention_bias" must have 4 dimensions');
      if (u.dims[0] !== d || u.dims[1] !== t.numHeads || u.dims[2] !== c || u.dims[3] !== x2) throw new Error('Expect "attention_bias" shape (batch_size, num_heads, sequence_length, total_sequence_length)');
    }
    return { batchSize: d, sequenceLength: c, pastSequenceLength: w, kvSequenceLength: b, totalSequenceLength: x2, maxSequenceLength: v, inputHiddenSize: m, hiddenSize: f, vHiddenSize: _, headSize: Math.floor(f / t.numHeads), vHeadSize: Math.floor(_ / t.numHeads), numHeads: t.numHeads, isUnidirectional: false, pastPresentShareBuffer: false, maskFilterValue: t.maskFilterValue, maskType: $, scale: t.scale, broadcastResPosBias: false, passPastInKv: false, qkvFormat: 1 };
  }, yo = (e, t, n) => t && e ? `
      let total_sequence_length_input = u32(${t.getByOffset("0")});
      let present_sequence_length = max(total_sequence_length_input, uniforms.past_sequence_length);
      let is_subsequent_prompt: bool = sequence_length > 1 && sequence_length != total_sequence_length_input;
      let is_first_prompt: bool = is_subsequent_prompt == false && sequence_length == total_sequence_length_input;
      total_sequence_length = u32(${e?.getByOffset("batchIdx")}) + 1;
      var past_sequence_length: u32 = 0;
      if (is_first_prompt == false) {
        past_sequence_length = total_sequence_length - sequence_length;
      }
       ` : `
    ${n ? "let past_sequence_length = uniforms.past_sequence_length" : ""};
    let present_sequence_length = total_sequence_length;
    `, Hm = (e, t, n, r, o, a, s, u) => {
    let d = he(s ? 1 : a), c = 64, m = a / d;
    m < c && (c = 32);
    let f = Math.ceil(a / d / c), g = [{ type: 12, data: t }, { type: 12, data: n }, { type: 12, data: r }, { type: 12, data: o }, { type: 12, data: m }, { type: 12, data: f }], _ = ve(e.dataType, d), b = ke(1, d), w = ["type"];
    s && w.push("type"), u && w.push("type");
    let x2 = (v) => {
      let $ = N("x", e.dataType, e.dims, d), T = [$], C = s ? P("seq_lens", s.dataType, s.dims) : void 0;
      C && T.push(C);
      let A = u ? P("total_sequence_length_input", u.dataType, u.dims) : void 0;
      A && T.push(A);
      let I = ke(e.dataType), z2 = [{ name: "batch_size", type: "u32" }, { name: "num_heads", type: "u32" }, { name: "past_sequence_length", type: "u32" }, { name: "sequence_length", type: "u32" }, { name: "total_sequence_length", type: "u32" }, { name: "elements_per_thread", type: "u32" }];
      return `
  var<workgroup> thread_max: array<f32, ${c}>;
  var<workgroup> thread_sum: array<f32, ${c}>;
  ${v.registerUniforms(z2).declareVariables(...T)}
  ${v.mainStart([c, 1, 1])}
    let batchIdx = workgroup_id.z / uniforms.num_heads;
    let headIdx = workgroup_id.z % uniforms.num_heads;
    let sequence_length = uniforms.sequence_length;
    var total_sequence_length = uniforms.total_sequence_length;
    ${yo(C, A, false)}
    let local_offset = local_idx * uniforms.elements_per_thread;
    let offset = (global_idx / ${c}) * uniforms.total_sequence_length + local_offset;
    let seq_causal_length = ${s ? "u32(past_sequence_length + workgroup_id.y + 1)" : "total_sequence_length"};
    var thread_max_vector = ${b}(-3.402823e+38f);
    for (var i: u32 = 0; i < uniforms.elements_per_thread && i + local_offset < seq_causal_length; i++) {
      thread_max_vector = max(${b}(x[offset + i]), thread_max_vector);
    }
    thread_max[local_idx] = ${(() => {
        switch (d) {
          case 1:
            return "thread_max_vector";
          case 2:
            return "max(thread_max_vector.x, thread_max_vector.y)";
          case 4:
            return "max(max(thread_max_vector.x, thread_max_vector.y), max(thread_max_vector.z, thread_max_vector.w))";
          default:
            throw new Error(`Unsupported components: ${d}`);
        }
      })()};
    workgroupBarrier();

    var max_value =  f32(-3.402823e+38f);
    for (var i = 0u; i < ${c}; i++) {
      max_value = max(thread_max[i], max_value);
    }

    var sum_vector = ${b}(0);
    for (var i: u32 = 0; i < uniforms.elements_per_thread && i + local_offset < seq_causal_length; i++) {
      sum_vector += exp(${b}(x[offset + i]) - max_value);
    }
    thread_sum[local_idx] = ${(() => {
        switch (d) {
          case 1:
            return "sum_vector";
          case 2:
            return "sum_vector.x + sum_vector.y";
          case 4:
            return "sum_vector.x + sum_vector.y + sum_vector.z + sum_vector.w";
          default:
            throw new Error(`Unsupported components: ${d}`);
        }
      })()};
    workgroupBarrier();

    var sum: f32 = 0;
    for (var i = 0u; i < ${c}; i++) {
      sum += thread_sum[i];
    }

    if (sum == 0) {
      for (var i: u32 = 0; i < uniforms.elements_per_thread && i + local_offset < seq_causal_length; i++) {
        x[offset + i] = ${$.type.value}(${I}(1.0) / ${I}(seq_causal_length));
      }
    } else {
      for (var i: u32 = 0; i < uniforms.elements_per_thread && i + local_offset < seq_causal_length; i++) {
        var f32input = ${b}(x[offset + i]);
        x[offset + i] = ${$.type.value}(exp(f32input - max_value) / sum);
      }
    }
      ${s ? `
        for (var total_seq_id: u32 = seq_causal_length; total_seq_id + local_offset < uniforms.total_sequence_length; total_seq_id++) {
          x[offset + total_seq_id] = ${$.type.value}(${I}(0));
        }` : ""};
  }`;
    };
    return { name: "AttentionProbsSoftmax", shaderCache: { hint: `${c};${_};${d}`, inputDependencies: w }, getShaderSource: x2, getRunData: () => ({ outputs: [], dispatchGroup: { x: 1, y: o, z: t * n }, programUniforms: g }) };
  }, Fm = (e, t, n, r, o, a, s, u, d) => {
    let c = s + a.kvSequenceLength, m = [a.batchSize, a.numHeads, a.sequenceLength, c], f = e > 1 && r, g = a.kvNumHeads ? a.kvNumHeads : a.numHeads, _ = f ? [a.batchSize, g, c, a.headSize] : void 0, b = a.nReps ? a.nReps : 1, w = a.scale === 0 ? 1 / Math.sqrt(a.headSize) : a.scale, x2 = he(a.headSize), v = a.headSize / x2, $ = 12, T = { x: Math.ceil(c / $), y: Math.ceil(a.sequenceLength / $), z: a.batchSize * a.numHeads }, C = [{ type: 12, data: a.sequenceLength }, { type: 12, data: v }, { type: 12, data: c }, { type: 12, data: a.numHeads }, { type: 12, data: a.headSize }, { type: 1, data: w }, { type: 12, data: s }, { type: 12, data: a.kvSequenceLength }, { type: 12, data: b }], A = f && r && E.size(r.dims) > 0, I = ["type", "type"];
    A && I.push("type"), o && I.push("type"), u && I.push("type"), d && I.push("type");
    let z2 = [{ dims: m, dataType: t.dataType, gpuDataType: 0 }];
    f && z2.push({ dims: _, dataType: t.dataType, gpuDataType: 0 });
    let D = (R) => {
      let H = P("q", t.dataType, t.dims, x2), q = P("key", n.dataType, n.dims, x2), Y = [H, q];
      if (A) {
        let Z = P("past_key", r.dataType, r.dims, x2);
        Y.push(Z);
      }
      o && Y.push(P("attention_bias", o.dataType, o.dims));
      let ne = u ? P("seq_lens", u.dataType, u.dims) : void 0;
      ne && Y.push(ne);
      let F2 = d ? P("total_sequence_length_input", d.dataType, d.dims) : void 0;
      F2 && Y.push(F2);
      let me = N("output", t.dataType, m), oe2 = [me];
      f && oe2.push(N("present_key", t.dataType, _, x2));
      let j2 = ke(1, x2), ie = [{ name: "M", type: "u32" }, { name: "K", type: "u32" }, { name: "N", type: "u32" }, { name: "num_heads", type: "u32" }, { name: "head_size", type: "u32" }, { name: "alpha", type: "f32" }, { name: "past_sequence_length", type: "u32" }, { name: "kv_sequence_length", type: "u32" }, { name: "n_reps", type: "u32" }];
      return `
  const TILE_SIZE = ${$}u;

  var<workgroup> tileQ: array<${H.type.storage}, ${$ * $}>;
  var<workgroup> tileK: array<${H.type.storage}, ${$ * $}>;
  ${R.registerUniforms(ie).declareVariables(...Y, ...oe2)}
  ${R.mainStart([$, $, 1])}
    // x holds the N and y holds the M
    let headIdx = workgroup_id.z % uniforms.num_heads;
    let kvHeadIdx = ${b === 1 ? "headIdx" : "headIdx / uniforms.n_reps"};
    let kv_num_heads = ${b === 1 ? "uniforms.num_heads" : "uniforms.num_heads / uniforms.n_reps"};
    let batchIdx = workgroup_id.z / uniforms.num_heads;
    let m = workgroup_id.y * TILE_SIZE;
    let n = workgroup_id.x * TILE_SIZE;
    let sequence_length = uniforms.M;
    var total_sequence_length = uniforms.N;
    ${yo(ne, F2, true)}
    let absKvHeadIdx = batchIdx * kv_num_heads + kvHeadIdx;
    let qOffset = workgroup_id.z * uniforms.M * uniforms.K + m * uniforms.K;
    ${A && f ? "let pastKeyOffset = absKvHeadIdx * uniforms.past_sequence_length * uniforms.K;" : ""};
    let kOffset = absKvHeadIdx * uniforms.kv_sequence_length * uniforms.K;
    ${f ? "let presentKeyOffset = absKvHeadIdx * uniforms.N * uniforms.K;" : ""}
    var value = ${j2}(0);
    for (var w: u32 = 0u; w < uniforms.K; w += TILE_SIZE) {
      if (global_id.y < uniforms.M && w + local_id.x < uniforms.K) {
        tileQ[TILE_SIZE * local_id.y + local_id.x] = q[qOffset + local_id.y * uniforms.K + w + local_id.x];
      }
      if (n + local_id.y < uniforms.N && w + local_id.x < uniforms.K) {
        var idx = TILE_SIZE * local_id.y + local_id.x;
      ${A && f ? `
              if (n + local_id.y < past_sequence_length) {
                tileK[idx] = past_key[pastKeyOffset + (n + local_id.y) * uniforms.K + w + local_id.x];
              } else if (n + local_id.y - past_sequence_length < uniforms.kv_sequence_length) {
                tileK[idx] = key[kOffset + (n + local_id.y - past_sequence_length) * uniforms.K + w + local_id.x];
              }` : `
          if (n + local_id.y < uniforms.kv_sequence_length) {
            tileK[idx] = key[kOffset + (n + local_id.y) * uniforms.K + w + local_id.x];
          }`}
      ${f ? `if (n + local_id.y < present_sequence_length) {
        present_key[presentKeyOffset + (n + local_id.y) * uniforms.K + w + local_id.x] = tileK[idx];
      }` : ""}
      }
      workgroupBarrier();

      for (var k: u32 = 0u; k < TILE_SIZE && w+k < uniforms.K; k++) {
          value += ${j2}(tileQ[TILE_SIZE * local_id.y + k] * tileK[TILE_SIZE * local_id.x + k]);
      }

      workgroupBarrier();
    }

    if (global_id.y < uniforms.M && global_id.x < total_sequence_length) {
      let headOffset = workgroup_id.z * uniforms.M * uniforms.N;
      let outputIdx = headOffset + global_id.y * uniforms.N + global_id.x;
      var sum: f32 = ${(() => {
        switch (x2) {
          case 1:
            return "value";
          case 2:
            return "value.x + value.y";
          case 4:
            return "value.x + value.y + value.z + value.w";
          default:
            throw new Error(`Unsupported components: ${x2}`);
        }
      })()};
        output[outputIdx] = ${me.type.value} (sum * uniforms.alpha) + ${o ? "attention_bias[outputIdx]" : "0.0"};
    }
  }`;
    };
    return { name: "AttentionProbs", shaderCache: { hint: `${x2};${o !== void 0};${r !== void 0};${e}`, inputDependencies: I }, getRunData: () => ({ outputs: z2, dispatchGroup: T, programUniforms: C }), getShaderSource: D };
  }, qm = (e, t, n, r, o, a, s = void 0, u = void 0) => {
    let d = a + o.kvSequenceLength, c = o.nReps ? o.nReps : 1, m = o.vHiddenSize * c, f = e > 1 && r, g = o.kvNumHeads ? o.kvNumHeads : o.numHeads, _ = f ? [o.batchSize, g, d, o.headSize] : void 0, b = [o.batchSize, o.sequenceLength, m], w = 12, x2 = { x: Math.ceil(o.vHeadSize / w), y: Math.ceil(o.sequenceLength / w), z: o.batchSize * o.numHeads }, v = [{ type: 12, data: o.sequenceLength }, { type: 12, data: d }, { type: 12, data: o.vHeadSize }, { type: 12, data: o.numHeads }, { type: 12, data: o.headSize }, { type: 12, data: m }, { type: 12, data: a }, { type: 12, data: o.kvSequenceLength }, { type: 12, data: c }], $ = f && r && E.size(r.dims) > 0, T = ["type", "type"];
    $ && T.push("type"), s && T.push("type"), u && T.push("type");
    let C = [{ dims: b, dataType: t.dataType, gpuDataType: 0 }];
    f && C.push({ dims: _, dataType: t.dataType, gpuDataType: 0 });
    let A = (I) => {
      let z2 = P("probs", t.dataType, t.dims), D = P("v", n.dataType, n.dims), R = [z2, D];
      $ && R.push(P("past_value", r.dataType, r.dims));
      let H = s ? P("seq_lens", s.dataType, s.dims) : void 0;
      s && R.push(H);
      let q = u ? P("total_sequence_length_input", u.dataType, u.dims) : void 0;
      u && R.push(q);
      let ne = [N("output", t.dataType, b)];
      f && ne.push(N("present_value", t.dataType, _));
      let F2 = [{ name: "M", type: "u32" }, { name: "K", type: "u32" }, { name: "N", type: "u32" }, { name: "num_heads", type: "u32" }, { name: "head_size", type: "u32" }, { name: "v_hidden_size", type: "u32" }, { name: "past_sequence_length", type: "u32" }, { name: "kv_sequence_length", type: "u32" }, { name: "n_reps", type: "u32" }];
      return `
  const TILE_SIZE = ${w}u;
  var<workgroup> tileQ: array<${z2.type.value}, ${w * w}>;
  var<workgroup> tileV: array<${z2.type.value}, ${w * w}>;
  ${I.registerUniforms(F2).declareVariables(...R, ...ne)}
  ${I.mainStart([w, w, 1])}
   let headIdx = workgroup_id.z % uniforms.num_heads;
   let batchIdx = workgroup_id.z / uniforms.num_heads;
   let kvHeadIdx = ${c === 1 ? "headIdx" : "headIdx / uniforms.n_reps"};
   let kv_num_heads = ${c === 1 ? "uniforms.num_heads" : "uniforms.num_heads / uniforms.n_reps"};
   let m = global_id.y;
   let n = global_id.x;
   let sequence_length = uniforms.M;
   var total_sequence_length = uniforms.K;
   ${yo(H, q, true)}
   let offsetA = workgroup_id.z * uniforms.M * uniforms.K + m * uniforms.K;
   let absKvHeadIdx = batchIdx * kv_num_heads + kvHeadIdx; // kvHeadIdx is relative to the batch
   ${$ && f ? "let pastValueOffset = absKvHeadIdx * uniforms.N * uniforms.past_sequence_length + n;" : ""};
   let vOffset = absKvHeadIdx * uniforms.N * uniforms.kv_sequence_length + n;
   ${f ? "let presentValueOffset = absKvHeadIdx * uniforms.N * uniforms.K + n;" : ""}
   var value = ${z2.type.storage}(0);
   for (var w: u32 = 0u; w < uniforms.K; w += TILE_SIZE) {
      if (m < uniforms.M && w + local_id.x < uniforms.K) {
        tileQ[TILE_SIZE * local_id.y + local_id.x] = probs[offsetA + w + local_id.x];
      }
      if (n < uniforms.N && w + local_id.y < uniforms.K) {
        var idx = TILE_SIZE * local_id.y + local_id.x;
        ${$ && f ? `
        if (w + local_id.y < past_sequence_length) {
          tileV[idx] = past_value[pastValueOffset + (w + local_id.y) * uniforms.N];
        } else if (w + local_id.y - past_sequence_length < uniforms.kv_sequence_length) {
          tileV[idx] = v[vOffset + (w + local_id.y - past_sequence_length) * uniforms.N];
        }
      ` : `
            if (w + local_id.y < uniforms.kv_sequence_length) {
              tileV[idx] = v[vOffset + (w + local_id.y) * uniforms.N];
            }`}
        ${f ? `
            if (w + local_id.y < present_sequence_length) {
          present_value[presentValueOffset + (w + local_id.y) * uniforms.N] = tileV[idx];
        }` : ""}
      }
     workgroupBarrier();
     for (var k: u32 = 0u; k < TILE_SIZE && w+k < total_sequence_length; k++) {
       value += tileQ[TILE_SIZE * local_id.y + k] * tileV[TILE_SIZE * k + local_id.x];
     }
     workgroupBarrier();
   }

   // we need to transpose output from BNSH_v to BSND_v
   if (m < uniforms.M && n < uniforms.N) {
     let outputIdx = batchIdx * uniforms.M * uniforms.v_hidden_size + m * uniforms.v_hidden_size
       + headIdx * uniforms.N + n;
     output[outputIdx] = value;
   }
  }`;
    };
    return { name: "AttentionScore", shaderCache: { hint: `${r !== void 0};${e}`, inputDependencies: T }, getRunData: () => ({ outputs: C, dispatchGroup: x2, programUniforms: v }), getShaderSource: A };
  }, Ht = (e, t, n, r, o, a, s, u, d, c, m = void 0, f = void 0) => {
    let g = Math.min(e.outputCount, 1 + (s ? 1 : 0) + (u ? 1 : 0)), _ = g > 1 ? c.pastSequenceLength : 0, b = _ + c.kvSequenceLength, w = d && E.size(d.dims) > 0 ? d : void 0, x2 = [t, n];
    g > 1 && s && E.size(s.dims) > 0 && x2.push(s), w && x2.push(w), m && x2.push(m), f && x2.push(f);
    let v = e.compute(Fm(g, t, n, s, w, c, _, m, f), { inputs: x2, outputs: g > 1 ? [-1, 1] : [-1] })[0];
    e.compute(Hm(v, c.batchSize, c.numHeads, _, c.sequenceLength, b, m, f), { inputs: m && f ? [v, m, f] : [v], outputs: [] });
    let $ = [v, r];
    g > 1 && u && E.size(u.dims) > 0 && $.push(u), m && $.push(m), f && $.push(f), e.compute(qm(g, v, r, u, c, _, m, f), { inputs: $, outputs: g > 1 ? [0, 2] : [0] });
  }, jm = (e, t) => {
    let n = [t.batchSize, t.numHeads, t.sequenceLength, t.headSize], r = t.sequenceLength, o = t.inputHiddenSize, a = t.headSize, s = 12, u = { x: Math.ceil(t.headSize / s), y: Math.ceil(t.sequenceLength / s), z: t.batchSize * t.numHeads }, d = [e.inputs[0], e.inputs[1], e.inputs[2]], c = [{ type: 12, data: r }, { type: 12, data: o }, { type: 12, data: a }, { type: 12, data: t.numHeads }, { type: 12, data: t.headSize }, { type: 12, data: t.hiddenSize }, { type: 12, data: t.hiddenSize + t.hiddenSize + t.vHiddenSize }], m = (f) => {
      let g = N("output_q", d[0].dataType, n), _ = N("output_k", d[0].dataType, n), b = N("output_v", d[0].dataType, n), w = P("input", d[0].dataType, d[0].dims), x2 = P("weight", d[1].dataType, d[1].dims), v = P("bias", d[2].dataType, d[2].dims), $ = w.type.storage, T = [{ name: "M", type: "u32" }, { name: "K", type: "u32" }, { name: "N", type: "u32" }, { name: "num_heads", type: "u32" }, { name: "head_size", type: "u32" }, { name: "hidden_size", type: "u32" }, { name: "ldb", type: "u32" }];
      return `
  const TILE_SIZE = ${s}u;
  var<workgroup> tileInput: array<${$}, ${s * s}>;
  var<workgroup> tileWeightQ: array<${$}, ${s * s}>;
  var<workgroup> tileWeightK: array<${$}, ${s * s}>;
  var<workgroup> tileWeightV: array<${$}, ${s * s}>;
  ${f.registerUniforms(T).declareVariables(w, x2, v, g, _, b)}
  ${f.mainStart([s, s, 1])}
    let batchIndex = workgroup_id.z / uniforms.num_heads;
    let headNumber = workgroup_id.z % uniforms.num_heads;
    let m = global_id.y;
    let n = global_id.x;

    let inputOffset = batchIndex * (uniforms.M * uniforms.K) + m * uniforms.K;
    let biasOffsetQ = headNumber * uniforms.head_size;
    let biasOffsetK = uniforms.hidden_size + biasOffsetQ;
    let biasOffsetV = uniforms.hidden_size + biasOffsetK;

    var valueQ = ${$}(0);
    var valueK = ${$}(0);
    var valueV = ${$}(0);
    for (var w: u32 = 0u; w < uniforms.K; w += TILE_SIZE) {
      if (m < uniforms.M && w + local_id.x < uniforms.K) {
        tileInput[TILE_SIZE * local_id.y + local_id.x] = input[inputOffset + w + local_id.x];
      }
      if (n < uniforms.N && w + local_id.y < uniforms.K) {
        let offset = n + (w + local_id.y) * uniforms.ldb;
        tileWeightQ[TILE_SIZE * local_id.y + local_id.x] = weight[biasOffsetQ + offset];
        tileWeightK[TILE_SIZE * local_id.y + local_id.x] = weight[biasOffsetK + offset];
        tileWeightV[TILE_SIZE * local_id.y + local_id.x] = weight[biasOffsetV + offset];
      }
      workgroupBarrier();
      for (var k: u32 = 0u; k<TILE_SIZE && w+k < uniforms.K; k++) {
        let inputTileOffset = TILE_SIZE * local_id.y + k;
        let weightTileOffset = TILE_SIZE * k + local_id.x;
        valueQ += tileInput[inputTileOffset] * tileWeightQ[weightTileOffset];
        valueK += tileInput[inputTileOffset] * tileWeightK[weightTileOffset];
        valueV += tileInput[inputTileOffset] * tileWeightV[weightTileOffset];
      }

      workgroupBarrier();
    }

    let headOffset = (m * uniforms.N + n) % uniforms.head_size;
    valueQ += bias[headOffset + biasOffsetQ];
    valueK += bias[headOffset + biasOffsetK];
    valueV += bias[headOffset + biasOffsetV];

    let offset = workgroup_id.z * uniforms.M * uniforms.N;
    if (m < uniforms.M && n < uniforms.N) {
      let outputIdx = offset + m * uniforms.N + n;
      output_q[outputIdx] = valueQ;
      output_k[outputIdx] = valueK;
      output_v[outputIdx] = valueV;
    }
  }`;
    };
    return e.compute({ name: "AttentionPrepare", shaderCache: { inputDependencies: ["type", "type", "type"] }, getRunData: () => ({ outputs: [{ dims: n, dataType: e.inputs[0].dataType, gpuDataType: 0 }, { dims: n, dataType: e.inputs[0].dataType, gpuDataType: 0 }, { dims: n, dataType: e.inputs[0].dataType, gpuDataType: 0 }], dispatchGroup: u, programUniforms: c }), getShaderSource: m }, { inputs: d, outputs: [-1, -1, -1] });
  }, Ms = (e, t) => {
    let n = Gm(e.inputs, t), [r, o, a] = jm(e, n);
    return Ht(e, r, o, a, e.inputs[4], void 0, void 0, void 0, e.inputs[5], n);
  };
});
var Km;
var Zm;
var Qm;
var Rs;
var Us = L(() => {
  "use strict";
  Ve();
  ee();
  ae();
  Se();
  ue();
  Km = (e, t) => {
    if (!e || e.length !== 5) throw new Error("BatchNormalization requires 5 inputs");
    let n = (r, o, a) => {
      let s = o.length;
      if (s !== r.length) throw new Error(`${a}: num dimensions != ${s}`);
      o.forEach((u, d) => {
        if (u !== r[d]) throw new Error(`${a}: dim[${d}] do not match`);
      });
    };
    if (e[0].dims.length > 1) {
      let r = t.format === "NHWC" ? t.spatial ? e[0].dims.slice(-1) : e[0].dims.slice(-1).concat(e[0].dims.slice(1, e[0].dims.length - 1)) : e[0].dims.slice(1, t.spatial ? 2 : void 0);
      n(e[1].dims, r, "Invalid input scale"), n(e[2].dims, r, "Invalid input B"), n(e[3].dims, r, "Invalid input mean"), n(e[4].dims, r, "Invalid input var");
    } else n(e[1].dims, [1], "Invalid input scale"), n(e[2].dims, [1], "Invalid input B"), n(e[3].dims, [1], "Invalid input mean"), n(e[4].dims, [1], "Invalid input var");
  }, Zm = (e, t) => {
    let { epsilon: n, spatial: r, format: o } = t, a = e[0].dims, s = r ? he(a[a.length - 1]) : 1, u = o === "NHWC" && a.length > 1 ? s : 1, d = E.size(a) / s, c = r, m = c ? a.length : a, f = P("x", e[0].dataType, e[0].dims, s), g = P("scale", e[1].dataType, e[1].dims, u), _ = P("bias", e[2].dataType, e[2].dims, u), b = P("inputMean", e[3].dataType, e[3].dims, u), w = P("inputVar", e[4].dataType, e[4].dims, u), x2 = N("y", e[0].dataType, m, s), v = () => {
      let T = "";
      if (r) T = `let cOffset = ${a.length === 1 ? "0u" : o === "NHWC" ? `outputIndices[${a.length - 1}] / ${s}` : "outputIndices[1]"};`;
      else if (o === "NCHW") T = `
            ${x2.indicesSet("outputIndices", "0", "0")}
            let cOffset = ${x2.indicesToOffset("outputIndices")};`;
      else {
        T = `var cIndices = ${g.type.indices}(0);
                       cIndices[0] = outputIndices[${a.length - 1}];`;
        for (let C = 1; C < g.rank; C++) T += `cIndices[${C}] = outputIndices[${C}];`;
        T += `let cOffset = ${g.indicesToOffset("cIndices")};`;
      }
      return T;
    }, $ = (T) => `
  const epsilon = ${n};
  ${T.registerUniform("outputSize", "u32").declareVariables(f, g, _, b, w, x2)}
  ${T.mainStart()}
  ${T.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}
    var outputIndices = ${x2.offsetToIndices(`global_idx * ${s}`)};
    ${v()}
    let scale = ${g.getByOffset("cOffset")};
    let bias = ${_.getByOffset("cOffset")};
    let inputMean = ${b.getByOffset("cOffset")};
    let inputVar = ${w.getByOffset("cOffset")};
    let x = ${f.getByOffset("global_idx")};
    let value = (x - inputMean) * inverseSqrt(inputVar + epsilon) * scale + bias;
    ${x2.setByOffset("global_idx", "value")}
  }`;
    return { name: "BatchNormalization", shaderCache: { hint: `${t.epsilon}_${t.format}_${r}_${s}`, inputDependencies: c ? ["rank", "type", "type", "type", "type"] : void 0 }, getShaderSource: $, getRunData: () => ({ outputs: [{ dims: e[0].dims, dataType: e[0].dataType }], dispatchGroup: { x: Math.ceil(d / 64) }, programUniforms: c ? [{ type: 12, data: d }, ...W(a)] : [{ type: 12, data: d }] }) };
  }, Qm = (e) => te(e), Rs = (e, t) => {
    let { inputs: n, outputCount: r } = e, o = Qm({ ...t, outputCount: r });
    if (we.webgpu.validateInputContent && Km(n, o), t.trainingMode) throw new Error("BatchNormalization trainingMode is not supported yet.");
    e.compute(Zm(n, o));
  };
});
var Ym;
var Xm;
var Ns;
var Vs = L(() => {
  "use strict";
  ae();
  ue();
  Ym = (e) => {
    if (e[0].dims.length !== 3) throw new Error("input should have 3 dimensions");
    if (![320, 640, 1280].includes(e[0].dims[2])) throw new Error("number of channels should be 320, 640 or 1280");
    if (e[1].dims.length !== 1) throw new Error("bias is expected to have 1 dimensions");
    if (e[0].dims[2] !== e[1].dims[0]) throw new Error("last dimension of input and bias are not the same");
  }, Xm = (e) => {
    let t = e[0].dims, n = e[0].dims[2], r = E.size(t) / 4, o = e[0].dataType, a = P("input", o, t, 4), s = P("bias", o, [n], 4), u = P("residual", o, t, 4), d = N("output", o, t, 4);
    return { name: "BiasAdd", getRunData: () => ({ outputs: [{ dims: t, dataType: e[0].dataType }], dispatchGroup: { x: Math.ceil(r / 64) } }), getShaderSource: (m) => `
  const channels = ${n}u / 4;
  ${m.declareVariables(a, s, u, d)}

  ${m.mainStart()}
    ${m.guardAgainstOutOfBoundsWorkgroupSizes(r)}
    let value = ${a.getByOffset("global_idx")}
      + ${s.getByOffset("global_idx % channels")} + ${u.getByOffset("global_idx")};
    ${d.setByOffset("global_idx", "value")}
  }` };
  }, Ns = (e) => {
    Ym(e.inputs), e.compute(Xm(e.inputs));
  };
});
var Jm;
var be;
var Ls;
var Ws;
var Gs;
var Hs;
var Fs;
var qs;
var js;
var Ks;
var Zs;
var ef;
var Qs;
var Ys;
var Xs;
var Js;
var or;
var eu;
var Xr;
var tu;
var ru;
var nu;
var ou;
var iu;
var au;
var su;
var uu;
var lu;
var du;
var cu;
var pu;
var mu;
var fu;
var hu;
var gu;
var yu;
var bu;
var bo;
var _o;
var _u;
var wu;
var vu;
var tf;
var rf;
var $u;
var Jr = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  Jm = (e, t, n, r, o, a, s) => {
    let u = Math.ceil(t / 4), d = "";
    typeof o == "string" ? d = `${o}(a)` : d = o("a");
    let c = P("inputData", n, [u], 4), m = N("outputData", r, [u], 4), f = [{ name: "vec_size", type: "u32" }];
    return s && f.push(...s), `
      ${e.registerUniforms(f).declareVariables(c, m)}

  ${a ?? ""}

  ${e.mainStart()}
    ${e.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.vec_size")}

    let a = ${c.getByOffset("global_idx")};
    ${m.setByOffset("global_idx", d)}
  }`;
  }, be = (e, t, n, r, o, a = e.dataType, s, u) => {
    let d = [{ type: 12, data: Math.ceil(E.size(e.dims) / 4) }];
    return s && d.push(...s), { name: t, shaderCache: { hint: o, inputDependencies: ["type"] }, getShaderSource: (c) => Jm(c, E.size(e.dims), e.dataType, a, n, r, u), getRunData: (c) => ({ outputs: [{ dims: e.dims, dataType: a }], dispatchGroup: { x: Math.ceil(E.size(c[0].dims) / 64 / 4) }, programUniforms: d }) };
  }, Ls = (e) => {
    e.compute(be(e.inputs[0], "Abs", "abs"));
  }, Ws = (e) => {
    e.compute(be(e.inputs[0], "Acos", "acos"));
  }, Gs = (e) => {
    e.compute(be(e.inputs[0], "Acosh", "acosh"));
  }, Hs = (e) => {
    e.compute(be(e.inputs[0], "Asin", "asin"));
  }, Fs = (e) => {
    e.compute(be(e.inputs[0], "Asinh", "asinh"));
  }, qs = (e) => {
    e.compute(be(e.inputs[0], "Atan", "atan"));
  }, js = (e) => {
    e.compute(be(e.inputs[0], "Atanh", "atanh"));
  }, Ks = (e) => te(e), Zs = (e, t) => {
    let n;
    switch (t.to) {
      case 10:
        n = "vec4<f16>";
        break;
      case 1:
        n = "vec4<f32>";
        break;
      case 12:
        n = "vec4<u32>";
        break;
      case 6:
        n = "vec4<i32>";
        break;
      case 9:
        n = "vec4<bool>";
        break;
      default:
        throw new RangeError(`not supported type (specified in attribute 'to' from 'Cast' operator): ${t.to}`);
    }
    e.compute(be(e.inputs[0], "Cast", n, void 0, t.cacheKey, t.to));
  }, ef = (e) => {
    let t, n, r = e.length >= 2 && e[1].data !== 0, o = e.length >= 3 && e[2].data !== 0;
    switch (e[0].dataType) {
      case 1:
        t = r ? e[1].getFloat32Array()[0] : -34028234663852886e22, n = o ? e[2].getFloat32Array()[0] : 34028234663852886e22;
        break;
      case 10:
        t = r ? e[1].getUint16Array()[0] : 64511, n = o ? e[2].getUint16Array()[0] : 31743;
        break;
      default:
        throw new Error("Unsupport data type");
    }
    return te({ min: t, max: n });
  }, Qs = (e, t) => {
    let n = t || ef(e.inputs), r = ke(e.inputs[0].dataType);
    e.compute(be(e.inputs[0], "Clip", (o) => `clamp(${o}, vec4<${r}>(uniforms.min), vec4<${r}>(uniforms.max))`, void 0, n.cacheKey, void 0, [{ type: e.inputs[0].dataType, data: n.min }, { type: e.inputs[0].dataType, data: n.max }], [{ name: "min", type: r }, { name: "max", type: r }]), { inputs: [0] });
  }, Ys = (e) => {
    e.compute(be(e.inputs[0], "Ceil", "ceil"));
  }, Xs = (e) => {
    e.compute(be(e.inputs[0], "Cos", "cos"));
  }, Js = (e) => {
    e.compute(be(e.inputs[0], "Cosh", "cosh"));
  }, or = (e) => te(e), eu = (e, t) => {
    let n = ke(e.inputs[0].dataType);
    e.compute(be(e.inputs[0], "Elu", (r) => `elu_vf32(${r})`, `
  const elu_alpha_ = ${n}(${t.alpha});

  fn elu_f32(a: ${n}) -> ${n} {
  return select((exp(a) - 1.0) * elu_alpha_, a, a >= 0.0);
  }

  fn elu_vf32(v: vec4<${n}>) -> vec4<${n}> {
  return vec4(elu_f32(v.x), elu_f32(v.y), elu_f32(v.z), elu_f32(v.w));
  }`, t.cacheKey));
  }, Xr = (e = "f32") => `
const r0: ${e} = 0.3275911;
const r1: ${e} = 0.254829592;
const r2: ${e} = -0.284496736;
const r3: ${e} = 1.421413741;
const r4: ${e} = -1.453152027;
const r5: ${e} = 1.061405429;

fn erf_vf32(v: vec4<${e}>) -> vec4<${e}> {
  let absv = abs(v);
  let x = 1.0 / (1.0 + r0 * absv);
  return sign(v) * (1.0 - ((((r5 * x + r4) * x + r3) * x + r2) * x + r1) * x * exp(-absv * absv));
}`, tu = (e) => {
    let t = ke(e.inputs[0].dataType);
    e.compute(be(e.inputs[0], "Erf", (n) => `erf_vf32(${n})`, Xr(t)));
  }, ru = (e) => {
    e.compute(be(e.inputs[0], "Exp", "exp"));
  }, nu = (e) => {
    e.compute(be(e.inputs[0], "Floor", "floor"));
  }, ou = (e) => {
    let t = ke(e.inputs[0].dataType);
    e.compute(be(e.inputs[0], "Gelu", (n) => `0.5 * ${n} * (1.0 + erf_vf32(${n} * 0.7071067811865475))`, Xr(t)));
  }, iu = (e, t) => {
    let n = ke(e.inputs[0].dataType);
    e.compute(be(e.inputs[0], "LeakyRelu", (r) => `select(leaky_relu_alpha_ * ${r}, ${r}, ${r} >= vec4<${n}>(0.0))`, `const leaky_relu_alpha_ = ${n}(${t.alpha});`, t.cacheKey));
  }, au = (e) => {
    e.compute(be(e.inputs[0], "Not", (t) => `!${t}`));
  }, su = (e) => {
    e.compute(be(e.inputs[0], "Neg", (t) => `-${t}`));
  }, uu = (e) => {
    e.compute(be(e.inputs[0], "Reciprocal", (t) => `1.0/${t}`));
  }, lu = (e) => {
    let t = ke(e.inputs[0].dataType);
    e.compute(be(e.inputs[0], "Relu", (n) => `select(vec4<${t}>(0.0), ${n}, ${n} > vec4<${t}>(0.0))`));
  }, du = (e) => {
    e.compute(be(e.inputs[0], "Sigmoid", (t) => `(1.0 / (1.0 + exp(-${t})))`));
  }, cu = (e) => te(e), pu = (e, t) => {
    let n = ke(e.inputs[0].dataType);
    e.compute(be(e.inputs[0], "HardSigmoid", (r) => `max(vec4<${n}>(0.0), min(vec4<${n}>(1.0), ${t.alpha} * ${r} + vec4<${n}>(${t.beta})))`, void 0, t.cacheKey));
  }, mu = (e) => {
    e.compute(be(e.inputs[0], "Sin", "sin"));
  }, fu = (e) => {
    e.compute(be(e.inputs[0], "Sinh", "sinh"));
  }, hu = (e) => {
    e.compute(be(e.inputs[0], "Sqrt", "sqrt"));
  }, gu = (e) => {
    e.compute(be(e.inputs[0], "Tan", "tan"));
  }, yu = (e) => `sign(${e}) * (1 - exp(-2 * abs(${e}))) / (1 + exp(-2 * abs(${e})))`, bu = (e) => {
    e.compute(be(e.inputs[0], "Tanh", yu));
  }, bo = (e = "f32") => `
const fast_gelu_a: ${e} = 0.5;
const fast_gelu_b: ${e} = 0.7978845608028654;
const fast_gelu_c: ${e} = 0.035677408136300125;

fn tanh_v(v: vec4<${e}>) -> vec4<${e}> {
  return ${yu("v")};
}
`, _o = (e) => `(fast_gelu_a + fast_gelu_a * tanh_v(${e} * (fast_gelu_c * ${e} * ${e} + fast_gelu_b))) * ${e}`, _u = (e) => {
    let t = ke(e.inputs[0].dataType);
    e.compute(be(e.inputs[0], "FastGelu", _o, bo(t), void 0, e.inputs[0].dataType));
  }, wu = (e, t) => {
    let n = ke(e.inputs[0].dataType);
    return e.compute(be(e.inputs[0], "ThresholdedRelu", (r) => `select(vec4<${n}>(0.0), ${r}, ${r} > thresholded_relu_alpha_)`, `const thresholded_relu_alpha_ = vec4<${n}>(${t.alpha});`, t.cacheKey)), 0;
  }, vu = (e) => {
    e.compute(be(e.inputs[0], "Log", "log"));
  }, tf = (e, t) => `
const alpha = vec4<${e}>(${t});
const one = ${e}(1.0);
const zero = ${e}(0.0);

fn quick_gelu_impl(x: vec4<${e}>) -> vec4<${e}> {
  let v = x *alpha;
  var x1 : vec4<${e}>;
  for (var i = 0; i < 4; i = i + 1) {
    if (v[i] >= zero) {
      x1[i] = one / (one + exp(-v[i]));
    } else {
      x1[i] = one - one / (one + exp(v[i]));
    }
  }
  return x * x1;
}
`, rf = (e) => `quick_gelu_impl(${e})`, $u = (e, t) => {
    let n = ke(e.inputs[0].dataType);
    e.compute(be(e.inputs[0], "QuickGelu", rf, tf(n, t.alpha), t.cacheKey, e.inputs[0].dataType));
  };
});
var nf;
var of;
var Su;
var Tu = L(() => {
  "use strict";
  ae();
  ue();
  Jr();
  nf = (e) => {
    if (e[0].dims.length !== 3) throw new Error("input should have 3 dimensions");
    if (![2560, 5120, 10240].includes(e[0].dims[2])) throw new Error("hidden state should be 2560, 5120 or 10240");
    if (e[1].dims.length !== 1) throw new Error("bias is expected to have 1 dimensions");
    if (e[0].dims[2] !== e[1].dims[0]) throw new Error("last dimension of input and bias are not the same");
  }, of = (e) => {
    let t = e[0].dims.slice();
    t[2] = t[2] / 2;
    let n = P("input", e[0].dataType, e[0].dims, 4), r = P("bias", e[0].dataType, [e[0].dims[2]], 4), o = N("output", e[0].dataType, t, 4), a = E.size(t) / 4, s = ve(e[0].dataType);
    return { name: "BiasSplitGelu", getRunData: () => ({ outputs: [{ dims: t, dataType: e[0].dataType }], dispatchGroup: { x: Math.ceil(a / 64) } }), getShaderSource: (d) => `
  const M_SQRT2 = sqrt(2.0);
  const halfChannels = ${e[0].dims[2] / 4 / 2}u;

  ${d.declareVariables(n, r, o)}

  ${Xr(s)}

  ${d.mainStart()}
    ${d.guardAgainstOutOfBoundsWorkgroupSizes(a)}
    let biasIdx = global_idx % halfChannels;
    let batchIndex = global_idx / halfChannels;
    let inputOffset = biasIdx + batchIndex * halfChannels * 2;
    let valueLeft = input[inputOffset] + bias[biasIdx];
    let valueRight = input[inputOffset + halfChannels] + bias[biasIdx + halfChannels];
    let geluRight = valueRight * 0.5 * (erf_vf32(valueRight / M_SQRT2) + 1);

    ${o.setByOffset("global_idx", "valueLeft * geluRight")}
  }` };
  }, Su = (e) => {
    nf(e.inputs), e.compute(of(e.inputs));
  };
});
var af;
var sf;
var at;
var Cu;
var Iu;
var Au;
var Eu;
var ku;
var Pu;
var Ou;
var zu;
var Du;
var Bu;
var Mu = L(() => {
  "use strict";
  ee();
  ae();
  ue();
  af = (e, t, n, r, o, a, s, u, d, c, m, f) => {
    let g, _;
    typeof u == "string" ? g = _ = ($, T) => `${u}((${$}),(${T}))` : typeof u == "function" ? g = _ = u : (g = u.scalar, _ = u.vector);
    let b = N("outputData", m, r.length, 4), w = P("aData", d, t.length, 4), x2 = P("bData", c, n.length, 4), v;
    if (o) if (a) {
      let $ = E.size(t) === 1, T = E.size(n) === 1, C = t.length > 0 && t[t.length - 1] % 4 === 0, A = n.length > 0 && n[n.length - 1] % 4 === 0;
      $ || T ? v = b.setByOffset("global_idx", _($ ? `${w.type.value}(${w.getByOffset("0")}.x)` : w.getByOffset("global_idx"), T ? `${x2.type.value}(${x2.getByOffset("0")}.x)` : x2.getByOffset("global_idx"))) : v = `
            let outputIndices = ${b.offsetToIndices("global_idx * 4u")};
            let offsetA = ${w.broadcastedIndicesToOffset("outputIndices", b)};
            let offsetB = ${x2.broadcastedIndicesToOffset("outputIndices", b)};
            ${b.setByOffset("global_idx", _(s || C ? w.getByOffset("offsetA / 4u") : `${w.type.value}(${w.getByOffset("offsetA / 4u")}[offsetA % 4u])`, s || A ? x2.getByOffset("offsetB / 4u") : `${x2.type.value}(${x2.getByOffset("offsetB / 4u")}[offsetB % 4u])`))}
          `;
    } else v = b.setByOffset("global_idx", _(w.getByOffset("global_idx"), x2.getByOffset("global_idx")));
    else {
      if (!a) throw new Error("no necessary to use scalar implementation for element-wise binary op implementation.");
      let $ = (T, C, A = "") => {
        let I = `aData[indexA${C}][componentA${C}]`, z2 = `bData[indexB${C}][componentB${C}]`;
        return `
            let outputIndices${C} = ${b.offsetToIndices(`global_idx * 4u + ${C}u`)};
            let offsetA${C} = ${w.broadcastedIndicesToOffset(`outputIndices${C}`, b)};
            let offsetB${C} = ${x2.broadcastedIndicesToOffset(`outputIndices${C}`, b)};
            let indexA${C} = offsetA${C} / 4u;
            let indexB${C} = offsetB${C} / 4u;
            let componentA${C} = offsetA${C} % 4u;
            let componentB${C} = offsetB${C} % 4u;
            ${T}[${C}] = ${A}(${g(I, z2)});
          `;
      };
      m === 9 ? v = `
            var data = vec4<u32>(0);
            ${$("data", 0, "u32")}
            ${$("data", 1, "u32")}
            ${$("data", 2, "u32")}
            ${$("data", 3, "u32")}
            outputData[global_idx] = dot(vec4<u32>(0x1, 0x100, 0x10000, 0x1000000), vec4<u32>(data));` : v = `
            ${$("outputData[global_idx]", 0)}
            ${$("outputData[global_idx]", 1)}
            ${$("outputData[global_idx]", 2)}
            ${$("outputData[global_idx]", 3)}
          `;
    }
    return `
        ${e.registerUniform("vec_size", "u32").declareVariables(w, x2, b)}

        ${f ?? ""}

        ${e.mainStart()}
        ${e.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.vec_size")}
        ${v}
      }`;
  }, sf = (e, t, n, r, o, a, s = n.dataType) => {
    let u = n.dims.map((w) => Number(w) ?? 1), d = r.dims.map((w) => Number(w) ?? 1), c = !E.areEqual(u, d), m = u, f = E.size(u), g = false, _ = false, b = [c];
    if (c) {
      let w = tt.calcShape(u, d, false);
      if (!w) throw new Error("Can't perform binary op on the given tensors");
      m = w.slice(), f = E.size(m);
      let x2 = E.size(u) === 1, v = E.size(d) === 1, $ = u.length > 0 && u[u.length - 1] % 4 === 0, T = d.length > 0 && d[d.length - 1] % 4 === 0;
      b.push(x2), b.push(v), b.push($), b.push(T);
      let C = 1;
      for (let A = 1; A < m.length; A++) {
        let I = u[u.length - A], z2 = d[d.length - A];
        if (I === z2) C *= I;
        else break;
      }
      C % 4 === 0 ? (_ = true, g = true) : (x2 || v || $ || T) && (g = true);
    } else g = true;
    return b.push(g), { name: e, shaderCache: { hint: t + b.map((w) => w.toString()).join("_"), inputDependencies: ["rank", "rank"] }, getShaderSource: (w) => af(w, u, d, m, g, c, _, o, n.dataType, r.dataType, s, a), getRunData: () => ({ outputs: [{ dims: m, dataType: s }], dispatchGroup: { x: Math.ceil(f / 64 / 4) }, programUniforms: [{ type: 12, data: Math.ceil(E.size(m) / 4) }, ...W(u, d, m)] }) };
  }, at = (e, t, n, r, o, a) => {
    e.compute(sf(t, o ?? "", e.inputs[0], e.inputs[1], n, r, a));
  }, Cu = (e) => {
    at(e, "Add", (t, n) => `${t}+${n}`);
  }, Iu = (e) => {
    at(e, "Div", (t, n) => `${t}/${n}`);
  }, Au = (e) => {
    at(e, "Equal", { scalar: (t, n) => `u32(${t}==${n})`, vector: (t, n) => `vec4<u32>(${t}==${n})` }, void 0, void 0, 9);
  }, Eu = (e) => {
    at(e, "Mul", (t, n) => `${t}*${n}`);
  }, ku = (e) => {
    let t = P("input", e.inputs[0].dataType, e.inputs[0].dims).type.value;
    at(e, "Pow", { scalar: (r, o) => `pow_custom(${r},${o})`, vector: (r, o) => `pow_vector_custom(${r},${o})` }, `
    fn pow_custom(a : ${t}, b : ${t}) -> ${t} {
      if (b == ${t}(0.0)) {
        return ${t}(1.0);
      } else if (a < ${t}(0.0) && f32(b) != floor(f32(b))) {
        return ${t}(pow(f32(a), f32(b))); // NaN
      }
      return select(sign(a), ${t}(1.0), round(f32(abs(b) % ${t}(2.0))) != 1.0) * ${t}(${t === "i32" ? "round" : ""}(pow(f32(abs(a)), f32(b))));
    }
    fn pow_vector_custom(a : vec4<${t}>, b : vec4<${t}>) -> vec4<${t}> {
      // TODO: implement vectorized pow
      return vec4<${t}>(pow_custom(a.x, b.x), pow_custom(a.y, b.y), pow_custom(a.z, b.z), pow_custom(a.w, b.w));
    }
      `);
  }, Pu = (e) => {
    at(e, "Sub", (t, n) => `${t}-${n}`);
  }, Ou = (e) => {
    at(e, "Greater", { scalar: (t, n) => `u32(${t}>${n})`, vector: (t, n) => `vec4<u32>(${t}>${n})` }, void 0, void 0, 9);
  }, zu = (e) => {
    at(e, "Less", { scalar: (t, n) => `u32(${t}<${n})`, vector: (t, n) => `vec4<u32>(${t}<${n})` }, void 0, void 0, 9);
  }, Du = (e) => {
    at(e, "GreaterOrEqual", { scalar: (t, n) => `u32(${t}>=${n})`, vector: (t, n) => `vec4<u32>(${t}>=${n})` }, void 0, void 0, 9);
  }, Bu = (e) => {
    at(e, "LessOrEqual", { scalar: (t, n) => `u32(${t}<=${n})`, vector: (t, n) => `vec4<u32>(${t}<=${n})` }, void 0, void 0, 9);
  };
});
var lf;
var df;
var cf;
var pf;
var Ru;
var Uu;
var Nu = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  lf = (e, t) => {
    if (!e || e.length < 1) throw new Error("too few inputs");
    let n = 0, r = e[n], o = r.dataType, a = r.dims.length;
    e.forEach((s, u) => {
      if (u !== n) {
        if (s.dataType !== o) throw new Error("input tensors should be one type");
        if (s.dims.length !== a) throw new Error("input tensors should have the same shape");
        s.dims.forEach((d, c) => {
          if (c !== t && d !== r.dims[c]) throw new Error("non concat dimensions must match");
        });
      }
    });
  }, df = (e, t) => `
  fn calculateInputIndex(index: u32) -> u32 {
    let sizeInConcatAxis = array<u32, ${e}u>(${t});
    for (var i: u32 = 0u; i < ${e}; i += 1u ) {
      if (index < sizeInConcatAxis[i]) {
        return i;
      }
    }
    return ${e}u;
  }`, cf = (e, t) => {
    let n = e.length, r = [];
    for (let o = 0; o < n; ++o) {
      let a = t.setByOffset("global_idx", e[o].getByIndices("indices"));
      n === 1 ? r.push(a) : o === 0 ? r.push(`if (inputIndex == ${o}u) { ${a} }`) : o === n - 1 ? r.push(`else { ${a} }`) : r.push(`else if (inputIndex == ${o}) { ${a} }`);
    }
    return r.join(`
`);
  }, pf = (e, t, n, r) => {
    let o = E.size(n), a = new Array(e.length), s = new Array(e.length), u = 0, d = [], c = [], m = [{ type: 12, data: o }];
    for (let w = 0; w < e.length; ++w) u += e[w].dims[t], a[w] = u, c.push(e[w].dims.length), s[w] = P(`input${w}`, r, c[w]), d.push("rank"), m.push({ type: 12, data: a[w] });
    for (let w = 0; w < e.length; ++w) m.push(...W(e[w].dims));
    m.push(...W(n));
    let f = N("output", r, n.length), g = f.indicesGet("indices", t), _ = Array.from(Array(a.length).keys()).map((w) => `uniforms.sizeInConcatAxis${w}`).join(","), b = (w) => `

  ${(() => {
      w.registerUniform("outputSize", "u32");
      for (let x2 = 0; x2 < e.length; x2++) w.registerUniform(`sizeInConcatAxis${x2}`, "u32");
      return w.declareVariables(...s, f);
    })()}

  ${df(a.length, _)}

  ${w.mainStart()}
    ${w.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}

    var indices = ${f.offsetToIndices("global_idx")};

    let inputIndex = calculateInputIndex(${g});
    if (inputIndex != 0u) {
      let sizeInConcatAxis = array<u32, ${a.length}u>(${_});
      ${g} -= sizeInConcatAxis[inputIndex - 1u];
    }

    ${cf(s, f)}
  }`;
    return { name: "Concat", shaderCache: { hint: `${t}`, inputDependencies: d }, getRunData: () => ({ outputs: [{ dims: n, dataType: r }], dispatchGroup: { x: Math.ceil(o / 64) }, programUniforms: m }), getShaderSource: b };
  }, Ru = (e, t) => {
    let n = e.inputs, r = n[0].dims, o = E.normalizeAxis(t.axis, r.length);
    lf(n, o);
    let a = r.slice();
    a[o] = n.reduce((u, d) => u + (d.dims.length > o ? d.dims[o] : 0), 0);
    let s = n.filter((u) => E.size(u.dims) > 0);
    e.compute(pf(s, o, a, n[0].dataType), { inputs: s });
  }, Uu = (e) => te({ axis: e.axis });
});
var Ke;
var Ze;
var Qe;
var en;
var Tt = L(() => {
  "use strict";
  ee();
  ae();
  Ke = (e, t, n = "f32") => {
    switch (e.activation) {
      case "Relu":
        return `value = max(value, ${t}(0.0));`;
      case "Sigmoid":
        return `value = (${t}(1.0) / (${t}(1.0) + exp(-value)));`;
      case "Clip":
        return `value = clamp(value, ${t}(${n}(uniforms.clip_min)), ${t}(${n}(uniforms.clip_max)));`;
      case "HardSigmoid":
        return `value = max(${t}(0.0), min(${t}(1.0), ${n}(uniforms.alpha) * value + ${n}(uniforms.beta)));`;
      case "LeakyRelu":
        return `value = select(${n}(uniforms.alpha) * value, value, value >= ${t}(0.0));`;
      case "Tanh":
        return `let e2x = exp(-2.0 * abs(value));
              value = sign(value) * (1.0 - e2x) / (1.0 + e2x);
        `;
      case "":
        return "";
      default:
        throw new Error(`Unsupported activation ${e.activation}`);
    }
  }, Ze = (e, t) => {
    e.activation === "Clip" ? t.push({ type: 1, data: e.clipMax }, { type: 1, data: e.clipMin }) : e.activation === "HardSigmoid" ? t.push({ type: 1, data: e.alpha }, { type: 1, data: e.beta }) : e.activation === "LeakyRelu" && t.push({ type: 1, data: e.alpha });
  }, Qe = (e, t) => {
    e.activation === "Clip" ? t.push({ name: "clip_max", type: "f32" }, { name: "clip_min", type: "f32" }) : e.activation === "HardSigmoid" ? t.push({ name: "alpha", type: "f32" }, { name: "beta", type: "f32" }) : e.activation === "LeakyRelu" && t.push({ name: "alpha", type: "f32" });
  }, en = (e) => {
    let t = e?.activation || "";
    if (t === "HardSigmoid") {
      let [n, r] = e?.activation_params || [0.2, 0.5];
      return { activation: t, alpha: n, beta: r };
    } else if (t === "Clip") {
      let [n, r] = e?.activation_params || [qa, ja];
      return { activation: t, clipMax: r, clipMin: n };
    } else if (t === "LeakyRelu") {
      let [n] = e?.activation_params || [0.01];
      return { activation: t, alpha: n };
    }
    return { activation: t };
  };
});
var Ae;
var Vu;
var tn = L(() => {
  "use strict";
  Ae = (e, t) => {
    switch (e) {
      case 1:
        return t;
      case 2:
        return `vec2<${t}>`;
      case 3:
        return `vec3<${t}>`;
      case 4:
        return `vec4<${t}>`;
      default:
        throw new Error(`${e}-component is not supported.`);
    }
  }, Vu = (e) => `
      ${e ? "value = value + getBiasByOutputCoords(coords);" : ""}
      `;
});
var Lu;
var Wu = L(() => {
  "use strict";
  Lu = (e) => `
fn getIndexFromCoords4D(coords : vec4<i32>, shape : vec4<i32>) -> i32 {
  return dot(coords, vec4<i32>(
      shape.y * shape.z * shape.w, shape.z * shape.w, shape.w, 1));
}
fn getOutputIndexFromCoords(coords : vec4<i32>) -> i32 {
  return dot(coords, vec4<i32>(
    i32(${e}.x), i32(${e}.y), i32(${e}.z), 1));
}
`;
});
var ir;
var rn;
var nn = L(() => {
  "use strict";
  ee();
  ae();
  ue();
  Tt();
  ir = (e, t, n, r, o) => {
    let a = r - n;
    return `
      ${Array.from({ length: n }).map((s, u) => `
      if (${K(t.shape, u, t.rank)} != 1) {
        ${t.indicesSet(e, u, K(o, u + a, r))}
      } else {
        ${t.indicesSet(e, u, 0)}
      }`).join("")}
`;
  }, rn = (e, t, n, r, o = false, a) => {
    let s = e[0].dims, u = e[1].dims, d = s[s.length - 2], c = u[u.length - 1], m = s[s.length - 1], f = he(c), g = he(m), _ = he(d), b = E.size(n) / f / _, w = e.length > 2, x2 = r ? r.slice(0, -2) : n.slice(0, -2), $ = [E.size(x2), d, c], T = [{ type: 12, data: b }, { type: 12, data: d }, { type: 12, data: c }, { type: 12, data: m }];
    Ze(t, T), T.push(...W(x2, s, u)), w && T.push(...W(e[2].dims)), T.push(...W($));
    let C = (A) => {
      let I = Kr("batch_dims", e[0].dataType, x2.length), z2 = P("a", e[0].dataType, s.length, g), D = P("b", e[1].dataType, u.length, f), R = N("output", e[0].dataType, $.length, f), H = ve(R.type.tensor), q = Ke(t, R.type.value, H), Y = [z2, D], ne = "";
      if (w) {
        let oe2 = o ? f : 1;
        Y.push(P("bias", e[2].dataType, e[2].dims.length, oe2)), ne = `${o ? `value += bias[col / ${oe2}];` : `value += ${R.type.value}(bias[row + i]);`}`;
      }
      let F2 = [{ name: "output_size", type: "u32" }, { name: "M", type: "u32" }, { name: "N", type: "u32" }, { name: "K", type: "u32" }];
      Qe(t, F2);
      let me = () => {
        let oe2 = `var a_data: ${z2.type.value};`;
        for (let j2 = 0; j2 < g; j2++) oe2 += `
              let b_data${j2} = b[(b_offset + (k + ${j2}) * uniforms.N + col) / ${f}];`;
        for (let j2 = 0; j2 < _; j2++) {
          oe2 += `a_data = a[(a_offset + (row + ${j2}) * uniforms.K + k) / ${g}];`;
          for (let ie = 0; ie < g; ie++) oe2 += `
            values[${j2}] = fma(${D.type.value}(a_data${g === 1 ? "" : `[${ie}]`}), b_data${ie}, values[${j2}]);
`;
        }
        return oe2;
      };
      return `
  ${A.registerUniforms(F2).registerInternalVariables(I).declareVariables(...Y, R)}
  ${A.mainStart()}
    ${A.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
    let col = (global_idx % (uniforms.N / ${f})) * ${f};
    var index1 = global_idx / (uniforms.N / ${f});
    let stride1 = uniforms.M / ${_};
    let row = (index1 % stride1) * ${_};
    let batch = index1 / stride1;

    ${n.length === 2 ? "" : `let batch_indices = ${I.offsetToIndices("batch")};`}

    var a_indices: ${z2.type.indices};
    ${ir("a_indices", z2, z2.rank - 2, I.rank, "batch_indices")}
    ${z2.indicesSet("a_indices", z2.rank - 2, 0)}
    ${z2.indicesSet("a_indices", z2.rank - 1, 0)}
    let a_offset = ${z2.indicesToOffset("a_indices")};

    var b_indices: ${D.type.indices};
    ${ir("b_indices", D, D.rank - 2, I.rank, "batch_indices")}
    ${D.indicesSet("b_indices", D.rank - 2, 0)}
    ${D.indicesSet("b_indices", D.rank - 1, 0)}
    let b_offset = ${D.indicesToOffset("b_indices")};
    var values: array<${R.type.value}, ${_}>;
    for (var k: u32 = 0u; k < uniforms.K; k = k + ${g}) {
      ${me()}
    }
    for (var i = 0u; i < ${_}u; i++) {
      var value = values[i];
      ${ne}
      ${q}
      let cur_indices = ${R.type.indices}(batch, row + i, col);
      let offset = ${R.indicesToOffset("cur_indices")};
      ${R.setByOffset(`offset / ${f}`, "value")};
    }
  }
  `;
    };
    return { name: "MatMulNaive", shaderCache: { hint: `${t.activation};${f};${g};${_};${o}`, inputDependencies: w ? ["rank", "rank", "rank"] : ["rank", "rank"] }, getRunData: () => ({ outputs: [{ dims: a ? a(n) : n, dataType: e[0].dataType }], dispatchGroup: { x: Math.ceil(b / 64) }, programUniforms: T }), getShaderSource: C };
  };
});
var mf;
var ff;
var wo;
var Gu;
var hf;
var vo;
var gf;
var ar;
var on = L(() => {
  "use strict";
  ee();
  ae();
  ue();
  Tt();
  nn();
  tn();
  mf = (e, t) => e ? `
        mm_Asub[inputRow][inputCol] = mm_readA(batch,
          kStart + inputRow,
          globalRowStart / innerElementSize + inputCol${t ? ", batchIndices" : ""});
        ` : `
        mm_Asub[inputRow][inputCol] = mm_readA(batch,
          globalRow + innerRow,
          kStart / innerElementSize + inputCol${t ? ", batchIndices" : ""});
        `, ff = (e, t) => e ? `
        let ACached0 = mm_Asub[k * innerElementSize][localRow];
        let ACached1 = mm_Asub[k * innerElementSize + 1][localRow];
        let ACached2 = mm_Asub[k * innerElementSize + 2][localRow];
        ${t === 3 ? "" : "let ACached3 = mm_Asub[k * innerElementSize + 3][localRow];"}
        for (var i = 0; i < rowPerThread; i = i + 1) {
          acc[i] = BCached0 * ACached0[i] + acc[i];
          acc[i] = BCached1 * ACached1[i] + acc[i];
          acc[i] = BCached2 * ACached2[i] + acc[i];
          ${t === 3 ? "" : "acc[i] = BCached3 * ACached3[i] + acc[i];"}
        }` : `
        for (var i = 0; i < rowPerThread; i = i + 1) {
          let ACached = mm_Asub[tileRow + i][k];
          acc[i] = BCached0 * ACached.x + acc[i];
          acc[i] = BCached1 * ACached.y + acc[i];
          acc[i] = BCached2 * ACached.z + acc[i];
          ${t === 3 ? "" : "acc[i] = BCached3 * ACached.w + acc[i];"}
        }`, wo = (e, t, n = "f32", r, o = false, a = 32, s = false, u = 32) => {
    let d = t[1] * e[1], c = t[0] * e[0], m = o ? d : a, f = o ? a : d, g = m / t[0], _ = a / t[1];
    if (!((o && g === 4 && e[1] === 4 || !o && (g === 3 || g === 4)) && m % t[0] === 0 && a % t[1] === 0 && e[0] === 4)) throw new Error(`If transposeA ${o} is true, innerElementSize ${g} and workPerThread[1] ${e[1]} must be 4.
      Otherwise, innerElementSize ${g} must be 3 or 4.
  tileAWidth ${m} must be divisible by workgroupSize[0]${t[0]}. tileInner ${a} must be divisible by workgroupSize[1] ${t[1]}. colPerThread ${e[0]} must be 4.`);
    return `
var<workgroup> mm_Asub: array<array<vec${g}<${n}>, ${m / g}>, ${f}>;
var<workgroup> mm_Bsub: array<array<vec4<${n}>, ${c / e[0]}>, ${a}>;

const rowPerThread = ${e[1]};
const colPerThread = ${e[0]};
const innerElementSize = ${g};
const tileInner = ${a};

@compute @workgroup_size(${t[0]}, ${t[1]}, ${t[2]})
fn main(@builtin(local_invocation_id) localId : vec3<u32>,
        @builtin(global_invocation_id) globalId : vec3<u32>,
        @builtin(workgroup_id) workgroupId : vec3<u32>) {
  let localRow = i32(localId.y);
  let tileRow = localRow * rowPerThread;
  let tileCol = i32(localId.x);

  let globalRow =i32(globalId.y) * rowPerThread;
  let globalCol = i32(globalId.x);
  let batch = ${s ? "0" : "i32(globalId.z)"};
  ${r ? `let batchIndices = ${r.offsetToIndices("u32(batch)")};` : ""}
  let globalRowStart = i32(workgroupId.y) * ${d};

  let num_tiles = ${s ? `${Math.ceil(u / a)}` : "(uniforms.dim_inner - 1) / tileInner + 1"};
  var kStart = ${s ? `i32(globalId.z) * ${u}` : "0"};

  var acc: array<vec4<${n}>, rowPerThread>;

  // Loop over shared dimension.
  let tileRowB = localRow * ${_};
  for (var t = 0; t < num_tiles; t = t + 1) {
      // Load one tile of A into local memory.
      for (var innerRow = 0; innerRow < rowPerThread; innerRow = innerRow + 1) {
          let inputRow = tileRow + innerRow;
          let inputCol = tileCol;
          ${mf(o, r)}
      }

      // Load one tile of B into local memory.
      for (var innerRow = 0; innerRow < ${_}; innerRow = innerRow + 1) {
          let inputRow = tileRowB + innerRow;
          let inputCol = tileCol;
          mm_Bsub[inputRow][inputCol] = mm_readB(batch, kStart + inputRow, globalCol${r ? ", batchIndices" : ""});
      }
      kStart = kStart + tileInner;
      workgroupBarrier();

      // Compute acc values for a single thread.
      for (var k = 0; k < tileInner / innerElementSize; k = k + 1) {
          let BCached0 = mm_Bsub[k * innerElementSize][tileCol];
          let BCached1 = mm_Bsub[k * innerElementSize + 1][tileCol];
          let BCached2 = mm_Bsub[k * innerElementSize + 2][tileCol];
          ${g === 3 ? "" : "let BCached3 = mm_Bsub[k * innerElementSize + 3][tileCol];"}

          ${ff(o, g)}
      }

      workgroupBarrier();
  }

  for (var innerRow = 0; innerRow < rowPerThread; innerRow = innerRow + 1) {
      mm_write(batch, globalRow + innerRow, globalCol, acc[innerRow]);
  }
}`;
  }, Gu = (e, t) => e ? `
            mm_Asub[inputRow][inputCol] = mm_readA(batch,
              kStart + inputRow,
              globalRowStart + inputCol${t ? ", batchIndices" : ""});
            ` : `
            mm_Asub[inputRow][inputCol] = mm_readA(batch,
              globalRowStart + inputRow,
              kStart + inputCol${t ? ", batchIndices" : ""});
            `, hf = (e) => e ? "let ACached = mm_Asub[k][tileRow + innerRow];" : "let ACached = mm_Asub[tileRow + innerRow][k];", vo = (e, t, n = "f32", r, o = false, a = 32, s = false, u = 32, d = false) => {
    let c = e[1] * t[1], m = e[0] * t[0], f = o ? c : a, g = o ? a : c;
    if (!(g % t[1] === 0 && f % t[0] === 0 && a % t[1] === 0)) throw new Error(`tileAHight ${g} must be divisible by workgroupSize[1]${t[1]}, tileAWidth ${f} must be divisible by workgroupSize[0]${t[0]}, tileInner ${a} must be divisible by workgroupSize[1]${t[1]}`);
    let _ = g / t[1], b = f / t[0], w = a / t[1], x2 = d ? `
    let localRow = i32(localId.y);
    let localCol = i32(localId.x);
    let globalRowStart = i32(workgroupId.y) * ${c};
    let globalColStart = i32(workgroupId.x) * ${m};

    // Loop over shared dimension.
    for (var t = 0; t < num_tiles; t = t + 1) {
      // Load one tile of A into local memory.
      for (var inputRow = localRow; inputRow < ${g}; inputRow = inputRow + ${t[1]}) {
        for (var inputCol = localCol; inputCol < ${f}; inputCol = inputCol + ${t[0]}) {
          ${Gu(o, r)}
        }
      }
      // Load one tile of B into local memory.
      for (var inputRow = localRow; inputRow < ${a}; inputRow = inputRow + ${t[1]}) {
            for (var inputCol = localCol; inputCol < ${m}; inputCol = inputCol + ${t[0]}) {
          mm_Bsub[inputRow][inputCol] = mm_readB(batch,
            kStart + inputRow,
            globalColStart + inputCol${r ? ", batchIndices" : ""});
        }
      }
      kStart = kStart + tileInner;
      workgroupBarrier();

      // Compute acc values for a single thread.
      var BCached : array<${n}, colPerThread>;
      for (var k = 0; k < tileInner; k = k + 1) {
        for (var inner = 0; inner < colPerThread; inner = inner + 1) {
          BCached[inner] = mm_Bsub[k][localCol + inner * ${t[0]}];
        }
        for (var innerRow = 0; innerRow < rowPerThread; innerRow = innerRow + 1) {
          let ACached = ${o ? `mm_Asub[k][localRow + innerRow * ${t[1]}];` : `mm_Asub[localRow + innerRow * ${t[1]}][k];`}
          for (var innerCol = 0; innerCol < colPerThread; innerCol = innerCol + 1) {
            acc[innerRow][innerCol] = acc[innerRow][innerCol] +
                ACached * BCached[innerCol];
          }
        }
      }
      workgroupBarrier();
    }
    for (var innerRow = 0; innerRow < rowPerThread; innerRow = innerRow + 1) {
      let gRow = globalRowStart + localRow + innerRow * ${t[1]};
      for (var innerCol = 0; innerCol < colPerThread; innerCol = innerCol + 1) {
        let gCol = globalColStart + localCol + innerCol * ${t[0]};
        mm_write(batch, gRow, gCol, acc[innerRow][innerCol]);
      }
    }
    ` : `
let tileRow = i32(localId.y) * rowPerThread;
let tileCol = i32(localId.x) * colPerThread;

let globalRow = i32(globalId.y) * rowPerThread;
let globalCol = i32(globalId.x) * colPerThread;
let globalRowStart = i32(workgroupId.y) * ${c};

let tileRowA = i32(localId.y) * ${_};
let tileColA = i32(localId.x) * ${b};
let tileRowB = i32(localId.y) * ${w};
// Loop over shared dimension.
for (var t = 0; t < num_tiles; t = t + 1) {
  // Load one tile of A into local memory.
  for (var innerRow = 0; innerRow < ${_}; innerRow = innerRow + 1) {
    for (var innerCol = 0; innerCol < ${b}; innerCol = innerCol + 1) {
      let inputRow = tileRowA + innerRow;
      let inputCol = tileColA + innerCol;
      ${Gu(o, r)}
    }
  }

  // Load one tile of B into local memory.
  for (var innerRow = 0; innerRow < ${w}; innerRow = innerRow + 1) {
    for (var innerCol = 0; innerCol < colPerThread; innerCol = innerCol + 1) {
      let inputRow = tileRowB + innerRow;
      let inputCol = tileCol + innerCol;
      mm_Bsub[inputRow][inputCol] = mm_readB(batch,
        kStart + inputRow,
        globalCol + innerCol${r ? ", batchIndices" : ""});
    }
  }
  kStart = kStart + tileInner;
  workgroupBarrier();

  // Compute acc values for a single thread.
  var BCached : array<${n}, colPerThread>;
  for (var k = 0; k < tileInner; k = k + 1) {
    for (var inner = 0; inner < colPerThread; inner = inner + 1) {
      BCached[inner] = mm_Bsub[k][tileCol + inner];
    }

    for (var innerRow = 0; innerRow < rowPerThread; innerRow = innerRow + 1) {
      ${hf(o)}
      for (var innerCol = 0; innerCol < colPerThread; innerCol = innerCol + 1) {
        acc[innerRow][innerCol] = acc[innerRow][innerCol] + ACached * BCached[innerCol];
      }
    }
  }

  workgroupBarrier();
}

for (var innerRow = 0; innerRow < rowPerThread; innerRow = innerRow + 1) {
  for (var innerCol = 0; innerCol < colPerThread; innerCol = innerCol + 1) {
    mm_write(batch, globalRow + innerRow, globalCol + innerCol,
        acc[innerRow][innerCol]);
  }
}
`;
    return `
  var<workgroup> mm_Asub : array<array<${n}, ${f}>, ${g}>;
  var<workgroup> mm_Bsub : array<array<${n}, ${m}>, ${a}>;
  const rowPerThread = ${e[1]};
  const colPerThread = ${e[0]};
  const tileInner = ${a};

@compute @workgroup_size(${t[0]}, ${t[1]}, ${t[2]})
fn main(@builtin(local_invocation_id) localId : vec3<u32>,
        @builtin(global_invocation_id) globalId : vec3<u32>,
        @builtin(workgroup_id) workgroupId : vec3<u32>) {
    let batch = ${s ? "0" : "i32(globalId.z)"};
    ${r ? `let batchIndices = ${r.offsetToIndices("u32(batch)")};` : ""}
    let num_tiles = ${s ? `${Math.ceil(u / a)}` : "(uniforms.dim_inner - 1) / tileInner + 1"};
    var kStart = ${s ? `i32(globalId.z) * ${u}` : "0"};

    var acc : array<array<${n}, colPerThread>, rowPerThread>;
    ${x2}
  }
`;
  }, gf = (e, t, n, r, o = false) => {
    let [a, s, u, d] = r, c = ve(r[0].type.tensor);
    return `
    fn mm_readA(batch: i32, row: i32, colIn: i32, batchIndices: ${a.type.indices}) -> ${Ae(e, c)} {
      var value = ${Ae(e, c)}(0.0);
      let col = colIn * ${e};
      if(row < uniforms.dim_a_outer && col < uniforms.dim_inner)
      {
        var aIndices: ${s.type.indices};
        ${ir("aIndices", s, s.rank - 2, a.rank, "batchIndices")}
        ${s.indicesSet("aIndices", s.rank - 2, "u32(row)")}
        ${s.indicesSet("aIndices", s.rank - 1, "u32(colIn)")}
        value = ${s.getByIndices("aIndices")};
      }
      return value;
    }

    fn mm_readB(batch: i32, row: i32, colIn: i32, batchIndices: ${a.type.indices}) -> ${Ae(e, c)} {
      var value = ${Ae(e, c)}(0.0);
      let col = colIn * ${e};
      if(row < uniforms.dim_inner && col < uniforms.dim_b_outer)
      {
        var bIndices: ${u.type.indices};
        ${ir("bIndices", u, u.rank - 2, a.rank, "batchIndices")}
        ${u.indicesSet("bIndices", u.rank - 2, "u32(row)")}
        ${u.indicesSet("bIndices", u.rank - 1, "u32(colIn)")}
        value = ${u.getByIndices("bIndices")};
      }
      return value;
    }

    fn mm_write(batch: i32, row: i32, colIn: i32, valueIn: ${Ae(e, c)}) {
      let col = colIn * ${e};
      if (row < uniforms.dim_a_outer && col < uniforms.dim_b_outer) {
        var value = valueIn;
        let coords = vec3<i32>(batch, row, colIn);
        ${t ? `value = value + ${o ? "bias[colIn]" : `${Ae(e, c)}(bias[row])`};` : ""}
        ${n}
        ${d.setByIndices("vec3<u32>(coords)", "value")}
      }
    }
    `;
  }, ar = (e, t, n, r, o = false, a) => {
    let s = e[0].dims, u = e[1].dims, d = s.slice(0, -2), c = u.slice(0, -2), m = r ? r.slice(0, -2) : n.slice(0, -2), f = E.size(m), g = s[s.length - 2], _ = s[s.length - 1], b = u[u.length - 1], w = _ % 4 === 0 && b % 4 === 0, x2 = g <= 8 ? [4, 1, 1] : [4, 4, 1], v = [8, 8, 1], $ = [Math.ceil(b / v[0] / x2[0]), Math.ceil(g / v[1] / x2[1]), Math.ceil(f / v[2] / x2[2])], T = w ? 4 : 1, C = [...d, g, _ / T], A = C.length, I = [...c, _, b / T], z2 = I.length, D = [f, g, b / T], R = [{ type: 6, data: g }, { type: 6, data: b }, { type: 6, data: _ }];
    Ze(t, R), R.push(...W(m, C, I));
    let H = ["rank", "rank"], q = e.length > 2;
    q && (R.push(...W(e[2].dims)), H.push("rank")), R.push(...W(D));
    let Y = (ne) => {
      let F2 = m.length, me = Kr("batchDims", e[0].dataType, F2, 1), oe2 = ve(e[0].dataType), j2 = P("a", e[0].dataType, A, T), ie = P("b", e[1].dataType, z2, T), Z = N("result", e[0].dataType, D.length, T), ce = [j2, ie];
      if (q) {
        let O = o ? T : 1;
        ce.push(P("bias", e[2].dataType, e[2].dims.length, O));
      }
      let Te2 = [{ name: "dim_a_outer", type: "i32" }, { name: "dim_b_outer", type: "i32" }, { name: "dim_inner", type: "i32" }];
      Qe(t, Te2);
      let pe2 = ve(Z.type.tensor), J = Ke(t, Z.type.value, pe2), V = gf(T, q, J, [me, j2, ie, Z], o);
      return `
  ${ne.registerUniforms(Te2).registerInternalVariables(me).declareVariables(...ce, Z)}
  ${V}
  ${w ? wo(x2, v, oe2, me) : vo(x2, v, oe2, me)}
                   `;
    };
    return { name: "MatMul", shaderCache: { hint: `${x2};${t.activation};${w};${o}`, inputDependencies: H }, getRunData: () => ({ outputs: [{ dims: a ? a(n) : n, dataType: e[0].dataType }], dispatchGroup: { x: $[0], y: $[1], z: $[2] }, programUniforms: R }), getShaderSource: Y };
  };
});
var yf;
var Hu;
var Fu = L(() => {
  "use strict";
  ee();
  et();
  ue();
  Tt();
  tn();
  Wu();
  on();
  yf = (e, t, n, r, o = false, a, s = 4, u = 4, d = 4, c = "f32") => {
    let m = (H) => {
      switch (H) {
        case 1:
          return "resData = x[xIndex];";
        case 3:
          return `resData = vec3<${c}>(x[xIndex], x[xIndex + 1], x[xIndex + 2]);`;
        case 4:
          return "resData = x[xIndex / 4];";
        default:
          throw new Error(`innerElementSize ${H} is not supported.`);
      }
    }, f = (H) => {
      switch (H) {
        case 1:
          return "return w[row * i32(uniforms.w_shape[3]) + colIn];";
        case 4:
          return "return w[row * i32(uniforms.w_shape[3]) / 4 + colIn];";
        default:
          throw new Error(`innerElementSize ${H} is not supported.`);
      }
    }, g = e ? `
    let coord = vec4<i32>(batch, xRow, xCol, xCh);
    ` : `
    let coord = vec4<i32>(batch, xCh, xRow, xCol);
    `, _ = e ? `
    let coords = vec4<i32>(
      batch,
      row / outWidth,
      row % outWidth,
      col);
    ` : `
    let coords = vec4<i32>(
      batch,
      row,
      col / outWidth,
      col % outWidth);
    `, b = e ? "i32(uniforms.x_shape[1])" : "i32(uniforms.x_shape[2])", w = e ? "i32(uniforms.x_shape[2])" : "i32(uniforms.x_shape[3])", x2 = e ? "row" : "col", v = e ? "col" : "row", $ = `
    let inChannels = i32(uniforms.w_shape[2]);
    let outWidth = ${e ? "i32(uniforms.result_shape[2])" : "i32(uniforms.result_shape[3])"};
    let outRow = ${x2} / outWidth;
    let outCol = ${x2} % outWidth;

    let WRow = ${v} / (i32(uniforms.w_shape[1]) * inChannels);
    let WCol = ${v} / inChannels % i32(uniforms.w_shape[1]);
    let xRow = outRow * uniforms.stride[0] + uniforms.dilation[0] * WRow - uniforms.pad[0];
    let xCol = outCol * uniforms.stride[1] + uniforms.dilation[1] * WCol - uniforms.pad[1];
    let xCh = ${v} % inChannels;
    var resData = ${Ae(s, c)}(0.0);
    // The bounds checking is always needed since we use it to pad zero for
    // the 'same' padding type.
    if (xRow >= 0 && xRow < ${b} && xCol >= 0 && xCol < ${w}) {
      ${g}
      let xIndex = getIndexFromCoords4D(coord, vec4<i32>(uniforms.x_shape));
      ${m(s)}
    }
    return resData;`, T = e ? t && r ? `
    let col = colIn * ${s};
    ${$}` : `
    let col = colIn * ${s};
    if (row < uniforms.dim_a_outer && col < uniforms.dim_inner) {
      ${$}
    }
    return ${Ae(s, c)}(0.0);` : r && n ? `
    let col = colIn * ${s};
    ${$}` : `
    let col = colIn * ${s};
    if (row < uniforms.dim_inner && col < uniforms.dim_b_outer) {
      ${$}
    }
    return ${Ae(s, c)}(0.0);`, C = e ? r && n ? f(u) : `
    let col = colIn * ${u};
    if (row < uniforms.dim_inner && col < uniforms.dim_b_outer) {
      ${f(u)}
    }
    return ${Ae(u, c)}(0.0);` : `
    let col = colIn * ${u};
    if (row < uniforms.dim_inner && col < uniforms.dim_a_outer) {
      ${f(u)}
    }
    return ${Ae(u, c)}(0.0);`, A = Ae(d, c), I = e ? Ae(s, c) : Ae(u, c), z2 = e ? Ae(u, c) : Ae(s, c), D = Ke(a, A, c);
    return `
    fn mm_readA(batch: i32, row : i32, colIn : i32) -> ${I} {
      ${e ? T : C}
    }

    fn mm_readB(batch: i32, row : i32, colIn : i32) -> ${z2} {
      ${e ? C : T}
    }

    fn mm_write(batch: i32, row : i32, colIn : i32, valueIn : ${A}) {
      let col = colIn * ${d};
      if (row < uniforms.dim_a_outer && col < uniforms.dim_b_outer)
      {
      var value = valueIn;
      let outWidth = ${e ? "i32(uniforms.result_shape[2])" : "i32(uniforms.result_shape[3])"};
      ${_}
      ${Vu(o)}
      ${D}
      setOutputAtCoords(coords[0], coords[1], coords[2], coords[3], value);
      }
    }`;
  }, Hu = (e, t, n, r, o, a, s, u, d) => {
    let c = t.format === "NHWC", m = c ? e[0].dims[3] : e[0].dims[1], f = n[0], g = c ? n[2] : n[3], _ = c ? n[1] : n[2], b = c ? n[3] : n[1], w = c && (m % 4 === 0 || m % 3 === 0) && b % 4 === 0, x2 = c ? b : g * _, v = c ? g * _ : b, $ = [8, 8, 1], T = r <= 8 ? [4, 1, 1] : [4, 4, 1], C = [Math.ceil(x2 / $[0] / T[0]), Math.ceil(v / $[1] / T[1]), Math.ceil(f / $[2] / T[2])];
    le("verbose", () => `[conv2d_mm_webgpu] dispatch = ${C}`);
    let A = w ? c && m % 4 !== 0 ? 3 : 4 : 1, I = $[1] * T[1], z2 = $[0] * T[0], D = Math.max($[0] * A, $[1]), R = r % I === 0, H = o % z2 === 0, q = a % D === 0, Y = w ? [A, 4, 4] : [1, 1, 1], ne = [{ type: 6, data: r }, { type: 6, data: o }, { type: 6, data: a }, { type: 6, data: [t.pads[0], t.pads[1]] }, { type: 6, data: t.strides }, { type: 6, data: t.dilations }];
    Ze(t, ne), ne.push(...W(e[0].dims, e[1].dims));
    let F2 = ["rank", "rank"];
    s && (ne.push(...W(e[2].dims)), F2.push("rank")), ne.push(...W(n));
    let me = (oe2) => {
      let j2 = [{ name: "dim_a_outer", type: "i32" }, { name: "dim_b_outer", type: "i32" }, { name: "dim_inner", type: "i32" }, { name: "pad", type: "i32", length: 2 }, { name: "stride", type: "i32", length: 2 }, { name: "dilation", type: "i32", length: 2 }];
      Qe(t, j2);
      let ie = w ? 4 : 1, Z = ve(e[0].dataType), ce = `
      fn setOutputAtIndex(flatIndex : i32, value : ${w ? `vec4<${Z}>` : Z}) {
        result[flatIndex] = ${w ? `vec4<${Z}>` : Z}(value);
      }
      fn setOutputAtCoords(d0 : i32, d1 : i32, d2 : i32, d3 : i32, value : ${w ? `vec4<${Z}>` : Z}) {
        let flatIndex = getOutputIndexFromCoords(vec4<i32>(d0, d1, d2, d3));
        setOutputAtIndex(flatIndex ${w ? "/ 4" : ""}, value);
      }`, Te2 = P("x", e[0].dataType, e[0].dims.length, A === 3 ? 1 : A), pe2 = P("w", e[1].dataType, e[1].dims.length, ie), J = [Te2, pe2], V = N("result", e[0].dataType, n.length, ie);
      if (s) {
        let O = P("bias", e[2].dataType, e[2].dims.length, ie);
        J.push(O), ce += `
        fn getBiasByOutputCoords(coords : vec4<i32>) -> ${w ? `vec4<${Z}>` : Z} {
          return bias[coords.${c ? "w" : "y"}${w ? "/ 4" : ""}];
        }`;
      }
      return `
        ${Lu("uniforms.result_strides")}
        //struct Uniforms { xShape : vec4<i32>, wShape : vec4<i32>, outShape : vec4<i32>,
        //  outShapeStrides: vec3<i32>, filterDims : vec2<i32>, pad : vec2<i32>, stride : vec2<i32>,
        //  dilation : vec2<i32>, dimAOuter : i32, dimBOuter : i32, dimInner : i32 };
        ${oe2.registerUniforms(j2).declareVariables(...J, V)}
        ${ce}
        ${yf(c, R, H, q, s, t, Y[0], Y[1], Y[2], Z)}
        ${w ? wo(T, $, Z, void 0, !c, D) : vo(T, $, Z, void 0, !c, D, false, void 0, u)}`;
    };
    return { name: "Conv2DMatMul", shaderCache: { hint: `${t.cacheKey};${A};${w};${R};${H};${q};${I};${z2};${D}`, inputDependencies: F2 }, getRunData: () => ({ outputs: [{ dims: d ? d(n) : n, dataType: e[0].dataType }], dispatchGroup: { x: C[0], y: C[1], z: C[2] }, programUniforms: ne }), getShaderSource: me };
  };
});
var bf;
var qu;
var an;
var _f;
var ju;
var wf;
var Ku;
var Zu;
var Qu = L(() => {
  "use strict";
  ee();
  et();
  ae();
  ue();
  Tt();
  tn();
  bf = (e) => {
    let t = 1;
    for (let n = 0; n < e.length; n++) t *= e[n];
    return t;
  }, qu = (e) => typeof e == "number" ? [e, e, e] : e, an = (e, t) => t <= 1 ? e : e + (e - 1) * (t - 1), _f = (e, t, n, r = 1) => {
    let o = an(t, r);
    return Math.floor((e[0] * (n - 1) - n + o) / 2);
  }, ju = (e, t, n, r, o) => {
    o == null && (o = _f(e, t[0], r[0]));
    let a = [0, 0, 0, n];
    for (let s = 0; s < 3; s++) e[s] + 2 * o >= t[s] && (a[s] = Math.trunc((e[s] - t[s] + 2 * o) / r[s] + 1));
    return a;
  }, wf = (e, t, n, r, o, a, s, u, d, c) => {
    let m, f, g, _;
    if (e === "VALID" && (e = 0), typeof e == "number") {
      m = { top: e, bottom: e, left: e, right: e, front: e, back: e };
      let b = ju([t, n, r, 1], [u, d, c], 1, [o, a, s], e);
      f = b[0], g = b[1], _ = b[2];
    } else if (Array.isArray(e)) {
      if (!e.every((w, x2, v) => w === v[0])) throw Error(`Unsupported padding parameter: ${e}`);
      m = { top: e[0], bottom: e[1], left: e[2], right: e[3], front: e[4], back: e[5] };
      let b = ju([t, n, r, 1], [u, d, c], 1, [o, a, s], e[0]);
      f = b[0], g = b[1], _ = b[2];
    } else if (e === "SAME_UPPER") {
      f = Math.ceil(t / o), g = Math.ceil(n / a), _ = Math.ceil(r / s);
      let b = (f - 1) * o + u - t, w = (g - 1) * a + d - n, x2 = (_ - 1) * s + c - r, v = Math.floor(b / 2), $ = b - v, T = Math.floor(w / 2), C = w - T, A = Math.floor(x2 / 2), I = x2 - A;
      m = { top: T, bottom: C, left: A, right: I, front: v, back: $ };
    } else throw Error(`Unknown padding parameter: ${e}`);
    return { padInfo: m, outDepth: f, outHeight: g, outWidth: _ };
  }, Ku = (e, t, n, r, o, a = false, s = "channelsLast") => {
    let u, d, c, m, f;
    if (s === "channelsLast") [u, d, c, m, f] = e;
    else if (s === "channelsFirst") [u, f, d, c, m] = e;
    else throw new Error(`Unknown dataFormat ${s}`);
    let [g, , _, b, w] = t, [x2, v, $] = qu(n), [T, C, A] = qu(r), I = an(_, T), z2 = an(b, C), D = an(w, A), { padInfo: R, outDepth: H, outHeight: q, outWidth: Y } = wf(o, d, c, m, x2, v, $, I, z2, D), ne = a ? g * f : g, F2 = [0, 0, 0, 0, 0];
    return s === "channelsFirst" ? F2 = [u, ne, H, q, Y] : s === "channelsLast" && (F2 = [u, H, q, Y, ne]), { batchSize: u, dataFormat: s, inDepth: d, inHeight: c, inWidth: m, inChannels: f, outDepth: H, outHeight: q, outWidth: Y, outChannels: ne, padInfo: R, strideDepth: x2, strideHeight: v, strideWidth: $, filterDepth: _, filterHeight: b, filterWidth: w, effectiveFilterDepth: I, effectiveFilterHeight: z2, effectiveFilterWidth: D, dilationDepth: T, dilationHeight: C, dilationWidth: A, inShape: e, outShape: F2, filterShape: t };
  }, Zu = (e, t, n, r, o, a) => {
    let s = a === "channelsLast", u = s ? e[0].dims[3] : e[0].dims[1], d = false, c = [64, 1, 1], m = { x: n.map(($, T) => T) }, f = [Math.ceil(bf(m.x.map(($) => n[$])) / c[0]), 1, 1];
    le("verbose", () => `[conv3d_naive_webgpu] dispatch = ${f}`);
    let g = d ? s && u % 4 !== 0 ? 3 : 4 : 1, _ = E.size(n), b = [{ type: 12, data: _ }, { type: 12, data: r }, { type: 12, data: o }, { type: 12, data: t.strides }, { type: 12, data: t.dilations }];
    Ze(t, b), b.push(...W(e[0].dims, e[1].dims));
    let w = ["rank", "rank"], x2 = e.length === 3;
    x2 && (b.push(...W(e[2].dims)), w.push("rank")), b.push(...W(n));
    let v = ($) => {
      let T = [{ name: "output_size", type: "u32" }, { name: "filter_dims", type: "u32", length: r.length }, { name: "pads", type: "u32", length: o.length }, { name: "strides", type: "u32", length: t.strides.length }, { name: "dilations", type: "u32", length: t.dilations.length }];
      Qe(t, T);
      let C = d ? 4 : 1, A = ve(e[0].dataType), I = P("x", e[0].dataType, e[0].dims.length, g === 3 ? 1 : g), z2 = P("W", e[1].dataType, e[1].dims.length, C), D = [I, z2], R = N("result", e[0].dataType, n.length, C), H = "";
      if (x2) {
        let ne = P("bias", e[2].dataType, e[2].dims.length, C);
        D.push(ne), H += `
        fn getBiasByOutputCoords(coords : array<u32, 5>) -> ${d ? `vec4<${A}>` : A} {
          return bias[${s ? K("coords", 4, 5) : K("coords", 1, 5)}${d ? "/ 4" : ""}];
        }`;
      }
      let q = Ae(g, A), Y = Ke(t, q, A);
      return `
            ${H}
            fn getX(d0 : u32, d1 : u32, d2 : u32, d3 : u32, d4 : u32) -> f32 {
              let aIndices = array<u32, 5>(d0, d1, d2, d3, d4);
              return ${I.getByIndices("aIndices")};
            }
            fn getW(d0 : u32, d1 : u32, d2 : u32, d3 : u32, d4 : u32) -> f32 {
              let aIndices = array<u32, 5>(d0, d1, d2, d3, d4);
              return ${z2.getByIndices("aIndices")};
            }
          ${$.registerUniforms(T).declareVariables(...D, R)}
          ${$.mainStart()}
          ${$.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
              let coords = ${R.offsetToIndices("global_idx")};
              let batch = ${K("coords", 0, I.rank)};
              let d2 = ${s ? K("coords", I.rank - 1, I.rank) : K("coords", 1, I.rank)};
              let xFRCCorner = vec3<u32>(${s ? K("coords", 1, I.rank) : K("coords", 2, I.rank)},
              ${s ? K("coords", 2, I.rank) : K("coords", 3, I.rank)},
              ${s ? K("coords", 3, I.rank) : K("coords", 4, I.rank)}) * uniforms.strides - uniforms.pads;
              let xFCorner = xFRCCorner.x;
              let xRCorner = xFRCCorner.y;
              let xCCorner = xFRCCorner.z;
              let xShapeY = ${s ? K("uniforms.x_shape", 1, I.rank) : K("uniforms.x_shape", 2, I.rank)};
              let xShapeZ = ${s ? K("uniforms.x_shape", 2, I.rank) : K("uniforms.x_shape", 3, I.rank)};
              let xShapeW = ${s ? K("uniforms.x_shape", 3, I.rank) : K("uniforms.x_shape", 4, I.rank)};
              let xShapeU = ${s ? K("uniforms.x_shape", 4, I.rank) : K("uniforms.x_shape", 1, I.rank)};
              let inputDepthNearestVec4 = (xShapeU / 4) * 4;
              let inputDepthVec4Remainder = xShapeU % 4;

              var value = 0.0;
              for (var wF = 0u; wF < uniforms.filter_dims[0]; wF++) {
                let xF = xFCorner + wF * uniforms.dilations[0];
                if (xF < 0 || xF >= xShapeY) {
                  continue;
                }

                for (var wR = 0u; wR < uniforms.filter_dims[1]; wR++) {
                  let xR = xRCorner + wR * uniforms.dilations[1];
                  if (xR < 0 || xR >= xShapeZ) {
                    continue;
                  }

                  for (var wC = 0u; wC < uniforms.filter_dims[2]; wC++) {
                    let xC = xCCorner + wC * uniforms.dilations[2];
                    if (xC < 0 || xC >= xShapeW) {
                      continue;
                    }

                    for (var d1 = 0u; d1 < inputDepthNearestVec4; d1 += 4) {
                      ${s ? `let xValues = vec4<f32>(
                               getX(batch, xF, xR, xC, d1),
                               getX(batch, xF, xR, xC, d1 + 1),
                               getX(batch, xF, xR, xC, d1 + 2),
                               getX(batch, xF, xR, xC, d1 + 3));
                            ` : `let xValues = vec4<f32>(
                               getX(batch, d1, xF, xR, xC),
                               getX(batch, d1 + 1, xF, xR, xC),
                               getX(batch, d1 + 2, xF, xR, xC),
                               getX(batch, d1 + 3, xF, xR, xC));
                            `}
                            let wValues = vec4<f32>(
                              getW(d2, d1, wF, wR, wC),
                              getW(d2, d1 + 1, wF, wR, wC),
                              getW(d2, d1 + 2, wF, wR, wC),
                              getW(d2, d1 + 3, wF, wR, wC));
                      value += dot(xValues, wValues);
                    }
                    if (inputDepthVec4Remainder == 1) {
                        ${s ? `value += getX(batch, xF, xR, xC, inputDepthNearestVec4)
                          * getW(d2, inputDepthNearestVec4, wF, wR, wC);` : `value += getX(batch, inputDepthNearestVec4, xF, xR, xC)
                          * getW(d2, inputDepthNearestVec4, wF, wR, wC);`}
                    } else if (inputDepthVec4Remainder == 2) {
                      ${s ? `let xValues = vec2<f32>(
                        getX(batch, xF, xR, xC, inputDepthNearestVec4),
                        getX(batch, xF, xR, xC, inputDepthNearestVec4 + 1));
                      ` : `let xValues = vec2<f32>(
                        getX(batch, inputDepthNearestVec4, xF, xR, xC),
                        getX(batch, inputDepthNearestVec4 + 1, xF, xR, xC));
                    `}
                    let wValues = vec2<f32>(
                      getW(d2, inputDepthNearestVec4, wF, wR, wC),
                      getW(d2, inputDepthNearestVec4 + 1, wF, wR, wC));
                      value += dot(xValues, wValues);
                    } else if (inputDepthVec4Remainder == 3) {
                      ${s ? `let xValues = vec3<f32>(
                        getX(batch, xF, xR, xC, inputDepthNearestVec4),
                        getX(batch, xF, xR, xC, inputDepthNearestVec4 + 1),
                        getX(batch, xF, xR, xC, inputDepthNearestVec4 + 2));
                      ` : `let xValues = vec3<f32>(
                        getX(batch, inputDepthNearestVec4, xF, xR, xC),
                        getX(batch, inputDepthNearestVec4 + 1, xF, xR, xC),
                        getX(batch, inputDepthNearestVec4 + 2, xF, xR, xC));
                    `}
                    let wValues = vec3<f32>(
                      getW(d2, inputDepthNearestVec4, wF, wR, wC),
                      getW(d2, inputDepthNearestVec4 + 1, wF, wR, wC),
                      getW(d2, inputDepthNearestVec4 + 2, wF, wR, wC));
                      value += dot(xValues, wValues);
                    }
                  }
                }
              }
              ${x2 ? "value = value + getBiasByOutputCoords(coords)" : ""};
              ${Y}
              result[global_idx] = f32(value);
          }`;
    };
    return { name: "Conv3DNaive", shaderCache: { hint: `${t.cacheKey};${s};${g};${x2}`, inputDependencies: w }, getRunData: () => ({ outputs: [{ dims: n, dataType: e[0].dataType }], dispatchGroup: { x: f[0], y: f[1], z: f[2] }, programUniforms: b }), getShaderSource: v };
  };
});
var Yu;
var Xu;
var Ju = L(() => {
  "use strict";
  ee();
  ae();
  ue();
  Tt();
  Yu = (e, t, n, r) => {
    let o = e.length > 2, a = o ? "value += b[output_channel];" : "", s = e[0].dims, u = e[1].dims, d = t.format === "NHWC", c = d ? n[3] : n[1], m = c / t.group, f = d && m >= 4 ? he(c) : 1, g = E.size(n) / f, _ = [{ type: 12, data: g }, { type: 12, data: t.dilations }, { type: 12, data: [t.strides[0], t.strides[1]] }, { type: 12, data: [t.pads[0], t.pads[1]] }, { type: 12, data: m }];
    Ze(t, _), _.push(...W(s, [u[0], u[1], u[2], u[3] / f]));
    let b = o ? ["rank", "rank", "rank"] : ["rank", "rank"];
    _.push(...W([n[0], n[1], n[2], n[3] / f]));
    let w = (x2) => {
      let v = N("output", e[0].dataType, n.length, f), $ = ve(v.type.tensor), T = Ke(t, v.type.value, $), C = P("x", e[0].dataType, s.length), A = P("w", e[1].dataType, u.length, f), I = [C, A];
      o && I.push(P("b", e[2].dataType, e[2].dims, f));
      let z2 = [{ name: "output_size", type: "u32" }, { name: "dilations", type: "u32", length: t.dilations.length }, { name: "strides", type: "u32", length: 2 }, { name: "pads", type: "u32", length: 2 }, { name: "output_channels_per_group", type: "u32" }];
      Qe(t, z2);
      let D = d ? `
      for (var wHeight: u32 = 0u; wHeight < uniforms.w_shape[0]; wHeight++) {
        let xHeight = xRCCorner.x + wHeight * uniforms.dilations[0];

        if (xHeight < 0u || xHeight >= uniforms.x_shape[1]) {
          continue;
        }

        for (var wWidth: u32 = 0u; wWidth < uniforms.w_shape[1]; wWidth++) {
          let xWidth = xRCCorner.y + wWidth * uniforms.dilations[1];
          if (xWidth < 0u || xWidth >= uniforms.x_shape[2]) {
            continue;
          }

          for (var wInChannel: u32 = 0u; wInChannel < uniforms.w_shape[2]; wInChannel++) {
            let input_channel = in_channel_offset + wInChannel;
            let xVal = ${C.get("batch", "xHeight", "xWidth", "input_channel")};
            let wVal = ${A.get("wHeight", "wWidth", "wInChannel", "output_channel")};
            value += xVal * wVal;
          }
        }
      }
      ` : `
      for (var wInChannel: u32 = 0u; wInChannel < uniforms.w_shape[1]; wInChannel++) {
        let input_channel = in_channel_offset + wInChannel;
        for (var wHeight: u32 = 0u; wHeight < uniforms.w_shape[2]; wHeight++) {
          let xHeight = xRCCorner.x + wHeight * uniforms.dilations[0];

          if (xHeight < 0u || xHeight >= uniforms.x_shape[2]) {
            continue;
          }

          for (var wWidth: u32 = 0u; wWidth < uniforms.w_shape[3]; wWidth++) {
            let xWidth = xRCCorner.y + wWidth * uniforms.dilations[1];
            if (xWidth < 0u || xWidth >= uniforms.x_shape[3]) {
              continue;
            }

            let xVal = ${C.get("batch", "input_channel", "xHeight", "xWidth")};
            let wVal = ${A.get("output_channel", "wInChannel", "wHeight", "wWidth")};
            value += xVal * wVal;
          }
        }
      }
      `;
      return `
  ${x2.registerUniforms(z2).declareVariables(...I, v)}

  ${x2.mainStart()}
    ${x2.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}

    let outputIndices = ${v.offsetToIndices("global_idx")};
    let batch: u32 = outputIndices[0];
    let output_channel: u32 = outputIndices[${d ? 3 : 1}];
    let xRCCorner: vec2<u32> = vec2<u32>(outputIndices[${d ? 1 : 2}], outputIndices[${d ? 2 : 3}]) * uniforms.strides - uniforms.pads;
    let group_id: u32 = output_channel * ${f} / uniforms.output_channels_per_group;
    var in_channel_offset = group_id * uniforms.w_shape[${d ? 2 : 1}];

    var value: ${v.type.value} = ${v.type.value}(0);
    ${D}
    ${a}
    ${T}
    ${v.setByOffset("global_idx", "value")}
  }`;
    };
    return { name: "GroupedConv", shaderCache: { hint: `${t.cacheKey}_${f}`, inputDependencies: b }, getRunData: () => ({ outputs: [{ dims: r ? r(n) : n, dataType: e[0].dataType }], dispatchGroup: { x: Math.ceil(g / 64) }, programUniforms: _ }), getShaderSource: w };
  }, Xu = (e, t, n, r) => {
    let o = e.length > 2, a = he(n[3]), s = he(n[2]), u = E.size(n) / a / s, d = [e[0].dims[0], e[0].dims[1], e[0].dims[2], e[0].dims[3] / a], c = [e[1].dims[0], e[1].dims[1], e[1].dims[2], e[1].dims[3] / a], m = [n[0], n[1], n[2], n[3] / a], f = [{ type: 12, data: u }, { type: 6, data: [t.strides[0], t.strides[1]] }, { type: 6, data: [t.pads[0], t.pads[1]] }];
    Ze(t, f), f.push(...W(d, c, m));
    let g = (s - 1) * t.strides[1] + c[1], _ = (b) => {
      let w = N("output", e[0].dataType, m.length, a), x2 = ve(w.type.tensor), v = Ke(t, w.type.value, x2), $ = P("x", e[0].dataType, d.length, a), T = P("w", e[1].dataType, c.length, a), C = [$, T];
      o && C.push(P("b", e[2].dataType, e[2].dims, a));
      let A = o ? "value += b[output_channel];" : "", I = [{ name: "output_size", type: "u32" }, { name: "strides", type: "i32", length: 2 }, { name: "pads", type: "i32", length: 2 }];
      return Qe(t, I), `
  ${b.registerUniforms(I).declareVariables(...C, w)}
  ${b.mainStart()}
    ${b.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
    let width0 = uniforms.output_shape[3];
    let output_channel = global_idx % width0;
    var index1 = global_idx / width0;
    let width1 = uniforms.output_shape[2] / ${s}u;
    let col = (index1 % width1) * ${s}u;
    index1 = index1 / width1;
    let row = index1 % uniforms.output_shape[1];
    let batch = index1 / uniforms.output_shape[1];

    let x_corner = vec2<i32>(i32(row), i32(col)) * uniforms.strides - uniforms.pads;

    var x_vals: array<${$.type.value}, ${g}>;
    var values: array<${w.type.value}, ${s}>;
    let input_channel = output_channel;
    // Use constant instead of uniform can give better performance for w's height/width.
    for (var w_height: u32 = 0u; w_height < ${c[0]}; w_height++) {
      let x_height = x_corner.x + i32(w_height);
      if (x_height >= 0 && u32(x_height) < uniforms.x_shape[1]) {
        for (var i = 0; i < ${g}; i++) {
          let x_width = x_corner.y + i;
          if (x_width >= 0 && u32(x_width) < uniforms.x_shape[2]) {
            x_vals[i] = ${$.get("batch", "u32(x_height)", "u32(x_width)", "input_channel")};
          } else {
            x_vals[i] = ${$.type.value}(0);
          }
        }
        for (var w_width: u32 = 0u; w_width < ${c[1]}; w_width++) {
          let w_val = ${T.get("w_height", "w_width", "0", "output_channel")};
          for (var i = 0u; i < ${s}u; i++) {
            values[i] = fma(x_vals[i * u32(uniforms.strides[1]) + w_width], w_val, values[i]);
          }
        }
      }
    }

    for (var i = 0u; i < ${s}u; i++) {
      var value = values[i];
      ${A}
      ${v}
      ${w.set("batch", "row", "col + i", "output_channel", "value")};
    }
  }`;
    };
    return { name: "GroupedConv-Vectorize", shaderCache: { hint: `${t.cacheKey};${a};${s};${g};${c[0]};${c[1]}`, inputDependencies: o ? ["rank", "rank", "type"] : ["rank", "rank"] }, getRunData: () => ({ outputs: [{ dims: r ? r(n) : n, dataType: e[0].dataType }], dispatchGroup: { x: Math.ceil(u / 64) }, programUniforms: f }), getShaderSource: _ };
  };
});
var vf;
var $o;
var $f;
var xo;
var So;
var el;
var xf;
var Sf;
var To;
var tl = L(() => {
  "use strict";
  ae();
  Fu();
  Qu();
  on();
  Ju();
  Tt();
  nn();
  ct();
  vf = (e, t, n, r, o, a) => {
    let s = e[0], u = e.slice(a ? 1 : 2, a ? 3 : 4), d = u.length, c = t[0], f = t.slice(2).map((b, w) => b + (b - 1) * (n[w] - 1)), _ = u.map((b, w) => b + r[w] + r[w + d]).map((b, w) => Math.floor((b - f[w] + o[w]) / o[w]));
    return _.splice(0, 0, s), _.splice(a ? 3 : 1, 0, c), _;
  }, $o = [2, 3, 1, 0], $f = (e, t) => {
    if (!e || e.length !== 2 && e.length !== 3) throw new Error("Conv requires 2 or 3 inputs");
    if (e[0].dims.length > 5) throw new Error("greater than 5D is not supported");
    if (e[0].dims.length !== e[1].dims.length) throw new Error("filter does not have same dimension as input");
    let n = e[0].dims[t.format === "NHWC" ? e[0].dims.length - 1 : 1], r = e[1].dims[1] * t.group;
    if (n !== r) throw new Error("FILTER_IN_CHANNEL should be equal to DATA_CHANNEL");
    if (e.length === 3 && (e[2].dims.length !== 1 || e[1].dims[0] !== e[2].dims[0])) throw new Error("invalid bias");
    let o = e[0].dims.length - 2;
    if (t.dilations.length !== o) throw new Error(`dilations should be ${o}D`);
    if (t.strides.length !== o) throw new Error(`strides should be ${o}D`);
    if (t.pads.length !== o * 2) throw new Error(`pads should be ${o * 2}D`);
    if (t.kernelShape.length !== 0 && t.kernelShape.length !== e[1].dims.length - 2) throw new Error("invalid kernel shape");
  }, xo = (e, t) => {
    let n = e.kernelShape.slice();
    n.length < t[1].dims.length - 2 && n.push(...Array(t[1].dims.length - 2 - n.length).fill(0));
    for (let a = 2; a < t[1].dims.length; ++a) n[a - 2] === 0 && (n[a - 2] = t[1].dims[a]);
    let r = e.pads.slice();
    Dt.adjustPadsBasedOnAutoPad(t[0].dims, e.strides, e.dilations, n, r, e.format === "NHWC", e.autoPad);
    let o = Object.assign({}, e);
    return Object.assign(o, { kernelShape: n, pads: r }), o;
  }, So = (e) => {
    let t = en(e), n = e.format, r = ["NOTSET", "VALID", "SAME_UPPER", "SAME_LOWER"][e.auto_pad], o = e.dilations, a = e.group, s = e.kernel_shape, u = e.pads, d = e.strides, c = e.w_is_const();
    return { autoPad: r, format: n, dilations: o, group: a, kernelShape: s, pads: u, strides: d, wIsConst: c, ...t, cacheKey: `${e.format};${t.activation};` };
  }, el = (e, t, n, r) => {
    let o = n.format === "NHWC", a = vf(t[0].dims, t[1].dims, n.dilations, n.pads, n.strides, o);
    if (n.group !== 1) {
      let I = [t[0]];
      if (o) {
        let D = e.kernelCustomData.wT ?? e.compute(Pe(t[1], $o), { inputs: [1], outputs: [n.wIsConst ? -2 : -1] })[0];
        n.wIsConst && !e.kernelCustomData.wT && (e.kernelCustomData.wT = D), I.push(D);
      } else I.push(t[1]);
      t.length === 3 && I.push(t[2]), !e.adapterInfo.isArchitecture("ampere") && o && t[1].dims[0] === n.group && t[1].dims[1] === 1 && n.dilations[0] === 1 && n.dilations[1] === 1 ? e.compute(Xu(I, n, a, r), { inputs: I }) : e.compute(Yu(I, n, a, r), { inputs: I });
      return;
    }
    let s = t.length === 3, u = t[0].dims[o ? 1 : 2], d = t[0].dims[o ? 2 : 3], c = t[0].dims[o ? 3 : 1], m = t[1].dims[2], f = t[1].dims[3], g = a[o ? 1 : 2], _ = a[o ? 2 : 3], b = a[o ? 3 : 1], w = o && m === u && f === d && n.pads[0] === 0 && n.pads[1] === 0;
    if (w || m === 1 && f === 1 && n.dilations[0] === 1 && n.dilations[1] === 1 && n.strides[0] === 1 && n.strides[1] === 1 && n.pads[0] === 0 && n.pads[1] === 0) {
      let I = a[0], z2, D, R, H = [];
      if (o) {
        let ne = e.kernelCustomData.wT ?? e.compute(Pe(t[1], $o), { inputs: [1], outputs: [n.wIsConst ? -2 : -1] })[0];
        if (n.wIsConst && !e.kernelCustomData.wT && (e.kernelCustomData.wT = ne), w) {
          let F2 = u * d * c;
          z2 = t[0].reshape([1, I, F2]), D = ne.reshape([1, F2, b]), R = [1, I, b];
        } else z2 = t[0].reshape([I, u * d, c]), D = ne.reshape([1, c, b]), R = [I, g * _, b];
        H.push(z2), H.push(D);
      } else z2 = t[0].reshape([I, c, u * d]), D = t[1].reshape([1, b, c]), R = [I, b, g * _], H.push(D), H.push(z2);
      s && H.push(t[2]);
      let q = R[2], Y = H[0].dims[H[0].dims.length - 1];
      q < 8 && Y < 8 ? e.compute(rn(H, n, a, R, o, r), { inputs: H }) : e.compute(ar(H, n, a, R, o, r), { inputs: H });
      return;
    }
    let x2 = true, v = e.kernelCustomData.wT ?? e.compute(Pe(t[1], $o), { inputs: [1], outputs: [n.wIsConst ? -2 : -1] })[0];
    n.wIsConst && !e.kernelCustomData.wT && (e.kernelCustomData.wT = v);
    let $ = [t[0], v];
    s && $.push(t[2]);
    let T = o ? g * _ : b, C = o ? b : g * _, A = m * f * c;
    e.compute(Hu($, n, a, T, C, A, s, x2, r), { inputs: $ });
  }, xf = (e, t) => {
    let n = t.format === "NHWC", r = [e.inputs[0].reshape(n ? [e.inputs[0].dims[0], 1, e.inputs[0].dims[1], e.inputs[0].dims[2]] : [e.inputs[0].dims[0], e.inputs[0].dims[1], 1, e.inputs[0].dims[2]]), e.inputs[1].reshape([e.inputs[1].dims[0], e.inputs[1].dims[1], 1, e.inputs[1].dims[2]])];
    e.inputs.length === 3 && r.push(e.inputs[2]);
    let o = [0, t.pads[0], 0, t.pads[1]], a = [1].concat(t.strides), s = [1].concat(t.dilations), u = [1].concat(t.kernelShape), d = xo({ ...t, pads: o, strides: a, dilations: s, kernelShape: u }, r);
    el(e, r, d, (c) => n ? [c[0], c[2], c[3]] : [c[0], c[1], c[3]]);
  }, Sf = (e, t, n) => {
    let r = n.format === "NHWC" ? "channelsLast" : "channelsFirst", o = xo(n, t), a = n.autoPad === "NOTSET" ? n.pads : n.autoPad, s = Ku(t[0].dims, t[1].dims, n.strides, n.dilations, a, false, r);
    e.compute(Zu(t, o, s.outShape, [s.filterDepth, s.filterHeight, s.filterWidth], [s.padInfo.front, s.padInfo.top, s.padInfo.left], r));
  }, To = (e, t) => {
    if ($f(e.inputs, t), e.inputs[0].dims.length === 3) xf(e, t);
    else if (e.inputs[0].dims.length === 5) Sf(e, e.inputs, t);
    else {
      let n = xo(t, e.inputs);
      el(e, e.inputs, n);
    }
  };
});
var rl;
var nl = L(() => {
  "use strict";
  ee();
  et();
  ae();
  ue();
  rl = (e, t, n) => {
    let r = e.length > 2, o = t.outputShape, a = t.format === "NHWC", s = t.group, u = e[1].dims, d = u[2] / s, c = u[3], m = a ? he(d) : 1, f = a && c === 1 && d >= 4, g = f ? Math.floor(d / 4) * 4 : Math.floor(d / m) * m, _ = d - g, b = a ? he(c) : 1, w = a ? c === 1 ? m : b : 1, x2 = E.size(o) / b, v = [Math.ceil(x2 / 64), 1, 1];
    le("verbose", () => `[conv2d_backprop_webgpu] dispatch = ${v}`);
    let $ = ["rank", "rank"], T = [t.strides[0], t.strides[1]], C = [t.kernelShape[a ? 1 : 2], t.kernelShape[a ? 2 : 3]], A = [t.dilations[0], t.dilations[1]], I = [C[0] + (t.dilations[0] <= 1 ? 0 : (t.kernelShape[a ? 1 : 2] - 1) * (t.dilations[0] - 1)), C[1] + (t.dilations[1] <= 1 ? 0 : (t.kernelShape[a ? 2 : 3] - 1) * (t.dilations[1] - 1))], z2 = [I[0] - 1 - Math.floor((t.pads[0] + t.pads[2]) / 2), I[1] - 1 - Math.floor((t.pads[1] + t.pads[3]) / 2)], D = [{ type: 12, data: x2 }, { type: 12, data: T }, { type: 12, data: C }, { type: 12, data: A }, { type: 12, data: I }, { type: 6, data: z2 }, { type: 12, data: g }, { type: 12, data: d }, { type: 12, data: c }, ...W(e[0].dims, e[1].dims)];
    r && (D.push(...W(e[2].dims)), $.push("rank")), D.push(...W(o));
    let R = (H) => {
      let q = [{ name: "output_size", type: "u32" }, { name: "strides", type: "u32", length: T.length }, { name: "filter_dims", type: "u32", length: C.length }, { name: "dilations", type: "u32", length: C.length }, { name: "effective_filter_dims", type: "u32", length: I.length }, { name: "pads", type: "i32", length: z2.length }, { name: "input_channels_per_group_int", type: "u32" }, { name: "input_channels_per_group", type: "u32" }, { name: "output_channels_per_group", type: "u32" }], Y = ve(e[0].dataType), ne = a ? 1 : 2, F2 = a ? 2 : 3, me = a ? 3 : 1, oe2 = P("W", e[1].dataType, e[1].dims.length, w), j2 = P("Dy", e[0].dataType, e[0].dims.length, m), ie = [j2, oe2];
      r && ie.push(P("bias", e[2].dataType, [o[me]].length, b));
      let Z = N("result", e[0].dataType, o.length, b), ce = () => {
        let J = "";
        if (f) m === 4 ? J += `
        let xValue = ${j2.getByOffset("x_offset")};
        let wValue = ${oe2.getByOffset("w_offset")};
        dotProd = dotProd + dot(xValue, wValue);
        x_offset += 1u;
        w_offset += 1u;` : m === 2 ? J += `
          dotProd = dotProd + dot(vec4<${Y}>(${j2.getByOffset("x_offset")}, ${j2.getByOffset("x_offset + 1u")}), vec4<${Y}>(${oe2.getByOffset("w_offset")}, ${oe2.getByOffset("w_offset + 1u")}));
          x_offset += 2u;
          w_offset += 2u;` : m === 1 && (J += `
          dotProd = dotProd + dot(vec4<${Y}>(${j2.getByOffset("x_offset")}, ${j2.getByOffset("x_offset + 1u")}, ${j2.getByOffset("x_offset + 2u")}, ${j2.getByOffset("x_offset + 3u")}), vec4<${Y}>(${oe2.getByOffset("w_offset")}, ${oe2.getByOffset("w_offset + 1u")}, ${oe2.getByOffset("w_offset + 2u")}, ${oe2.getByOffset("w_offset + 3u")}));
          x_offset += 4u;
          w_offset += 4u;`);
        else if (J += `
                  let xValue = ${a ? j2.getByOffset(`${j2.indicesToOffset(`${j2.type.indices}(batch, idyR, idyC, inputChannel)`)} / ${m}`) : j2.get("batch", "inputChannel", "idyR", "idyC")};
        `, m === 1) J += `
          let w_offset = ${oe2.indicesToOffset(`${oe2.type.indices}(u32(wRPerm), u32(wCPerm), inputChannel, wOutChannel)`)};
          let wValue = ${oe2.getByOffset(`w_offset / ${w}`)};
          dotProd = dotProd + xValue * wValue;`;
        else for (let V = 0; V < m; V++) J += `
            let wValue${V} = ${oe2.getByOffset(`${oe2.indicesToOffset(`${oe2.type.indices}(u32(wRPerm), u32(wCPerm), inputChannel + ${V}, wOutChannel)`)} / ${w}`)};
            dotProd = dotProd + xValue[${V}] * wValue${V};`;
        return J;
      }, Te2 = () => {
        if (_ === 0) return "";
        if (!f) throw new Error(`packInputAs4 ${f} is not true.`);
        let J = "";
        if (m === 1) {
          J += "dotProd = dotProd";
          for (let V = 0; V < _; V++) J += `
            + ${j2.getByOffset(`x_offset + ${V}`)} * ${oe2.getByOffset(`w_offset + ${V}`)}`;
          J += ";";
        } else if (m === 2) {
          if (_ !== 2) throw new Error(`Invalid inputChannelsRemainder ${_}.`);
          J += `
          let xValue = ${j2.getByOffset("x_offset")};
          let wValue = ${oe2.getByOffset("w_offset")};
          dotProd = dotProd + dot(xValue, wValue);`;
        }
        return J;
      }, pe2 = `
            let outputIndices = ${Z.offsetToIndices(`global_idx * ${b}`)};
            let batch = ${Z.indicesGet("outputIndices", 0)};
            let d1 = ${Z.indicesGet("outputIndices", me)};
            let r = ${Z.indicesGet("outputIndices", ne)};
            let c = ${Z.indicesGet("outputIndices", F2)};
            let dyCorner = vec2<i32>(i32(r), i32(c)) - uniforms.pads;
            let dyRCorner = dyCorner.x;
            let dyCCorner = dyCorner.y;
            let groupId = d1 / uniforms.output_channels_per_group;
            let wOutChannel = d1 - groupId * uniforms.output_channels_per_group;
            // Convolve dy(?, ?, d2) with w(:, :, d1, d2) to compute dx(xR, xC, d1).
            // ? = to be determined. : = across all values in that axis.
            var dotProd = ${Z.type.value}(0.0);
            var wR: u32 = 0;
            if (uniforms.dilations.x == 1) {
              // Minimum wR >= 0 that satisfies (dyRCorner + wR) % (uniforms.strides.x) == 0
              wR = u32(((dyRCorner + i32(uniforms.strides.x) - 1) / i32(uniforms.strides.x)) * i32(uniforms.strides.x) - dyRCorner);
            }
            for (; wR < uniforms.effective_filter_dims.x; wR = wR + 1) {
              if (wR % uniforms.dilations.x != 0) {
                continue;
              }
              let dyR = (${Y}(dyRCorner) + ${Y}(wR)) / ${Y}(uniforms.strides[0]);
              let wRPerm = uniforms.filter_dims.x - 1 - wR / uniforms.dilations.x;
              if (dyR < 0.0 || dyR >= ${Y}(uniforms.Dy_shape[${ne}]) || fract(dyR) > 0.0 ||
                  wRPerm < 0) {
                continue;
              }
              let idyR: u32 = u32(dyR);
              var wC: u32 = 0;
              if (uniforms.dilations.y == 1) {
                // Minimum wC >= 0 that satisfies (dyCCorner + wC) % (uniforms.strides.y) == 0
                wC = u32(((dyCCorner + i32(uniforms.strides.y) - 1) / i32(uniforms.strides.y)) * i32(uniforms.strides.y) - dyCCorner);
              }
              for (; wC < uniforms.effective_filter_dims.y; wC = wC + 1) {
                if (wC % uniforms.dilations.y != 0) {
                  continue;
                }
                let dyC = (${Y}(dyCCorner) + ${Y}(wC)) / ${Y}(uniforms.strides.y);
                let wCPerm = uniforms.filter_dims.y - 1 - wC / uniforms.dilations.y;
                if (dyC < 0.0 || dyC >= ${Y}(uniforms.Dy_shape[${F2}]) ||
                    fract(dyC) > 0.0 || wCPerm < 0) {
                  continue;
                }
                let idyC: u32 = u32(dyC);
                var inputChannel = groupId * uniforms.input_channels_per_group;
                ${f ? `
                var x_offset = ${j2.indicesToOffset(`${j2.type.indices}(batch, idyR, idyC, inputChannel)`)} / ${m};
                var w_offset = ${oe2.indicesToOffset(`${oe2.type.indices}(wRPerm, wCPerm, inputChannel, wOutChannel)`)} / ${w};
                  ` : ""}
                for (var d2: u32 = 0; d2 < uniforms.input_channels_per_group_int; d2 = d2 + ${f ? 4 : m}) {
                  ${ce()}
                  inputChannel = inputChannel + ${f ? 4 : m};
                }
                ${Te2()}
                wC = wC + uniforms.strides.y - 1;
              }
              wR = wR + uniforms.strides[0] - 1;
            }
            let value = dotProd${r ? ` + bias[d1 / ${b}]` : ""};
            ${Z.setByOffset("global_idx", "value")};
          `;
      return `
    ${H.registerUniforms(q).declareVariables(...ie, Z)}
      ${H.mainStart()}
      ${H.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")};
    ${pe2}}`;
    };
    return { name: "ConvTranspose2D", shaderCache: { hint: `${t.cacheKey};${m}${w}${b}${f}${_}`, inputDependencies: $ }, getRunData: () => ({ dispatchGroup: { x: v[0], y: v[1], z: v[2] }, outputs: [{ dims: n ? n(o) : o, dataType: e[0].dataType }], programUniforms: D }), getShaderSource: R };
  };
});
var Tf;
var Cf;
var If;
var ol;
var il;
var Af;
var al;
var Ef;
var sl;
var ul = L(() => {
  "use strict";
  nl();
  Tt();
  ct();
  Tf = (e, t, n, r, o, a) => (e - 1) * t + n + (r - 1) * o + 1 - a, Cf = (e, t, n, r, o) => {
    let a = Math.floor(e / 2);
    t === "SAME_UPPER" ? (n[r] = a, n[o] = e - a) : t === "SAME_LOWER" && (n[r] = e - a, n[o] = a);
  }, If = (e, t, n, r, o, a, s, u, d, c) => {
    let m = e.length - 2, f = c.length === 0;
    d.length < m && d.push(...Array(m - d.length).fill(0));
    let g = e[0], _ = t[u ? 3 : 1] * o;
    for (let b = 0, w = e.length - m - (u ? 1 : 0); b < m; ++b, ++w) {
      let x2 = e[w], v = f ? x2 * s[b] : c[b], $ = Tf(x2, s[b], a[b], t[w], n[b], v);
      Cf($, r, a, b, b + m), f && c.push(s[b] * (x2 - 1) + d[b] + (t[w] - 1) * n[b] + 1 - a[b] - a[b + m]);
    }
    c.splice(0, 0, g), c.splice(u ? 3 : 1, 0, _);
  }, ol = (e, t) => {
    let n = e.kernelShape.slice();
    if (e.kernelShape.length === 0 || e.kernelShape.reduce((f, g) => f * g, 1) === 0) {
      n.length = 0;
      for (let f = 2; f < t[1].dims.length; ++f) n.push(t[1].dims[f]);
    }
    let r = e.format === "NHWC";
    n.splice(0, 0, t[1].dims[0]), n.splice(r ? 3 : 1, 0, t[1].dims[1]);
    let o = e.pads.slice(), a = e.outputShape.slice(), s = e.outputPadding.slice(), u = t[0].dims, d = e.dilations.slice();
    if (d.reduce((f, g) => f + g, 0) === 0) {
      let f = t[0].dims.length - 2;
      d = new Array(f).fill(1);
    }
    let c = e.strides.slice();
    if (c.reduce((f, g) => f + g, 0) === 0) {
      let f = t[0].dims.length - 2;
      c = new Array(f).fill(1);
    }
    If(u, n, d, e.autoPad, e.group, o, c, r, s, a);
    let m = Object.assign({}, e);
    return Object.assign(m, { kernelShape: n, pads: o, outputPadding: s, outputShape: a, dilations: d, strides: c }), m;
  }, il = (e) => {
    let t = en(e), n = e.format, r = ["NOTSET", "VALID", "SAME_UPPER", "SAME_LOWER"][typeof e.autoPad > "u" ? 0 : e.autoPad], o = e.dilations, a = e.group, s = e.kernelShape, u = e.pads, d = e.strides, c = e.wIsConst(), m = e.outputPadding, f = e.outputShape;
    return { autoPad: r, format: n, dilations: o, group: a, kernelShape: s, outputPadding: m, outputShape: f, pads: u, strides: d, wIsConst: c, ...t, cacheKey: `${e.format};${t.activation};` };
  }, Af = (e, t) => {
    if (!e || e.length !== 2 && e.length !== 3) throw new Error("Conv requires 2 or 3 inputs");
    if (e[0].dims.length !== 4 && e[0].dims.length !== 3) throw new Error("currently only support 2-dimensional conv");
    if (e[0].dims.length !== e[1].dims.length) throw new Error("filter does not have same dimension as input");
    let n = e[0].dims[t.format === "NHWC" ? e[0].dims.length - 1 : 1], r = e[1].dims[0];
    if (n !== r) throw new Error("FILTER_IN_CHANNEL should be equal to DATA_CHANNEL");
    let o = e[1].dims[1] * t.group;
    if (e.length === 3 && (e[2].dims.length !== 1 || e[2].dims[0] !== o)) throw new Error("invalid bias");
    let a = e[0].dims.length - 2;
    if (t.dilations.reduce((m, f) => m + f, 0) > 0 && t.dilations.length !== a) throw new Error(`dilations should be ${a}D`);
    if (t.strides.reduce((m, f) => m + f, 0) > 0 && t.strides.length !== a) throw new Error(`strides should be ${a}D`);
    if (t.pads.reduce((m, f) => m + f, 0) > 0 && t.pads.length !== a * 2) throw new Error(`pads should be ${a * 2}D`);
    if (t.outputPadding.length !== a && t.outputPadding.length !== 0) throw new Error(`output_padding should be ${a}D`);
    if (t.kernelShape.reduce((m, f) => m + f, 0) > 0 && t.kernelShape.length !== 0 && t.kernelShape.length !== e[1].dims.length - 2) throw new Error("invalid kernel shape");
    if (t.outputShape.length !== 0 && t.outputShape.length !== e[0].dims.length - 2) throw new Error("invalid output shape");
  }, al = (e, t, n, r) => {
    let o = e.kernelCustomData.wT ?? e.compute(Pe(t[1], [2, 3, 0, 1]), { inputs: [1], outputs: [n.wIsConst ? -2 : -1] })[0];
    n.wIsConst && !e.kernelCustomData.wT && (e.kernelCustomData.wT = o);
    let a = [t[0], o];
    t.length === 3 && a.push(t[2]), e.compute(rl(a, n, r), { inputs: a });
  }, Ef = (e, t) => {
    let n = t.format === "NHWC", r = [e.inputs[0].reshape(n ? [e.inputs[0].dims[0], 1, e.inputs[0].dims[1], e.inputs[0].dims[2]] : [e.inputs[0].dims[0], e.inputs[0].dims[1], 1, e.inputs[0].dims[2]]), e.inputs[1].reshape([e.inputs[1].dims[0], e.inputs[1].dims[1], 1, e.inputs[1].dims[2]])];
    e.inputs.length === 3 && r.push(e.inputs[2]);
    let o = t.kernelShape;
    (o.length === 0 || o[0] === 0) && (o = [e.inputs[1].dims[2]]);
    let a = t.dilations;
    (a.length === 0 || a[0] === 0) && (a = [1]);
    let s = t.strides;
    (s.length === 0 || s[0] === 0) && (s = [1]);
    let u = t.pads;
    u.length === 0 && (u = [0, 0]), u = [0, u[0], 0, u[1]], s = [1].concat(s), a = [1].concat(a), o = [1].concat(o);
    let d = t.outputPadding;
    d = [0].concat(d);
    let c = ol({ ...t, pads: u, strides: s, dilations: a, kernelShape: o, outputPadding: d }, r);
    al(e, r, c, (m) => n ? [m[0], m[2], m[3]] : [m[0], m[1], m[3]]);
  }, sl = (e, t) => {
    if (Af(e.inputs, t), e.inputs[0].dims.length === 3) Ef(e, t);
    else {
      let n = ol(t, e.inputs);
      al(e, e.inputs, n);
    }
  };
});
var kf;
var ll;
var dl;
var cl = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  kf = (e, t, n, r) => {
    let o = E.size(t), a = t.length, s = P("input", e, a), u = N("output", e, a), d = n.dataType === 6 ? n.getInt32Array()[0] : Number(n.getBigInt64Array()[0]), c = E.normalizeAxis(d, a), m = (f) => {
      let g = ` i32(${s.indicesGet("inputIndices", "uniforms.axis")}) `, _ = K("uniforms.input_shape", "uniforms.axis", a), b = r.reverse ? g + (r.exclusive ? " + 1" : "") : "0", w = r.reverse ? _ : g + (r.exclusive ? "" : " + 1");
      return `
                ${f.registerUniform("outputSize", "u32").registerUniform("axis", "u32").declareVariables(s, u)}
                ${f.mainStart()}
                  ${f.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}
                  var inputIndices = ${u.offsetToIndices("global_idx")};
                  var sum = ${u.type.value}(0);
                  let first : i32 = ${b};
                  let last : i32 = ${w};
                  for (var i : i32 = first; i < last; i++) {
                    ${s.indicesSet("inputIndices", "uniforms.axis", "u32(i)")};
                    sum = sum + ${s.getByIndices("inputIndices")};
                  }
                  ${u.setByOffset("global_idx", "sum")};
                }`;
    };
    return { name: "CumSum", shaderCache: { hint: r.cacheKey, inputDependencies: ["rank"] }, getRunData: () => ({ outputs: [{ dims: t, dataType: e }], dispatchGroup: { x: Math.ceil(o / 64) }, programUniforms: [{ type: 12, data: o }, { type: 12, data: c }, ...W(t, t)] }), getShaderSource: m };
  }, ll = (e, t) => {
    let n = e.inputs[0].dims, r = e.inputs[0].dataType, o = e.inputs[1];
    e.compute(kf(r, n, o, t), { inputs: [0] });
  }, dl = (e) => {
    let t = e.exclusive === 1, n = e.reverse === 1;
    return te({ exclusive: t, reverse: n });
  };
});
var Pf;
var Of;
var zf;
var pl;
var ml;
var fl = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  Pf = (e) => {
    if (!e || e.length !== 1) throw new Error("DepthToSpace requires 1 input.");
    if (e[0].dims.length !== 4) throw new Error("DepthToSpace requires 4D input.");
  }, Of = (e, t, n, r) => {
    let o = [];
    o.push(`fn perm(i: ${r.type.indices}) -> ${n.type.indices} {
    var a: ${n.type.indices};`);
    for (let a = 0; a < t; ++a) o.push(n.indicesSet("a", e[a], `i[${a}]`));
    return o.push("return a;}"), o.join(`
`);
  }, zf = (e, t) => {
    let n, r, o, a, s, u, d = t.format === "NHWC", c = t.blocksize, m = t.mode === "DCR";
    d ? ([n, r, o, a] = e.dims, s = m ? [n, r, o, c, c, a / c ** 2] : [n, r, o, a / c ** 2, c, c], u = m ? [0, 1, 3, 2, 4, 5] : [0, 1, 4, 2, 5, 3]) : ([n, r, o, a] = [e.dims[0], e.dims[2], e.dims[3], e.dims[1]], s = m ? [n, c, c, a / c ** 2, r, o] : [n, a / c ** 2, c, c, r, o], u = m ? [0, 3, 4, 1, 5, 2] : [0, 1, 4, 2, 5, 3]);
    let f = e.reshape(s), g = f.dims.length, _ = e.dataType, b = P("a", _, g), w = N("output", _, g), x2 = (v) => `
  ${v.registerUniform("output_size", "u32").declareVariables(b, w)}

  ${Of(u, g, b, w)}

  ${v.mainStart()}
    ${v.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}

    let indices = ${w.offsetToIndices("global_idx")};
    let aIndices = perm(indices);

    ${w.setByOffset("global_idx", b.getByIndices("aIndices"))}
  }`;
    return { name: "DepthToSpace", shaderCache: { hint: `${e.dims};${t.blocksize};${t.mode}`, inputDependencies: ["rank"] }, getRunData: (v) => {
      let $ = d ? [n, r * c, o * c, a / c ** 2] : [n, a / c ** 2, r * c, o * c], T = E.size($), C = f.dims, A = E.sortBasedOnPerm(C, u);
      return { outputs: [{ dims: $, dataType: v[0].dataType }], dispatchGroup: { x: Math.ceil(T / 64) }, programUniforms: [{ type: 12, data: T }, ...W(C, A)] };
    }, getShaderSource: x2 };
  }, pl = (e, t) => {
    Pf(e.inputs), e.compute(zf(e.inputs[0], t));
  }, ml = (e) => te({ blocksize: e.blocksize, mode: e.mode, format: e.format });
});
var Co;
var sn;
var hl;
var Df;
var Bf;
var Io;
var Ao;
var gl;
var Mf;
var yl;
var bl;
var _l = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  Co = "[a-zA-Z]|\\.\\.\\.", sn = "(" + Co + ")+", hl = "^" + sn + "$", Df = "(" + sn + ",)*" + sn, Bf = "^" + Df + "$", Io = class {
    constructor(t = -1) {
      this.symbolToIndices = /* @__PURE__ */ new Map(), this.inputIndex = t;
    }
    addSymbol(t, n) {
      let r = this.symbolToIndices.get(t);
      r === void 0 ? r = [n] : r.push(n), this.symbolToIndices.set(t, r);
    }
  }, Ao = class {
    constructor(t, n) {
      this.equation = n;
      this.hasEllipsis = false, this.symbolToInfo = /* @__PURE__ */ new Map(), this.lhs = new Array(), this.outputDims = [];
      let [r, o] = n.includes("->") ? n.split("->", 2) : [n, ""];
      if (!r.match(RegExp(Bf))) throw new Error("Invalid LHS term");
      if (r.split(",").forEach((u, d) => {
        let c = t[d].dims.slice();
        if (!u.match(RegExp(hl))) throw new Error("Invalid LHS term");
        let m = this.processTerm(u, true, c, d);
        this.lhs.push(m);
      }), o === "") o += [...this.symbolToInfo.entries()].filter(([u, d]) => d.count === 1 || u === "...").map(([u]) => u).join("");
      else if (!o.match(RegExp(sn))) throw new Error("Invalid RHS");
      o.match(RegExp(Co, "g"))?.forEach((u) => {
        if (u === "...") this.outputDims = this.outputDims.concat(this.ellipsisDims);
        else {
          let d = this.symbolToInfo.get(u);
          if (d === void 0) throw new Error("Invalid RHS symbol");
          this.outputDims.push(d.dimValue);
        }
      }), this.rhs = this.processTerm(o, false, this.outputDims);
    }
    addSymbol(t, n, r) {
      let o = this.symbolToInfo.get(t);
      if (o !== void 0) {
        if (o.dimValue !== n && o.count !== 1) throw new Error("Dimension mismatch");
        o.count++, o.inputIndices.push(r);
      } else o = { count: 1, dimValue: n, inputIndices: [r] };
      this.symbolToInfo.set(t, o);
    }
    processTerm(t, n, r, o = -1) {
      let a = r.length, s = false, u = [], d = 0;
      if (!t.match(RegExp(hl)) && !n && t !== "") throw new Error("Invalid LHS term");
      let c = t.match(RegExp(Co, "g")), m = new Io(o);
      return c?.forEach((f, g) => {
        if (f === "...") {
          if (s) throw new Error("Only one ellipsis is allowed per input term");
          s = true;
          let _ = a - c.length + 1;
          if (_ < 0) throw new Error("Ellipsis out of bounds");
          if (u = r.slice(d, d + _), this.hasEllipsis) {
            if (this.ellipsisDims.length !== u.length || this.ellipsisDims.toString() !== u.toString()) throw new Error("Ellipsis dimensions mismatch");
          } else if (n) this.hasEllipsis = true, this.ellipsisDims = u;
          else throw new Error("Ellipsis must be specified in the LHS");
          for (let b = 0; b < u.length; b++) {
            let w = String.fromCharCode(48 + b);
            m.addSymbol(w, g + b), this.addSymbol(w, r[d++], o);
          }
        } else m.addSymbol(f, g + (this.hasEllipsis ? this.ellipsisDims.length - 1 : 0)), this.addSymbol(f, r[d++], o);
      }), m;
    }
  }, gl = (e) => e + "_max", Mf = (e, t, n, r) => {
    let a = e.map((m) => m.length).map((m, f) => P(`input${f}`, t, m)), s = E.size(r), u = N("output", t, r.length), d = [...n.symbolToInfo.keys()].filter((m) => !n.rhs.symbolToIndices.has(m)), c = (m) => {
      let f = [], g = "var prod = 1.0;", _ = "var sum = 0.0;", b = "sum += prod;", w = [], x2 = [], v = [], $ = [], T = n.symbolToInfo.size === n.rhs.symbolToIndices.size;
      n.symbolToInfo.forEach((A, I) => {
        if (n.rhs.symbolToIndices.has(I)) {
          let z2 = n.rhs.symbolToIndices.get(I)?.[0];
          z2 !== void 0 && n.lhs.forEach((D, R) => {
            if (A.inputIndices.includes(R)) {
              let H = D.symbolToIndices.get(I);
              if (H === void 0) throw new Error("Invalid symbol error");
              H.forEach((q) => {
                f.push(`${a[R].indicesSet(`input${R}Indices`, q, u.indicesGet("outputIndices", z2))}`);
              });
            }
          });
        } else n.lhs.forEach((z2, D) => {
          if (A.inputIndices.includes(D)) {
            let R = z2.symbolToIndices.get(I);
            if (R === void 0) throw new Error("Invalid symbol error");
            R.forEach((H) => {
              w.push(`${a[D].indicesSet(`input${D}Indices`, H, `${I}`)}`);
            }), $.push(`prod *= ${a[D].getByIndices(`input${D}Indices`)};`);
          }
        }), x2.push(`for(var ${I}: u32 = 0; ${I} < uniforms.${gl(I)}; ${I}++) {`), v.push("}");
      });
      let C = T ? [...f, `let sum = ${a.map((A, I) => A.getByIndices(`input${I}Indices`)).join(" * ")};`] : [...f, _, ...x2, ...w, g, ...$, b, ...v];
      return `
            ${m.registerUniforms(d.map((A) => ({ name: `${gl(A)}`, type: "u32" }))).registerUniform("outputSize", "u32").declareVariables(...a, u)}

            ${m.mainStart()}
            ${m.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}
            var outputIndices = ${u.offsetToIndices("global_idx")};
            ${a.map((A, I) => `var input${I}Indices: ${a[I].type.indices};`).join(`
`)}
            ${C.join(`
`)};
            ${u.setByOffset("global_idx", "sum")};
          }`;
    };
    return { name: "Einsum", shaderCache: { hint: n.equation, inputDependencies: e.map(() => "rank") }, getRunData: () => {
      let m = d.filter((g) => n.symbolToInfo.has(g)).map((g) => ({ type: 12, data: n.symbolToInfo.get(g)?.dimValue || 0 }));
      m.push({ type: 12, data: s });
      let f = e.map((g, _) => [...W(g)]).reduce((g, _) => g.concat(_), m);
      return f.push(...W(r)), { outputs: [{ dims: r, dataType: t }], dispatchGroup: { x: Math.ceil(s / 64) }, programUniforms: f };
    }, getShaderSource: c };
  }, yl = (e, t) => {
    let n = new Ao(e.inputs, t.equation), r = n.outputDims, o = e.inputs.map((a, s) => a.dims);
    e.compute(Mf(o, e.inputs[0].dataType, n, r));
  }, bl = (e) => {
    let t = e.equation.replace(/\s+/g, "");
    return te({ equation: t });
  };
});
var Rf;
var wl;
var Uf;
var Nf;
var vl;
var $l = L(() => {
  "use strict";
  ee();
  ae();
  ue();
  Rf = (e) => {
    if (!e || e.length !== 2) throw new Error("Expand requires 2 input.");
    let t = e[0].dims, n = Array.from(e[1].getBigInt64Array(), Number), r = n.length < t.length ? 0 : n.length - t.length, o = t.length < n.length ? 0 : t.length - n.length;
    for (; r < n.length && o < t.length; ++r, ++o) if (n[r] !== t[o] && n[r] !== 1 && t[o] !== 1) throw new Error("Expand requires shape to be broadcastable to input");
  }, wl = (e, t) => {
    let n = e.length - t.length, r = [];
    for (let o = 0; o < n; ++o) r.push(e[o]);
    for (let o = 0; o < t.length; ++o) r.push(t[o] === 1 ? e[o + n] : t[o]);
    return r;
  }, Uf = (e, t) => e.length > t.length ? wl(e, t) : wl(t, e), Nf = (e) => {
    let t = e[0].dims, n = Array.from(e[1].getBigInt64Array(), Number), r = Uf(t, n), o = e[0].dataType, a = o === 9 || E.size(t) === 1, s = o === 9 || t.length > 0 && t[t.length - 1] % 4 === 0 ? 4 : 1, u = a || r.length > 0 && r[r.length - 1] % 4 === 0 ? 4 : 1, d = Math.ceil(E.size(r) / u), c = (f) => {
      let g = P("input", o, t.length, s), _ = N("output", o, r.length, u), b;
      if (o === 9) {
        let w = (x2, v, $ = "") => `
          let outputIndices${v} = ${_.offsetToIndices(`outputOffset + ${v}u`)};
          let offset${v} = ${g.broadcastedIndicesToOffset(`outputIndices${v}`, _)};
          let index${v} = offset${v} / 4u;
          let component${v} = offset${v} % 4u;
          ${x2}[${v}] = ${$}(${g.getByOffset(`index${v}`)}[component${v}]);
        `;
        b = `
        let outputOffset = global_idx * ${u};
        var data = vec4<u32>(0);
        ${w("data", 0, "u32")}
        ${w("data", 1, "u32")}
        ${w("data", 2, "u32")}
        ${w("data", 3, "u32")}
        ${_.setByOffset("global_idx", "data")}
      }`;
      } else b = `
        let outputIndices = ${_.offsetToIndices(`global_idx * ${u}`)};
        let inputOffset = ${g.broadcastedIndicesToOffset("outputIndices", _)};
        let data = ${_.type.value}(${g.getByOffset(`inputOffset / ${s}`)});
        ${_.setByOffset("global_idx", "data")}
      }`;
      return `
    ${f.registerUniform("vec_size", "u32").declareVariables(g, _)}
    ${f.mainStart()}
    ${f.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.vec_size")}
    ${b}`;
    }, m = [{ type: 12, data: d }, ...W(t, r)];
    return { name: "Expand", shaderCache: { hint: `${r.length};${s}${u}`, inputDependencies: ["rank"] }, getShaderSource: c, getRunData: () => ({ outputs: [{ dims: r, dataType: e[0].dataType }], dispatchGroup: { x: Math.ceil(d / 64) }, programUniforms: m }) };
  }, vl = (e) => {
    Rf(e.inputs), e.compute(Nf(e.inputs), { inputs: [0] });
  };
});
var Vf;
var xl;
var Sl = L(() => {
  "use strict";
  ee();
  ae();
  ue();
  Jr();
  Vf = (e) => {
    let t = e[0].dataType, n = E.size(e[0].dims), r = E.size(e[1].dims), o = r % 4 === 0, a = (s) => {
      let u = P("x", t, [1], 4), d = P("bias", t, [1], 4), c = N("y", t, [1], 4), m = [{ name: "output_vec_size", type: "u32" }, { name: "bias_size", type: "u32" }], f = (_) => `
      let bias${_}_offset: u32 = (global_idx * 4 + ${_}) % uniforms.bias_size;
      let bias${_} = ${d.getByOffset(`bias${_}_offset / 4`)}[bias${_}_offset % 4];`, g = o ? `
      let bias = ${d.getByOffset("global_idx % (uniforms.bias_size / 4)")};` : `${f(0)}${f(1)}${f(2)}${f(3)}
      let bias = ${u.type.value}(bias0, bias1, bias2, bias3);`;
      return `${s.registerUniforms(m).declareVariables(u, d, c)}

    ${bo(ke(t))}

    ${s.mainStart(Bt)}
      ${s.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_vec_size")}

      let x = ${u.getByOffset("global_idx")};
      ${g}
      let x_in = x + bias;
      ${c.setByOffset("global_idx", _o("x_in"))}
    }`;
    };
    return { name: "FastGeluWithBias", shaderCache: { hint: `${o}`, inputDependencies: ["type", "type"] }, getShaderSource: a, getRunData: (s) => ({ outputs: [{ dims: s[0].dims, dataType: s[0].dataType }], programUniforms: [{ type: 12, data: Math.ceil(n / 4) }, { type: 12, data: r }], dispatchGroup: { x: Math.ceil(n / Bt / 4) } }) };
  }, xl = (e) => {
    e.inputs.length < 2 || E.size(e.inputs[1].dims) === 0 ? _u(e) : e.compute(Vf(e.inputs));
  };
});
var Lf;
var Wf;
var Tl;
var Cl;
var Il = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  Lf = (e) => {
    if (!e || e.length !== 2) throw new Error("Gather requires 2 inputs.");
  }, Wf = (e, t) => {
    let n = e[0].dims, r = e[1].dims, o = n.length, a = E.normalizeAxis(t.axis, o), s = n.slice(0);
    s.splice(a, 1, ...r);
    let u = n[a], d = e[0].dataType === 9 ? 4 : 1, c = Math.ceil(E.size(s) / d), m = [{ type: 12, data: c }, { type: 6, data: u }, { type: 12, data: a }, ...W(e[0].dims, e[1].dims, s)], f = (g) => {
      let _ = P("data", e[0].dataType, e[0].dims.length, d), b = P("inputIndices", e[1].dataType, e[1].dims.length), w = N("output", e[0].dataType, s.length, d), x2 = ($) => {
        let T = r.length, C = `var indicesIndices${$}  = ${b.type.indices}(0);`;
        for (let A = 0; A < T; A++) C += `${T > 1 ? `indicesIndices${$}[${A}]` : `indicesIndices${$}`} = ${s.length > 1 ? `outputIndices${$}[uniforms.axis + ${A}]` : `outputIndices${$}`};`;
        C += `
          var idx${$} = ${b.getByIndices(`indicesIndices${$}`)};
          if (idx${$} < 0) {
            idx${$} = idx${$} + uniforms.axisDimLimit;
          }
          var dataIndices${$} : ${_.type.indices};
        `;
        for (let A = 0, I = 0; A < o; A++) A === a ? (C += `${o > 1 ? `dataIndices${$}[${A}]` : `dataIndices${$}`} = u32(idx${$});`, I += T) : (C += `${o > 1 ? `dataIndices${$}[${A}]` : `dataIndices${$}`} = ${s.length > 1 ? `outputIndices${$}[${I}]` : `outputIndices${$}`};`, I++);
        return C;
      }, v;
      if (e[0].dataType === 9) {
        let $ = (T, C, A = "") => `
          let outputIndices${C} = ${w.offsetToIndices(`outputOffset + ${C}u`)};
          ${x2(C)};
          let offset${C} = ${_.indicesToOffset(`dataIndices${C}`)};
          let index${C} = offset${C} / 4u;
          let component${C} = offset${C} % 4u;
          ${T}[${C}] = ${A}(${_.getByOffset(`index${C}`)}[component${C}]);
        `;
        v = `
        let outputOffset = global_idx * ${d};
        var value = vec4<u32>(0);
        ${$("value", 0, "u32")}
        ${$("value", 1, "u32")}
        ${$("value", 2, "u32")}
        ${$("value", 3, "u32")}
        ${w.setByOffset("global_idx", "value")}
      `;
      } else v = `
      let outputIndices = ${w.offsetToIndices("global_idx")};
      ${x2("")};
      let value = ${_.getByIndices("dataIndices")};
      ${w.setByOffset("global_idx", "value")};
      `;
      return `
      ${g.registerUniform("outputSize", "u32").registerUniform("axisDimLimit", "i32").registerUniform("axis", "u32").declareVariables(_, b, w)}
      ${g.mainStart()}
        ${g.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}
        ${v}
      }`;
    };
    return { name: "Gather", shaderCache: { hint: t.cacheKey, inputDependencies: ["rank", "rank"] }, getRunData: () => ({ outputs: [{ dims: s, dataType: e[0].dataType }], dispatchGroup: { x: Math.ceil(c / 64) }, programUniforms: m }), getShaderSource: f };
  }, Tl = (e) => te({ axis: e.axis }), Cl = (e, t) => {
    let n = e.inputs;
    Lf(n), e.compute(Wf(e.inputs, t));
  };
});
var Gf;
var Al;
var El;
var kl = L(() => {
  "use strict";
  ee();
  ae();
  ue();
  Gf = (e, t, n, r, o, a, s, u, d) => {
    let c = [{ type: 12, data: a }, { type: 12, data: r }, { type: 12, data: o }, { type: 12, data: n }, { type: 12, data: s }, { type: 12, data: u }, { type: 12, data: d }], m = [a];
    c.push(...W(t.dims, m));
    let f = (g) => {
      let _ = P("indices_data", t.dataType, t.dims.length), b = N("input_slice_offsets_data", 12, 1, 1), w = [_, b], x2 = [{ name: "output_size", type: "u32" }, { name: "batch_dims", type: "u32" }, { name: "input_dims", type: "u32", length: o.length }, { name: "sizes_from_slice_dims_data", type: "u32", length: n.length }, { name: "num_slices_per_batch", type: "u32" }, { name: "input_batch_stride", type: "u32" }, { name: "num_slice_dims", type: "u32" }];
      return `
  ${g.registerUniforms(x2).declareVariables(...w)}
  ${g.mainStart()}
    ${g.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
    let batch_idx = global_idx / uniforms.num_slices_per_batch;
    let base_offset = batch_idx * uniforms.input_batch_stride;

    let slice_indices_base_offset = global_idx * uniforms.num_slice_dims;
    var relative_slice_offset = 0;
    for (var dim_idx = 0u; dim_idx < uniforms.num_slice_dims; dim_idx ++) {
      var index = i32(indices_data[dim_idx + slice_indices_base_offset].x);
      let input_dim_idx = uniforms.batch_dims + dim_idx;
      if (index < 0) {
        ${o.length === 1 ? "index += i32(uniforms.input_dims);" : "index += i32(uniforms.input_dims[input_dim_idx]);"}
      }
      ${n.length === 1 ? "relative_slice_offset += index * i32(uniforms.sizes_from_slice_dims_data);" : "relative_slice_offset += index * i32(uniforms.sizes_from_slice_dims_data[dim_idx]);"}
    }

    input_slice_offsets_data[global_idx] =  base_offset + u32(relative_slice_offset);
  }`;
    };
    return e.compute({ name: "computeSliceOffsets", shaderCache: { hint: `${o.length}_${n.length}`, inputDependencies: ["rank"] }, getRunData: () => ({ outputs: [{ dims: m, dataType: e.inputs[1].dataType }], dispatchGroup: { x: Math.ceil(a / 64) }, programUniforms: c }), getShaderSource: f }, { inputs: [t], outputs: [-1] })[0];
  }, Al = (e, t) => {
    let n = e.inputs, r = n[0].dims, o = n[0].dataType, a = n[1].dims, s = a[a.length - 1], u = E.sizeToDimension(a, a.length - 1), d = E.sizeFromDimension(r, t.batchDims + s), c = E.sizeToDimension(r, t.batchDims), m = E.sizeFromDimension(r, t.batchDims), f = u / c, g = new Array(s), _ = d;
    for (let C = 0; C < s; ++C) g[s - 1 - C] = _, _ *= r[t.batchDims + s - 1 - C];
    let b = Gf(e, n[1], g, t.batchDims, r, u, f, m, s), w = t.batchDims + s;
    if (w > r.length) throw new Error("last dimension of indices must not be larger than rank of input tensor");
    let x2 = a.slice(0, -1).concat(r.slice(w)), v = E.size(x2), $ = [{ type: 12, data: v }, { type: 12, data: d }, ...W(n[0].dims, b.dims, x2)], T = (C) => {
      let A = P("data", n[0].dataType, n[0].dims.length), I = P("slice_offsets", 12, b.dims.length), z2 = N("output", n[0].dataType, x2.length);
      return `
          ${C.registerUniform("output_size", "u32").registerUniform("slice_size", "u32").declareVariables(A, I, z2)}
            ${C.mainStart()}
            ${C.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
          let slice_offset = slice_offsets[global_idx / uniforms.slice_size];
          output[global_idx] = data[u32(slice_offset) + global_idx % uniforms.slice_size];
        }`;
    };
    e.compute({ name: "GatherND", shaderCache: { hint: t.cacheKey, inputDependencies: ["rank", "rank"] }, getRunData: () => ({ outputs: [{ dims: x2, dataType: o }], dispatchGroup: { x: Math.ceil(v / 64) }, programUniforms: $ }), getShaderSource: T }, { inputs: [n[0], b] });
  }, El = (e) => ({ batchDims: e.batch_dims, cacheKey: "" });
});
var Hf;
var Ff;
var Pl;
var Ol;
var zl = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  Hf = (e, t) => {
    if (e.length < 3 || e.length > 4) throw new Error("GatherBlockQuantized requires 3 or 4 inputs.");
    let n = E.normalizeAxis(t.quantizeAxis, e[0].dims.length), r = t.blockSize, o = e[0], a = e[2], s = e.length === 4 ? e[3] : void 0;
    if (a.dims.length !== o.dims.length || !o.dims.map((u, d) => d === n ? Math.ceil(u / r) === a.dims[d] : u === a.dims[d]).reduce((u, d) => u && d, true)) throw new Error("Scales must have the same rank as the input tensor and the dims should match except on gatherAxis.");
    if (s) {
      if (s.dataType !== o.dataType) throw new Error("Zero point must have the same data type as the input tensor.");
      if (s.dims.length !== a.dims.length || !s.dims.map((u, d) => u === a.dims[d]).reduce((u, d) => u && d, true)) throw new Error("Zero point must have the same rank as the input tensor and the dims should match except on quantizeAxis.");
    }
  }, Ff = (e, t) => {
    let n = e[0].dims, r = e[1].dims, o = n.length, a = E.normalizeAxis(t.gatherAxis, o), s = E.normalizeAxis(t.quantizeAxis, o), u = n.slice(0);
    u.splice(a, 1, ...r);
    let d = E.size(u), c = e[2].dataType, f = e[0].dataType === 22, g = [{ type: 12, data: d }, { type: 12, data: s }, { type: 12, data: a }, { type: 12, data: t.blockSize }, ...W(...e.map((b, w) => b.dims), u)], _ = (b) => {
      let w = P("data", e[0].dataType, e[0].dims.length), x2 = P("inputIndices", e[1].dataType, e[1].dims.length), v = P("scales", e[2].dataType, e[2].dims.length), $ = e.length > 3 ? P("zeroPoint", e[3].dataType, e[3].dims.length) : void 0, T = N("output", c, u.length), C = [w, x2, v];
      $ && C.push($);
      let A = [{ name: "output_size", type: "u32" }, { name: "quantize_axis", type: "u32" }, { name: "gather_axis", type: "u32" }, { name: "block_size", type: "u32" }];
      return `
        ${b.registerUniforms(A).declareVariables(...C, T)}
        ${b.mainStart()}
        let output_indices = ${T.offsetToIndices("global_idx")};
        var indices_indices = ${x2.type.indices}(0);
        ${r.length > 1 ? `
          for (var i: u32 = 0; i < ${r.length}; i++) {
            let index = ${T.indicesGet("output_indices", "uniforms.gather_axis + i")};
            ${x2.indicesSet("indices_indices", "i", "index")};
          }` : `indices_indices = ${T.indicesGet("output_indices", "uniforms.gather_axis")};`};
        var data_indices = ${w.type.indices}(0);
        for (var i: u32 = 0; i < uniforms.gather_axis; i++) {
          let index = ${T.indicesGet("output_indices", "i")};
          ${w.indicesSet("data_indices", "i", "index")};
        }
        var index_from_indices = ${x2.getByIndices("indices_indices")};
        if (index_from_indices < 0) {
          index_from_indices += ${n[a]};
        }
        ${w.indicesSet("data_indices", "uniforms.gather_axis", "u32(index_from_indices)")};
        for (var i = uniforms.gather_axis + 1; i < ${u.length}; i++) {
          let index = ${T.indicesGet("output_indices", `i + ${r.length} - 1`)};
          ${w.indicesSet("data_indices", "i", "index")};
        }
        let data_offset = ${w.indicesToOffset("data_indices")};
        let data_index = data_offset % 8;
        // Convert 4-bit packed data to 8-bit packed data.
        let packed_4bit_quantized_data = ${w.getByOffset("data_offset / 8")};
        let packed_8bit_quantized_data = (packed_4bit_quantized_data >> (4 * (data_index % 2))) & 0x0f0f0f0f;
        let quantized_data_vec = ${f ? "unpack4xI8" : "unpack4xU8"}(u32(packed_8bit_quantized_data));
        let quantized_data = quantized_data_vec[data_index / 2];
        var scale_indices = data_indices;
        let quantize_axis_index = ${v.indicesGet("data_indices", "uniforms.quantize_axis")} / uniforms.block_size;
        ${v.indicesSet("scale_indices", "uniforms.quantize_axis", "quantize_axis_index")};
        var scale = ${v.getByIndices("scale_indices")};
        ${$ ? `
              let zero_point_indices = scale_indices;
              let zero_point_offset = ${$.indicesToOffset("zero_point_indices")};
              let zero_point_index = zero_point_offset % 8;
              let packed_4bit_zero_points = ${$.getByOffset("zero_point_offset / 8")};
              let packed_8bit_zero_points = (packed_4bit_zero_points >> (4 * (zero_point_index % 2))) & 0x0f0f0f0f;
              let zero_point_vec = ${f ? "unpack4xI8" : "unpack4xU8"}(u32(packed_8bit_zero_points));
              let zero_point = zero_point_vec[zero_point_index / 2];` : "var zero_point = 0"};
        let dequantized_data = ${ke(c)}(quantized_data - zero_point) * scale;
        ${T.setByOffset("global_idx", "dequantized_data")};
    }`;
    };
    return { name: "GatherBlockQuantized", shaderCache: { hint: `${t.cacheKey};${e.filter((b, w) => w !== 1).map((b) => b.dims.join("_")).join(";")}`, inputDependencies: Array.from({ length: e.length }, (b, w) => "rank") }, getRunData: () => ({ outputs: [{ dims: u, dataType: c }], dispatchGroup: { x: Math.ceil(d / 64) }, programUniforms: g }), getShaderSource: _ };
  }, Pl = (e, t) => {
    let n = e.inputs;
    Hf(n, t), e.compute(Ff(e.inputs, t));
  }, Ol = (e) => te({ blockSize: e.blockSize, gatherAxis: e.gatherAxis, quantizeAxis: e.quantizeAxis });
});
var qf;
var jf;
var Dl;
var Bl;
var Ml = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  qf = (e) => {
    if (!e || e.length !== 2) throw new Error("GatherElements requires 2 inputs.");
    if (e[0].dims.length < 1) throw new Error("GatherElements requires that the data input be rank >= 1.");
    if (e[0].dims.length !== e[1].dims.length) throw new Error(`GatherElements requires that the data input and
                     indices input tensors be of same rank.`);
  }, jf = (e, t) => {
    let n = e[0].dims, r = e[0].dataType, o = n.length, a = e[1].dims, s = e[1].dataType, u = E.normalizeAxis(t.axis, o), d = n[u], c = a.slice(0), m = E.size(c), f = P("input", r, o), g = P("indicesInput", s, a.length), _ = N("output", r, c.length), b = [{ type: 12, data: m }, { type: 6, data: d }, { type: 12, data: u }];
    return b.push(...W(n, a, c)), { name: "GatherElements", shaderCache: { inputDependencies: ["rank", "rank"] }, getRunData: () => ({ outputs: [{ dims: c, dataType: e[0].dataType }], dispatchGroup: { x: Math.ceil(m / 64) }, programUniforms: b }), getShaderSource: (v) => `
      ${v.registerUniform("outputSize", "u32").registerUniform("axisDimLimit", "i32").registerUniform("axis", "u32").declareVariables(f, g, _)}
      ${v.mainStart()}
      ${v.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}

      let outputIndices = ${_.offsetToIndices("global_idx")};

      var idx = ${g.getByOffset("global_idx")};
      if (idx < 0) {
        idx = idx + uniforms.axisDimLimit;
      }
      var inputIndices = ${f.type.indices}(outputIndices);
      ${f.indicesSet("inputIndices", "uniforms.axis", "u32(idx)")};
      let value = ${f.getByIndices("inputIndices")};

      ${_.setByOffset("global_idx", "value")};
  }` };
  }, Dl = (e) => te({ axis: e.axis }), Bl = (e, t) => {
    let n = e.inputs;
    qf(n), e.compute(jf(e.inputs, t));
  };
});
var Kf;
var Zf;
var Rl;
var Ul;
var Nl = L(() => {
  "use strict";
  ee();
  ae();
  ue();
  Kf = (e) => {
    if (!e) throw new Error("Input is missing");
    if (e.length < 2 || e.length > 3) throw new Error("Invaid input number.");
    if (e.length === 3 && e[2].dims.length > 2) throw new Error("Invalid input shape of C");
    if (e[0].dataType !== e[1].dataType || e.length === 3 && e[0].dataType !== e[2].dataType) throw new Error("Input types are mismatched");
  }, Zf = (e, t) => {
    let n = e[0].dims.slice(), r = e[1].dims.slice(), [o, a, s] = Vr.getShapeOfGemmResult(n, t.transA, r, t.transB, e.length === 3 ? e[2].dims : void 0), u = [o, a];
    if (!u) throw new Error("Can't use gemm on the given tensors");
    let d = 16, c = Math.ceil(a / d), m = Math.ceil(o / d), f = true, g = E.size(u), _ = [{ type: 12, data: f ? c : g }, { type: 12, data: o }, { type: 12, data: a }, { type: 12, data: s }, { type: 1, data: t.alpha }, { type: 1, data: t.beta }], b = ["type", "type"];
    e.length === 3 && (_.push(...W(e[2].dims)), b.push("rank")), _.push(...W(u));
    let w = (v) => {
      let $ = "";
      t.transA && t.transB ? $ = "value += a[k * uniforms.M + m] * b[n * uniforms.K + k];" : t.transA && !t.transB ? $ = "value += a[k * uniforms.M + m] * b[k * uniforms.N + n];" : !t.transA && t.transB ? $ = "value += a[m * uniforms.K + k] * b[n * uniforms.K + k];" : !t.transA && !t.transB && ($ = "value += a[m * uniforms.K + k] * b[k * uniforms.N + n];");
      let T = t.alpha === 1 ? "" : "value *= uniforms.alpha;", C = P("a", e[0].dataType, e[0].dims), A = P("b", e[1].dataType, e[1].dims), I = C.type.value, z2 = null, D = [C, A];
      e.length === 3 && (z2 = P("c", e[2].dataType, e[2].dims.length), D.push(z2));
      let R = N("output", e[0].dataType, u.length);
      D.push(R);
      let H = [{ name: "output_size", type: "u32" }, { name: "M", type: "u32" }, { name: "N", type: "u32" }, { name: "K", type: "u32" }, { name: "alpha", type: "f32" }, { name: "beta", type: "f32" }];
      return `
  ${v.registerUniforms(H).declareVariables(...D)}

  ${v.mainStart()}
    ${v.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}

    let m = global_idx / uniforms.N;
    let n = global_idx % uniforms.N;

    var value = ${I}(0);
    for (var k: u32 = 0u; k < uniforms.K; k++) {
      ${$}
    }

    ${T}
    ${z2 != null ? `let cOffset = ${z2.broadcastedIndicesToOffset("vec2(m, n)", R)}; value += ${I}(uniforms.beta) * ${z2.getByOffset("cOffset")};` : ""}
    output[global_idx] = value;
  }`;
    }, x2 = (v) => {
      let $ = P("a", e[0].dataType, e[0].dims), T = P("b", e[1].dataType, e[1].dims), C = null, A = [$, T];
      e.length === 3 && (C = P("c", e[2].dataType, e[2].dims.length), A.push(C));
      let I = N("output", e[0].dataType, u.length);
      A.push(I);
      let z2 = [{ name: "num_tile_n", type: "u32" }, { name: "M", type: "u32" }, { name: "N", type: "u32" }, { name: "K", type: "u32" }, { name: "alpha", type: "f32" }, { name: "beta", type: "f32" }], D = "", R = "";
      t.transA && t.transB ? (R = `
      var col = tile_row_start + local_id.x;
      var row = k_start + local_id.y;
      if (col < uniforms.M && row < uniforms.K) {
        tile_a[local_id.y][local_id.x] = a[row * uniforms.M + col];
      } else {
        tile_a[local_id.y][local_id.x] = ${$.type.value}(0);
      }

      col = k_start + local_id.x;
      row = tile_col_start + local_id.y;
      if (col < uniforms.K && row < uniforms.N) {
        tile_b[local_id.y][local_id.x] = b[row * uniforms.K + col];
      } else {
        tile_b[local_id.y][local_id.x] = ${T.type.value}(0);
      }
      `, D = "value += tile_a[k][local_id.y] * tile_b[local_id.x][k];") : t.transA && !t.transB ? (R = `
      var col = tile_row_start + local_id.x;
      var row = k_start + local_id.y;
      if (col < uniforms.M && row < uniforms.K) {
        tile_a[local_id.y][local_id.x] = a[row * uniforms.M + col];
      } else {
        tile_a[local_id.y][local_id.x] = ${$.type.value}(0);
      }

      col = tile_col_start + local_id.x;
      row = k_start + local_id.y;
      if (col < uniforms.N && row < uniforms.K) {
        tile_b[local_id.y][local_id.x] = b[row * uniforms.N + col];
      } else {
        tile_b[local_id.y][local_id.x] = ${T.type.value}(0);
      }
      `, D = "value += tile_a[k][local_id.y] * tile_b[k][local_id.x];") : !t.transA && t.transB ? (R = `
      var col = k_start + local_id.x;
      var row = tile_row_start + local_id.y;
      if (col < uniforms.K && row < uniforms.M) {
        tile_a[local_id.y][local_id.x] = a[row * uniforms.K + col];
      } else {
        tile_a[local_id.y][local_id.x] = ${$.type.value}(0);
      }

      col = k_start + local_id.x;
      row = tile_col_start + local_id.y;
      if (col < uniforms.K && row < uniforms.N) {
        tile_b[local_id.y][local_id.x] = b[row * uniforms.K + col];
      } else {
        tile_b[local_id.y][local_id.x] = ${T.type.value}(0);
      }
      `, D = "value += tile_a[local_id.y][k] * tile_b[local_id.x][k];") : !t.transA && !t.transB && (R = `
      var col = k_start + local_id.x;
      var row = tile_row_start + local_id.y;
      if (col < uniforms.K && row < uniforms.M) {
        tile_a[local_id.y][local_id.x] = a[row * uniforms.K + col];
      } else {
        tile_a[local_id.y][local_id.x] = ${$.type.value}(0);
      }

      col = tile_col_start + local_id.x;
      row = k_start + local_id.y;
      if (col < uniforms.N && row < uniforms.K) {
        tile_b[local_id.y][local_id.x] = b[row * uniforms.N + col];
      } else {
        tile_b[local_id.y][local_id.x] = ${T.type.value}(0);
      }
      `, D = "value += tile_a[local_id.y][k] * tile_b[k][local_id.x];");
      let H = t.alpha === 1 ? "" : "value *= uniforms.alpha;";
      return `
  ${v.registerUniforms(z2).declareVariables(...A)}
  var<workgroup> tile_a: array<array<${$.type.storage}, ${d}>, ${d}>;
  var<workgroup> tile_b: array<array<${T.type.storage}, ${d}>, ${d}>;
  ${v.mainStart([d, d, 1])}
    let tile_col_start = (workgroup_index % uniforms.num_tile_n) * ${d};
    let tile_row_start = (workgroup_index / uniforms.num_tile_n) * ${d};
    let num_tiles = (uniforms.K - 1) / ${d} + 1;
    var k_start = 0u;
    var value = ${I.type.value}(0);
    for (var t: u32 = 0u; t < num_tiles; t++) {
      ${R}
      k_start = k_start + ${d};
      workgroupBarrier();

      for (var k: u32 = 0u; k < ${d}; k++) {
        ${D}
      }
      workgroupBarrier();
    }

    ${H}
    let m = tile_row_start + local_id.y;
    let n = tile_col_start + local_id.x;
    ${C != null ? `let cOffset = ${C.broadcastedIndicesToOffset("vec2(m, n)", I)}; value += ${I.type.value}(uniforms.beta) * ${C.getByOffset("cOffset")};` : ""}
    if (m < uniforms.M && n < uniforms.N) {
      output[m * uniforms.N + n] = value;
    }
  }`;
    };
    return f ? { name: "GemmShared", shaderCache: { hint: `${t.cacheKey}`, inputDependencies: b }, getRunData: () => ({ outputs: [{ dims: u, dataType: e[0].dataType }], dispatchGroup: { x: c * m }, programUniforms: _ }), getShaderSource: x2 } : { name: "Gemm", shaderCache: { hint: `${t.cacheKey}`, inputDependencies: b }, getRunData: () => ({ outputs: [{ dims: u, dataType: e[0].dataType }], dispatchGroup: { x: Math.ceil(g / 64) }, programUniforms: _ }), getShaderSource: w };
  }, Rl = (e) => {
    let t = e.transA, n = e.transB, r = e.alpha, o = e.beta;
    return { transA: t, transB: n, alpha: r, beta: o, cacheKey: `${e.transA};${e.transB};${e.alpha === 1}` };
  }, Ul = (e, t) => {
    Kf(e.inputs), e.compute(Zf(e.inputs, t));
  };
});
var pt;
var Ct;
var Ft;
var qt;
var Qf;
var Yf;
var Xf;
var Jf;
var eh;
var th;
var rh;
var nh;
var Vl;
var Ll;
var Wl = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  [pt, Ct, Ft, qt] = [0, 1, 2, 3], Qf = (e) => {
    if (e[0].dims.length !== 4) throw new Error("only 4-D tensor is supported.");
    if (e[0].dims.length !== e[1].dims.length) throw new Error("input dimensions must be equal to grid dimensions");
    if (e[0].dims.length - 2 !== e[1].dims[e[1].dims.length - 1]) throw new Error(`last dimension of grid must be equal to ${e[0].dims.length - 2}`);
    if (e[0].dims[0] !== e[1].dims[0]) throw new Error("grid batch size must match input batch size");
  }, Yf = `
  fn gs_get_cubic_coeffs(x: f32) -> vec4<f32> {
    let cubic_alpha = -0.75f;
    let x_abs = abs(x);
    var coeffs: vec4<f32>;
    coeffs[0] = (((cubic_alpha * (x_abs + 1) - 5 * cubic_alpha) * (x_abs + 1) + 8 * cubic_alpha) * (x_abs + 1) - 4 * cubic_alpha);
    coeffs[1] = (((cubic_alpha + 2) * x_abs - (cubic_alpha + 3)) * x_abs * x_abs + 1);
    coeffs[2] = (((cubic_alpha + 2) * (1 - x_abs) - (cubic_alpha + 3)) * (1 - x_abs) * (1 - x_abs) + 1);
    coeffs[3] = (((cubic_alpha * (2 - x_abs) - 5 * cubic_alpha) * (2 - x_abs) + 8 * cubic_alpha) * (2 - x_abs) - 4 * cubic_alpha);
    return coeffs;
  }
`, Xf = (e) => `
  fn gs_bicubic_interpolate(p: mat4x4<${e}>, x: f32, y: f32) -> ${e} {
    var v: vec4<f32>;
    var coeffs = gs_get_cubic_coeffs(x);
    for (var i = 0; i < 4; i++) {
      v[i] = coeffs[0] * p[i][0] + coeffs[1] * p[i][1] + coeffs[2] * p[i][2] + coeffs[3] * p[i][3];
    }
    coeffs = gs_get_cubic_coeffs(y);
    let pixel = ${e}(coeffs[0] * v[0] + coeffs[1] * v[1] + coeffs[2] * v[2] + coeffs[3] * v[3]);
    return pixel;
  }
`, Jf = (e) => `
  fn gs_denormalize(n: f32, length: i32) -> f32 {
    ${e.alignCorners === 0 ? `
    // alignCorners: false => [-1, 1] to [-0.5, length - 0.5]
    return ((n + 1.0) * f32(length) - 1.0) / 2.0;
    ` : `
    // alignCorners: true => [-1, 1] to [0, length - 1]
    return (n + 1.0) / 2.0 * (f32(length - 1));
    `}
  }
`, eh = (e) => `
  ${e.paddingMode === "reflection" ? `
      fn gs_reflect(x: i32, x_min: f32, x_max: f32) -> u32 {
        var dx = 0.0;
        var fx = f32(x);
        let range = x_max - x_min;
        if (fx < x_min) {
          dx = x_min - fx;
          let n = u32(dx / range);
          let r = dx - f32(n) * range;
          if (n % 2 == 0) {
            fx = x_min + r;
          } else {
            fx = x_max - r;
          }
        } else if (fx > x_max) {
          dx = fx - x_max;
          let n = u32(dx / range);
          let r = dx - f32(n) * range;
          if (n % 2 == 0) {
            fx = x_max - r;
          } else {
            fx = x_min + r;
          }
        }
        return u32(fx);
      }` : ""}
`, th = (e, t, n) => `
  fn pixel_at_grid(r: i32, c: i32, H: i32, W: i32, batch: u32, channel: u32, border: vec4<f32>) -> ${t} {
     var pixel = ${t}(0);
     var indices = vec4<u32>(0);
     indices[${pt}] = batch;
     indices[${Ct}] = channel;` + (() => {
    switch (n.paddingMode) {
      case "zeros":
        return `
          if (r >= 0 && r < H && c >=0 && c < W) {
            indices[${Ft}] = u32(r);
            indices[${qt}] = u32(c);
          } else {
            return ${t}(0);
          }
        `;
      case "border":
        return `
          indices[${Ft}] = u32(clamp(r, 0, H - 1));
          indices[${qt}] = u32(clamp(c, 0, W - 1));
        `;
      case "reflection":
        return `
          indices[${Ft}] = gs_reflect(r, border[1], border[3]);
          indices[${qt}] = gs_reflect(c, border[0], border[2]);
        `;
      default:
        throw new Error(`padding mode ${n.paddingMode} is not supported`);
    }
  })() + `
    return ${e.getByIndices("indices")};
  }
`, rh = (e, t, n) => (() => {
    switch (n.mode) {
      case "nearest":
        return `
          let result = pixel_at_grid(i32(round(y)), i32(round(x)), H_in, W_in, indices[${pt}], indices[${Ct}], border);
        `;
      case "bilinear":
        return `
          let x1 = i32(floor(x));
          let y1 = i32(floor(y));
          let x2 = x1 + 1;
          let y2 = y1 + 1;

          let p11 = pixel_at_grid(y1, x1, H_in, W_in, indices[${pt}], indices[${Ct}], border);
          let p12 = pixel_at_grid(y1, x2, H_in, W_in, indices[${pt}], indices[${Ct}], border);
          let p21 = pixel_at_grid(y2, x1, H_in, W_in, indices[${pt}], indices[${Ct}], border);
          let p22 = pixel_at_grid(y2, x2, H_in, W_in, indices[${pt}], indices[${Ct}], border);

          let dx2 = ${t}(f32(x2) - x);
          let dx1 = ${t}(x - f32(x1));
          let dy2 = ${t}(f32(y2) - y);
          let dy1 = ${t}(y - f32(y1));
          let result = dy2 * (dx2 * p11 + dx1 * p12) + dy1 * (dx2 * p21 + dx1 * p22);
        `;
      case "bicubic":
        return `
          let x0 = i32(floor(x)) - 1;
          let y0 = i32(floor(y)) - 1;
          var p: mat4x4<${t}>;
          for (var h = 0; h < 4; h++) {
            for (var w = 0; w < 4; w++) {
              p[h][w] = pixel_at_grid(h + y0, w + x0, H_in, W_in, indices[${pt}], indices[${Ct}], border);
            }
          }

          let dx = x - f32(x0 + 1);
          let dy = y - f32(y0 + 1);
          let result = gs_bicubic_interpolate(p, dx, dy);
        `;
      default:
        throw new Error(`mode ${n.mode} is not supported`);
    }
  })() + `${e.setByOffset("global_idx", "result")}`, nh = (e, t) => {
    let n = P("x", e[0].dataType, e[0].dims.length), r = [e[1].dims[0], e[1].dims[1], e[1].dims[2]], o = P("grid", e[1].dataType, r.length, 2), a = [e[0].dims[0], e[0].dims[1], e[1].dims[1], e[1].dims[2]];
    t.format === "NHWC" && (a = [e[0].dims[0], e[1].dims[1], e[1].dims[2], e[0].dims[3]], [pt, Ct, Ft, qt] = [0, 3, 1, 2]);
    let s = N("output", e[0].dataType, a.length), u = n.type.value, d = E.size(a), c = [{ type: 12, data: d }, ...W(e[0].dims, r, a)], m = (f) => `
  ${f.registerUniform("output_size", "u32").declareVariables(n, o, s)}
  ${Yf}
  ${Xf(u)}
  ${Jf(t)}
  ${eh(t)}
  ${th(n, u, t)}

  ${f.mainStart()}
    ${f.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
      let H_in = i32(uniforms.x_shape[${Ft}]);
      let W_in = i32(uniforms.x_shape[${qt}]);

      ${t.alignCorners === 0 ? `
      let x_min = -0.5;
      let x_max = f32(W_in) - 0.5;
      let y_min = -0.5;
      let y_max = f32(H_in) - 0.5;
      ` : `
      let x_min = 0.0;
      let x_max = f32(W_in) - 1.0;
      let y_min = 0.0;
      let y_max = f32(H_in) - 1.0;
      `};
      let border = vec4<f32>(x_min, y_min, x_max, y_max);

      let indices = ${s.offsetToIndices("global_idx")};
      var grid_indices = vec3<u32>(indices[${pt}], indices[${Ft}], indices[${qt}]);
      let nxy = ${o.getByIndices("grid_indices")};
      var x = gs_denormalize(f32(nxy[0]), W_in);
      var y = gs_denormalize(f32(nxy[1]), H_in);

      ${rh(s, u, t)}
  }`;
    return { name: "GridSample", shaderCache: { hint: `${t.cacheKey}`, inputDependencies: ["type", "type"] }, getRunData: (f) => {
      let g = E.size(a);
      return { outputs: [{ dims: a, dataType: f[0].dataType }], dispatchGroup: { x: Math.ceil(g / 64) }, programUniforms: c };
    }, getShaderSource: m };
  }, Vl = (e, t) => {
    Qf(e.inputs), e.compute(nh(e.inputs, t));
  }, Ll = (e) => te({ alignCorners: e.align_corners, mode: e.mode, paddingMode: e.padding_mode, format: e.format });
});
var Re;
var ah;
var Hl;
var Gl;
var sh;
var sr;
var Fl;
var Eo = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  qr();
  Yr();
  ue();
  ct();
  Re = (e, t) => e.length > t && e[t].dims.length > 0 ? e[t] : void 0, ah = (e, t) => {
    let n = e[0], r = Re(e, 1), o = Re(e, 2), a = Re(e, 3), s = Re(e, 4), u = Re(e, 5), d = Re(e, 6), c = Re(e, 7);
    if (n.dims.length !== 3 && n.dims.length !== 5) throw new Error("Input query is expected to have 3 or 5 dimensions");
    let m = n.dims[0], f = n.dims[1], g = n.dims.length === 3 ? n.dims[2] : t.numHeads * n.dims[4], _ = f, b = 0, w = 0, x2 = Math.floor(g / t.numHeads);
    if (d && c && E.size(d.dims) && E.size(c.dims)) {
      if (d.dims.length !== 4) throw new Error('Input "past_key" is expected to have 4 dimensions');
      if (d.dims[0] !== m || d.dims[1] !== t.numHeads || d.dims[3] !== x2) throw new Error('Input "past_key" shape (batch_size, num_heads, past_sequence_length, head_size)');
      if (c.dims[0] !== m || c.dims[1] !== t.numHeads || c.dims[3] !== x2) throw new Error('Input "past_value" shape (batch_size, num_heads, past_sequence_length, head_size)');
      if (d.dims[2] !== c.dims[2]) throw new Error('Input "past_key" and "past_value" shall have same dim 2 (past_sequence_length)');
      if (c.dims.length !== 4) throw new Error('Input "past_value" is expected to have 4 dimensions');
      b = d.dims[2], w = d.dims[2];
    } else if (d && E.size(d.dims) || c && E.size(c.dims)) throw new Error('Input "past_key" and "past_value" shall be both present or both absent');
    let v;
    if (r && E.size(r.dims) > 0) {
      if (n.dims.length !== 3) throw new Error('Input "query" is expected to have 3 dimensions when key is given');
      if (r.dims.length < 3 || r.dims.length > 5) throw new Error('Input "key" is expected to have 3, 4, or 5 dimensions');
      if (n.dims[0] !== r.dims[0]) throw new Error('Input "query" and "key" shall have same dim 0 (batch size)');
      if (r.dims.length === 3) {
        if (r.dims[2] !== n.dims[2]) throw new Error('Input "query" and "key" shall have same dim 2 (hidden_size)');
        v = 2, _ = r.dims[1];
      } else if (r.dims.length === 5) {
        if (r.dims[2] !== t.numHeads || r.dims[3] !== 2 || r.dims[4] !== x2) throw new Error('Expect "key" shape (batch_size, kv_sequence_length, num_heads, 2, head_size) for packed kv');
        if (o) throw new Error('Expect "value" be none when "key" has packed kv format.');
        v = 5, _ = r.dims[1];
      } else {
        if (r.dims[1] !== t.numHeads || r.dims[3] !== x2) throw new Error('Expect "key" shape (batch_size, num_heads, kv_sequence_length, head_size) for past_key');
        v = 0, _ = r.dims[2];
      }
    } else {
      if (n.dims.length !== 5) throw new Error('Input "query" is expected to have 5 dimensions when key is empty');
      if (n.dims[2] !== t.numHeads || n.dims[3] !== 3) throw new Error('Expect "query" shape (batch_size, kv_sequence_length, num_heads, 3, head_size) for packed kv');
      v = 3;
    }
    if (a && E.size(a.dims) > 0) {
      if (a.dims.length !== 1) throw new Error('Input "bias" is expected to have 1 dimension');
      if (r && r.dims.length === 5 && r.dims[3] === 2) throw new Error("bias is not allowed for packed kv.");
    }
    let $ = b + _, T = 0;
    if (s && E.size(s.dims) > 0) {
      T = 8;
      let z2 = s.dims;
      throw z2.length === 1 ? z2[0] === m ? T = 1 : z2[0] === 3 * m + 2 && (T = 3) : z2.length === 2 && z2[0] === m && z2[1] === $ && (T = 5), T === 8 ? new Error('Input "key_padding_mask" shape shall be (batch_size) or (batch_size, total_sequence_length)') : new Error("Mask not supported");
    }
    let C = false, A = g;
    if (o && E.size(o.dims) > 0) {
      if (o.dims.length !== 3 && o.dims.length !== 4) throw new Error('Input "value" is expected to have 3 or 4 dimensions');
      if (n.dims[0] !== o.dims[0]) throw new Error('Input "query" and "value" shall have same dim 0 (batch_size)');
      if (o.dims.length === 3) {
        if (_ !== o.dims[1]) throw new Error('Input "key" and "value" shall have the same dim 1 (kv_sequence_length)');
        A = o.dims[2];
      } else {
        if (_ !== o.dims[2]) throw new Error('Input "key" and "value" shall have the same dim 2 (kv_sequence_length)');
        A = o.dims[1] * o.dims[3], C = true;
      }
    }
    let I = false;
    if (s && E.size(s.dims) > 0) throw new Error("Key padding mask is not supported");
    if (u && E.size(u.dims) > 0) {
      if (u.dims.length !== 4) throw new Error('Input "attention_bias" is expected to have 4 dimensions');
      if (u.dims[0] !== m || u.dims[1] !== t.numHeads || u.dims[2] !== f || u.dims[3] !== $) throw new Error('Expect "attention_bias" shape (batch_size, num_heads, sequence_length, total_sequence_length)');
    }
    return { batchSize: m, sequenceLength: f, pastSequenceLength: b, kvSequenceLength: _, totalSequenceLength: $, maxSequenceLength: w, inputHiddenSize: 0, hiddenSize: g, vHiddenSize: A, headSize: x2, vHeadSize: Math.floor(A / t.numHeads), numHeads: t.numHeads, isUnidirectional: false, pastPresentShareBuffer: false, maskFilterValue: t.maskFilterValue, maskType: T, scale: t.scale, broadcastResPosBias: I, passPastInKv: C, qkvFormat: v };
  }, Hl = (e) => te({ ...e }), Gl = te({ perm: [0, 2, 1, 3] }), sh = (e, t, n, r, o, a, s) => {
    let u = [r, o, a], d = E.size(u), c = [{ type: 12, data: d }, { type: 12, data: s }, { type: 12, data: a }], m = (f) => {
      let g = N("qkv_with_bias", t.dataType, u), _ = P("qkv", t.dataType, u), b = P("bias", n.dataType, u), w = [{ name: "output_size", type: "u32" }, { name: "bias_offset", type: "u32" }, { name: "hidden_size", type: "u32" }];
      return `
  ${f.registerUniforms(w).declareVariables(_, b, g)}
  ${f.mainStart()}
    ${f.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
    let bias_offset_idx = (global_idx % uniforms.hidden_size) + uniforms.bias_offset;

    qkv_with_bias[global_idx] = qkv[global_idx] + bias[bias_offset_idx];
  }`;
    };
    return e.compute({ name: "MultiHeadAttentionAddBias", shaderCache: { inputDependencies: ["type", "type"] }, getRunData: () => ({ outputs: [{ dims: u, dataType: t.dataType, gpuDataType: 0 }], dispatchGroup: { x: Math.ceil(d / 64) }, programUniforms: c }), getShaderSource: m }, { inputs: [t, n], outputs: [-1] })[0];
  }, sr = (e, t, n, r, o, a, s, u) => {
    let d = a;
    if (s && E.size(s.dims) > 0) {
      if (r === 1) throw new Error("AddBiasReshape is not implemented. Please export your model with packed QKV or KV");
      return d = sh(e, a, s, t, r, n * o, u), d = d.reshape([t, r, n, o]), n === 1 || r === 1 ? d : e.compute(Pe(d, Gl.perm), { inputs: [d], outputs: [-1] })[0];
    } else return a.dims.length === 3 && (d = a.reshape([t, r, n, o])), n === 1 || r === 1 ? d : e.compute(Pe(d, Gl.perm), { inputs: [d], outputs: [-1] })[0];
  }, Fl = (e, t) => {
    let n = ah(e.inputs, t), r = e.inputs[0], o = Re(e.inputs, 1), a = Re(e.inputs, 2), s = Re(e.inputs, 3), u = Re(e.inputs, 4), d = Re(e.inputs, 5), c = Re(e.inputs, 6), m = Re(e.inputs, 7);
    if (r.dims.length === 5) throw new Error("Packed QKV is not implemented");
    if (o?.dims.length === 5) throw new Error("Packed KV is not implemented");
    let f = o && a && o.dims.length === 4 && a.dims.length === 4, g = sr(e, n.batchSize, n.numHeads, n.sequenceLength, n.headSize, r, s, 0);
    if (f) return Ht(e, g, o, a, u, void 0, c, m, d, n);
    if (!o || !a) throw new Error("key and value must be provided");
    let _ = sr(e, n.batchSize, n.numHeads, n.kvSequenceLength, n.headSize, o, s, n.hiddenSize), b = sr(e, n.batchSize, n.numHeads, n.kvSequenceLength, n.vHeadSize, a, s, 2 * n.hiddenSize);
    Ht(e, g, _, b, u, void 0, c, m, d, n);
  };
});
var uh;
var lh;
var dh;
var ch;
var ko;
var ql;
var jl;
var Po = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  uh = (e) => {
    if (!e || e.length < 1) throw new Error("too few inputs");
  }, lh = (e, t) => {
    let n = [], r = t.numOutputs;
    return e[1].dims[0] > 0 && (e[1].getBigInt64Array().forEach((o) => n.push(Number(o))), r = n.length), te({ numOutputs: r, axis: t.axis, splitSizes: n });
  }, dh = (e) => `
fn calculateOutputIndex(index: u32) -> u32 {
    for (var i: u32 = 0u; i < ${e}u; i += 1u ) {
    if (index < ${K("uniforms.size_in_split_axis", "i", e)}) {
        return i;
    }
    }
    return ${e}u;
}`, ch = (e) => {
    let t = e.length, n = [];
    for (let r = 0; r < t; ++r) {
      let o = e[r].setByIndices("indices", "input[global_idx]");
      t === 1 ? n.push(o) : r === 0 ? n.push(`if (output_number == ${r}u) { ${o} }`) : r === t - 1 ? n.push(`else { ${o} }`) : n.push(`else if (output_number == ${r}) { ${o} }`);
    }
    return `
      fn writeBufferData(output_number: u32, indices: ${e[0].type.indices}, global_idx: u32) {
        ${n.join(`
`)}
      }`;
  }, ko = (e, t) => {
    let n = e[0].dims, r = E.size(n), o = e[0].dataType, a = E.normalizeAxis(t.axis, n.length), s = new Array(t.numOutputs), u = P("input", o, n.length), d = new Array(t.numOutputs), c = [], m = [], f = 0, g = [{ type: 12, data: r }];
    for (let b = 0; b < t.numOutputs; b++) {
      f += t.splitSizes[b], d[b] = f;
      let w = n.slice();
      w[a] = t.splitSizes[b], m.push(w), s[b] = N(`output${b}`, o, w.length), c.push({ dims: m[b], dataType: e[0].dataType });
    }
    g.push({ type: 12, data: d }, ...W(n, ...m));
    let _ = (b) => `
  ${b.registerUniform("input_size", "u32").registerUniform("size_in_split_axis", "u32", d.length).declareVariables(u, ...s)}
  ${dh(d.length)}
  ${ch(s)}

  ${b.mainStart()}
    ${b.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.input_size")}

    var indices = ${u.offsetToIndices("global_idx")};
    var index = ${u.indicesGet("indices", a)};
    let output_number = calculateOutputIndex(index);
    if (output_number != 0) {
      index -= ${K("uniforms.size_in_split_axis", "output_number - 1u", d.length)};
      ${u.indicesSet("indices", a, "index")};
    }
    writeBufferData(output_number, indices, global_idx);
  }`;
    return { name: "Split", shaderCache: { hint: t.cacheKey, inputDependencies: ["rank"] }, getShaderSource: _, getRunData: () => ({ outputs: c, dispatchGroup: { x: Math.ceil(r / 64) }, programUniforms: g }) };
  }, ql = (e, t) => {
    uh(e.inputs);
    let n = e.inputs.length === 1 ? t : lh(e.inputs, t);
    e.compute(ko(e.inputs, n), { inputs: [0] });
  }, jl = (e) => {
    let t = e.axis, n = e.splitSizes, r = e.numOutputs < 0 ? n.length : e.numOutputs;
    if (r !== n.length) throw new Error("numOutputs and splitSizes length must be equal");
    return te({ axis: t, numOutputs: r, splitSizes: n });
  };
});
var ph;
var un;
var Kl;
var Oo = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  ph = (e, t) => {
    let [n, r, o, a] = e, { numHeads: s, rotaryEmbeddingDim: u } = t;
    if (n.dims.length !== 3 && n.dims.length !== 4) throw new Error(`Input 'x' is expected to have 3 or 4 dimensions, got ${n.dims.length}`);
    if (!E.areEqual(r.dims, []) && !E.areEqual(r.dims, [1]) && r.dims.length !== 2) throw new Error(`Input 'position_ids' is expected to have 0, 1, or 2 dimensions, got ${r.dims.length}`);
    if (o.dims.length !== 2) throw new Error(`Input 'cos_cache' is expected to have 2 dimensions, got ${o.dims.length}`);
    if (a.dims.length !== 2) throw new Error(`Input 'sin_cache' is expected to have 2 dimensions, got ${a.dims.length}`);
    if (!E.areEqual(o.dims, a.dims)) throw new Error("Inputs 'cos_cache' and 'sin_cache' are expected to have the same shape");
    if (u > 0 && s === 0) throw new Error("num_heads must be provided if rotary_embedding_dim is specified");
    let d = n.dims[0], c = n.dims[n.dims.length - 2], m = o.dims[0], f = E.sizeFromDimension(n.dims, 1) / c, g = u === 0 ? o.dims[1] * 2 : f / s;
    if (u > g) throw new Error("rotary_embedding_dim must be less than or equal to head_size");
    if (r.dims.length === 2) {
      if (d !== r.dims[0]) throw new Error(`Input 'position_ids' dimension 0 should be of size batch_size, got ${r.dims[0]}`);
      if (c !== r.dims[1]) throw new Error(`Input 'position_ids' dimension 1 should be of size sequence_length, got ${r.dims[1]}`);
    }
    if (g / 2 !== o.dims[1] && u / 2 !== o.dims[1]) throw new Error(`Input 'cos_cache' dimension 1 should be same as head_size / 2 or rotary_embedding_dim / 2, got ${o.dims[1]}`);
    if (c > m) throw new Error("Updating cos_cache and sin_cache in RotaryEmbedding is not currently supported");
  }, un = (e, t) => {
    let { interleaved: n, numHeads: r, rotaryEmbeddingDim: o, scale: a } = t, s = e[0].dims[0], u = E.sizeFromDimension(e[0].dims, 1), d = e[0].dims[e[0].dims.length - 2], c = u / d, m = e[2].dims[1], f = o === 0 ? m * 2 : c / r, g = new Array(s, d, c / f, f - m), _ = E.computeStrides(g), b = [{ type: 1, data: a }, { type: 12, data: g }, { type: 12, data: _ }, ...e[0].dims.length === 3 ? new Array({ type: 12, data: [u, c, f, 1] }) : [], ...e[0].dims.length === 4 ? new Array({ type: 12, data: [u, f, d * f, 1] }) : [], ...W(e[0].dims, e[1].dims, e[2].dims, e[3].dims, e[0].dims)], w = (x2) => {
      let v = P("input", e[0].dataType, e[0].dims.length), $ = P("position_ids", e[1].dataType, e[1].dims.length), T = P("cos_cache", e[2].dataType, e[2].dims.length), C = P("sin_cache", e[3].dataType, e[3].dims.length), A = N("output", e[0].dataType, e[0].dims.length);
      return x2.registerUniforms([{ name: "scale", type: "f32" }, { name: "global_shape", type: "u32", length: g.length }, { name: "global_strides", type: "u32", length: _.length }, { name: "input_output_strides", type: "u32", length: _.length }]), `
        ${x2.declareVariables(v, $, T, C, A)}

        ${x2.mainStart(Bt)}
          let half_rotary_emb_dim = uniforms.${T.name}_shape[1];
          let bsnh = global_idx / uniforms.global_strides % uniforms.global_shape;
          let size = uniforms.global_shape[0] * uniforms.global_strides[0];
          ${x2.guardAgainstOutOfBoundsWorkgroupSizes("size")}

          if (bsnh[3] < half_rotary_emb_dim) {
            let position_ids_idx =
                ${$.broadcastedIndicesToOffset("bsnh.xy", N("", $.type.tensor, 2))};
            let position_id =
                u32(${$.getByOffset("position_ids_idx")}) + select(0, bsnh[1], position_ids_idx == 0);
            let i = dot(bsnh, uniforms.input_output_strides) + select(0, bsnh[3], ${n});
            let j = i + select(half_rotary_emb_dim, 1, ${n});
            let re = ${v.getByOffset("i")} * ${T.get("position_id", "bsnh[3]")} -
                ${v.getByOffset("j")} * ${C.get("position_id", "bsnh[3]")};
            ${A.setByOffset("i", "re")}
            let im = ${v.getByOffset("i")} * ${C.get("position_id", "bsnh[3]")} +
                ${v.getByOffset("j")} * ${T.get("position_id", "bsnh[3]")};
            ${A.setByOffset("j", "im")}
          } else {
            let k = dot(bsnh, uniforms.input_output_strides) + half_rotary_emb_dim;
            ${A.setByOffset("k", v.getByOffset("k"))}
          }
        }`;
    };
    return { name: "RotaryEmbedding", shaderCache: { hint: te({ interleaved: n }).cacheKey, inputDependencies: ["rank", "rank", "rank", "rank"] }, getShaderSource: w, getRunData: () => ({ outputs: [{ dims: e[0].dims, dataType: e[0].dataType }], dispatchGroup: { x: Math.ceil(E.size(g) / Bt) }, programUniforms: b }) };
  }, Kl = (e, t) => {
    ph(e.inputs, t), e.compute(un(e.inputs, t));
  };
});
var mh;
var fh;
var Zl;
var hh;
var Ql;
var Yl = L(() => {
  "use strict";
  Se();
  ee();
  Yr();
  Eo();
  Po();
  ct();
  Oo();
  ue();
  mh = (e, t) => {
    if (t.doRotary && e.length <= 7) throw new Error("cos_cache and sin_cache inputs are required if do_rotary is specified");
    let n = e[0], r = e[1], o = e[2], a = e[3], s = e[4];
    if (t.doRotary !== 0 && e.length <= 7) throw new Error("cos_cast and sin_cache are expected if do_rotary attribute is non-zero");
    if (t.localWindowSize !== -1) throw new Error("Local attention is not supported");
    if (t.softcap !== 0) throw new Error("Softcap is not supported");
    if (t.rotaryInterleaved !== 0) throw new Error("Rotary interleaved is not supported");
    if (t.smoothSoftmax) throw new Error("Smooth softmax is not supported");
    if (n.dims.length !== 3 && n.dims.length !== 5) throw new Error("Input query is expected to have 3 or 5 dimensions");
    let u = false, d = n.dims[0], c = n.dims[1], m = n.dims.length === 3 ? u ? n.dims[2] / 3 : n.dims[2] : t.numHeads * n.dims[4], f = c, g = 0, _ = !r || r.dims.length === 0, b = Math.floor(_ ? m / (t.numHeads + 2 * t.kvNumHeads) : m / t.numHeads);
    _ && (m = b * t.numHeads);
    let w = a && a.dims.length !== 0, x2 = s && s.dims.length !== 0;
    if (w && a.dims.length === 4 && a.dims[0] === d && a.dims[1] !== t.kvNumHeads && a.dims[2] === t.kvNumHeads && a.dims[3] === b) throw new Error("BSNH pastKey/pastValue is not supported");
    if (w && x2) {
      if (a.dims.length !== 4) throw new Error('Input "past_key" is expected to have 4 dimensions');
      if (s.dims.length !== 4) throw new Error('Input "past_value" is expected to have 4 dimensions');
      g = a.dims[2];
    } else if (w || x2) throw new Error('Input "past_key" and "past_value" shall be both present or both absent');
    let $ = 1;
    if (r && r.dims.length > 0) {
      if (n.dims.length !== 3) throw new Error('Input "query" is expected to have 3 dimensions when key is given');
      if (r.dims.length < 3 || r.dims.length > 5) throw new Error('Input "key" is expected to have 3, 4, or 5 dimensions');
      if (n.dims[0] !== r.dims[0]) throw new Error('Input "query" and "key" shall have same dim 0 (batch size)');
      if (r.dims.length === 3) {
        if (n.dims[2] % r.dims[2] !== 0) throw new Error('Dimension 2 of "query" should be a multiple of "key"');
        f = r.dims[1];
      } else if (r.dims.length === 5) {
        if (r.dims[2] !== t.numHeads || r.dims[3] !== 2 || r.dims[4] !== b) throw new Error('Expect "key" shape (batch_size, kv_sequence_length, num_heads, 2, head_size) for packed kv');
        if (o) throw new Error('Expect "value" be none when "key" has packed kv format.');
        f = r.dims[1];
      } else {
        if (r.dims[1] !== t.numHeads || r.dims[3] !== b) throw new Error('Expect "key" shape (batch_size, num_heads, kv_sequence_length, head_size) for past_key');
        f = r.dims[2];
      }
    } else {
      if (n.dims.length !== 3 && n.dims.length !== 5) throw new Error('Input "query" is expected to have 3 or 5 dimensions when key is empty');
      if (n.dims.length === 5 && (n.dims[2] !== t.numHeads || n.dims[3] !== 3)) throw new Error('Expect "query" shape (batch_size, kv_sequence_length, num_heads, 3, head_size) for packed kv');
      $ = 3;
    }
    let T = 0, C = false, A = t.kvNumHeads ? b * t.kvNumHeads : m;
    if (o && o.dims.length > 0) {
      if (o.dims.length !== 3 && o.dims.length !== 4) throw new Error('Input "value" is expected to have 3 or 4 dimensions');
      if (n.dims[0] !== o.dims[0]) throw new Error('Input "query" and "value" shall have same dim 0 (batch_size)');
      if (o.dims.length === 3) {
        if (f !== o.dims[1]) throw new Error('Input "key" and "value" shall have the same dim 1 (kv_sequence_length)');
        A = o.dims[2];
      } else {
        if (f !== o.dims[2]) throw new Error('Input "past_key" and "past_value" shall have the same dim 2 (kv_sequence_length)');
        A = o.dims[1] * o.dims[3], C = true;
      }
    }
    let I = e.length > 4 ? e[5] : void 0;
    if (I && I.dims.length !== 1 && I.dims[0] !== d) throw new Error('Input "seqlens" is expected to have 1 dimension and the same dim 0 as batch_size');
    return { batchSize: d, sequenceLength: c, pastSequenceLength: g, kvSequenceLength: f, totalSequenceLength: -1, maxSequenceLength: -1, inputHiddenSize: 0, hiddenSize: m, vHiddenSize: A, headSize: b, vHeadSize: Math.floor(A / t.kvNumHeads), numHeads: t.numHeads, kvNumHeads: t.kvNumHeads, nReps: t.numHeads / t.kvNumHeads, pastPresentShareBuffer: false, maskType: T, scale: t.scale, broadcastResPosBias: false, passPastInKv: C, qkvFormat: $ };
  }, fh = te({ perm: [0, 2, 1, 3] }), Zl = (e, t, n) => {
    let r = t, o = n.kvNumHeads;
    return t.dims.length === 3 && n.kvSequenceLength !== 0 && (r = t.reshape([n.batchSize, n.kvSequenceLength, o, n.headSize]), r = e.compute(Pe(r, fh.perm), { inputs: [r], outputs: [-1] })[0]), r;
  }, hh = (e, t, n, r) => {
    let o = 7, a = ["type", "type"], s = [e * t], u = e * t, d = [{ type: 12, data: u }, { type: 12, data: t }, { type: 12, data: e }], c = (m) => {
      let f = P("seq_lens", n.dataType, n.dims), g = P("total_seq_lens", r.dataType, r.dims), _ = N("pos_ids", o, s), b = [{ name: "output_size", type: "u32" }, { name: "sequence_length", type: "u32" }, { name: "batch_size", type: "u32" }];
      return `
  ${m.registerUniforms(b).declareVariables(f, g, _)}
  ${m.mainStart()}
    ${m.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
    let total_sequence_length = u32(${g.getByOffset("0")});
    let is_subsequent_prompt = uniforms.sequence_length > 1 && uniforms.sequence_length != total_sequence_length;
    let is_first_prompt = !is_subsequent_prompt && uniforms.sequence_length == total_sequence_length;
    let batch_idx = global_idx / uniforms.sequence_length;
    let sequence_idx = i32(global_idx % uniforms.sequence_length);
    var pos_id: i32 = 0;
    let seqlen = ${f.getByOffset("batch_idx")};
    let total_seqlen = seqlen + 1;
    if (is_first_prompt) {
      if (sequence_idx < total_seqlen) {
        pos_id = sequence_idx;
      } else {
        pos_id = 1;
      }
      ${_.setByOffset("global_idx", "pos_id")}
    } else if (is_subsequent_prompt) {
      let past_seqlen = total_seqlen - i32(uniforms.sequence_length);
      if (past_seqlen + sequence_idx < total_seqlen) {
        pos_id = past_seqlen + sequence_idx;
      } else {
        pos_id = 1;
      }
      ${_.setByOffset("global_idx", "pos_id")}
    } else if (global_idx < uniforms.batch_size) {
      ${_.setByOffset("global_idx", "seqlen")}
    };
  }
  `;
    };
    return { name: "GeneratePositionIds", shaderCache: { hint: `${e};${t}`, inputDependencies: a }, getRunData: () => ({ outputs: [{ dims: s, dataType: o }], dispatchGroup: { x: Math.ceil(u / 64) }, programUniforms: d }), getShaderSource: c };
  }, Ql = (e, t) => {
    let n = mh(e.inputs, t);
    if (e.inputs[0].dims.length === 5) throw new Error("Packed QKV is not implemented");
    if (e.inputs[1]?.dims.length === 5) throw new Error("Packed KV is not implemented");
    let r = e.inputs[0], o = e.inputs[1] && e.inputs[1].dims.length > 0 ? e.inputs[1] : void 0, a = e.inputs[2] && e.inputs[2].dims.length > 0 ? e.inputs[2] : void 0, s = e.inputs[3] && e.inputs[3].dims.length !== 0 ? e.inputs[3] : void 0, u = e.inputs[4] && e.inputs[4].dims.length !== 0 ? e.inputs[4] : void 0, d = e.inputs.length > 4 ? e.inputs[5] : void 0, c = e.inputs.length > 5 ? e.inputs[6] : void 0, m = n.kvNumHeads ? n.kvNumHeads : n.numHeads, f = te({ axis: 2, numOutputs: 3, splitSizes: [n.numHeads * n.headSize, m * n.headSize, m * n.headSize] }), [g, _, b] = !o && !a ? e.compute(ko([r], f), { inputs: [r], outputs: [-1, -1, -1] }) : [r, o, a], w, x2;
    if (t.doRotary) {
      let C = e.compute(hh(n.batchSize, n.sequenceLength, d, c), { inputs: [d, c], outputs: [-1] })[0], A = e.inputs[7], I = e.inputs[8], z2 = te({ interleaved: t.rotaryInterleaved !== 0, numHeads: n.numHeads, rotaryEmbeddingDim: 0, scale: t.scale }), D = [g, C, A, I], R = [-1];
      w = e.compute(un(D, z2), { inputs: D, outputs: R })[0], D.splice(0, 1, _);
      let H = te({ interleaved: t.rotaryInterleaved !== 0, numHeads: n.kvNumHeads, rotaryEmbeddingDim: 0, scale: t.scale });
      x2 = e.compute(un(D, H), { inputs: D, outputs: R })[0];
    }
    let v = sr(e, n.batchSize, n.numHeads, n.sequenceLength, n.headSize, t.doRotary ? w : g, void 0, 0), $ = Zl(e, t.doRotary ? x2 : _, n), T = Zl(e, b, n);
    Ht(e, v, $, T, void 0, void 0, s, u, void 0, n, d, c);
  };
});
var Xl;
var gh;
var yh;
var Jl;
var ed = L(() => {
  "use strict";
  ee();
  ae();
  ct();
  ue();
  Xl = (e, t, n, r, o, a, s, u) => {
    let d = he(a), c = d === 1 ? "f32" : `vec${d}f`, m = d === 1 ? "vec2f" : `mat2x${d}f`, f = o * s, g = 64;
    f === 1 && (g = 256);
    let _ = [o, s, a / d], b = [o, s, 2], w = ["rank", "type", "type"], x2 = [];
    x2.push(...W(_, b));
    let v = ($) => {
      let T = P("x", t.dataType, 3, d), C = P("scale", n.dataType, n.dims), A = P("bias", r.dataType, r.dims), I = N("output", 1, 3, 2), z2 = [T, C, A, I];
      return `
  var<workgroup> workgroup_shared : array<${m}, ${g}>;
  const workgroup_size = ${g}u;
  ${$.declareVariables(...z2)}
  ${$.mainStart(g)}
    let batch = workgroup_index / uniforms.x_shape[1];
    let channel = workgroup_index % uniforms.x_shape[1];
    let hight = uniforms.x_shape[2];
    // initialize workgroup memory
    var sum = ${c}(0);
    var squared_sum = ${c}(0);
    for (var h = local_idx; h < hight; h += workgroup_size) {
      let value = ${c}(${T.get("batch", "channel", "h")});
      sum += value;
      squared_sum += value * value;
    }
    workgroup_shared[local_idx] = ${m}(sum, squared_sum);
    workgroupBarrier();

    for (var currSize = workgroup_size >> 1;  currSize > 0; currSize = currSize >> 1) {
      if (local_idx < currSize) {
        workgroup_shared[local_idx] = workgroup_shared[local_idx] + workgroup_shared[local_idx + currSize];
      }
      workgroupBarrier();
    }
    if (local_idx == 0) {
      let sum_final = ${je("workgroup_shared[0][0]", d)} / f32(hight * ${d});
      let squared_sum_final = ${je("workgroup_shared[0][1]", d)} / f32(hight * ${d});

      let inv_std_dev = inverseSqrt(squared_sum_final - sum_final * sum_final + f32(${u}));
      let channel_scale = inv_std_dev * f32(scale[channel]);
      let channel_shift = f32(bias[channel]) - sum_final * channel_scale;
      output[workgroup_index] = vec2f(channel_scale, channel_shift);
    }
  }`;
    };
    return e.compute({ name: "InstanceNormComputeChannelScaleShift", shaderCache: { hint: `${d};${u};${g}`, inputDependencies: w }, getRunData: () => ({ outputs: [{ dims: b, dataType: 1 }], dispatchGroup: { x: f }, programUniforms: x2 }), getShaderSource: v }, { inputs: [t, n, r], outputs: [-1] })[0];
  }, gh = (e, t, n) => {
    let r = t[0].dims, o = r, a = 2, s = r[0], u = r[1], d = E.sizeFromDimension(r, a), c = he(d), m = E.size(o) / c, f = Xl(e, t[0], t[1], t[2], s, d, u, n.epsilon), g = [s, u, d / c], _ = [s, u], b = ["type", "none"], w = (x2) => {
      let v = P("x", t[0].dataType, g.length, c), $ = P("scale_shift", 1, _.length, 2), T = N("output", t[0].dataType, g.length, c), C = [v, $, T];
      return `
  ${x2.registerUniform("output_size", "u32").declareVariables(...C)}
  ${x2.mainStart()}
  ${x2.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
      let outputIndices = ${T.offsetToIndices("global_idx")};
      let batch = outputIndices[0];
      let channel = outputIndices[1];
      let scale_shift = ${$.getByIndices("vec2<u32>(batch, channel)")};
      let value = ${v.getByOffset("global_idx")} * ${T.type.value}(scale_shift.x) + ${T.type.value}(scale_shift.y);
      ${T.setByOffset("global_idx", "value")};
  }`;
    };
    e.compute({ name: "InstanceNormalization", shaderCache: { hint: `${c}`, inputDependencies: b }, getRunData: () => ({ outputs: [{ dims: o, dataType: t[0].dataType }], dispatchGroup: { x: Math.ceil(m / 64) }, programUniforms: [{ type: 12, data: m }, ...W(g, _, g)] }), getShaderSource: w }, { inputs: [t[0], f] });
  }, yh = (e, t, n) => {
    let r = t[0].dims, o = r, a = r[0], s = r[r.length - 1], u = E.sizeFromDimension(r, 1) / s, d = he(s), c = E.size(o) / d, m = [{ type: 12, data: u }, { type: 12, data: Math.floor(s / d) }], f = ["type", "type"], g = false, _ = [0, r.length - 1];
    for (let v = 0; v < r.length - 2; v++) g = g || r[v + 1] !== 1, _.push(v + 1);
    g = g && r[r.length - 1] !== 1;
    let b = g ? e.compute(Pe(e.inputs[0], _), { inputs: [e.inputs[0]], outputs: [-1] })[0] : e.inputs[0].reshape(Array.from({ length: r.length }, (v, $) => r[_[$]])), w = Xl(e, b, t[1], t[2], a, u, s, n.epsilon), x2 = (v) => {
      let $ = ve(t[0].dataType), T = d === 1 ? "vec2f" : `mat${d}x2f`, C = (z2) => {
        let D = z2 === 0 ? "x" : "y", R = d === 1 ? "f32" : `vec${d}f`;
        switch (d) {
          case 1:
            return `${$}(${R}(scale.${D}))`;
          case 2:
            return `vec2<${$}>(${R}(scale[0].${D}, scale[1].${D}))`;
          case 4:
            return `vec4<${$}>(${R}(scale[0].${D}, scale[1].${D}, scale[2].${D}, scale[3].${D}))`;
          default:
            throw new Error(`Not supported compoents ${d}`);
        }
      }, A = P("input", t[0].dataType, t[0].dims, d), I = N("output", t[0].dataType, o, d);
      return `
  @group(0) @binding(0) var<storage, read> input : array<${A.type.storage}>;
  @group(0) @binding(1) var<storage, read> scale_input : array<${T}>;
  @group(0) @binding(2) var<storage, read_write> output : array<${I.type.storage}>;
  struct Uniforms {H: u32, C : u32};
  @group(0) @binding(3) var<uniform> uniforms: Uniforms;

  ${v.mainStart()}
    let current_image_number = global_idx / (uniforms.C * uniforms.H);
    let current_channel_number = global_idx % uniforms.C;

    let scale_offset = current_image_number * uniforms.C + current_channel_number;
    let scale = scale_input[scale_offset];
    output[global_idx] = fma(input[global_idx], ${C(0)}, ${C(1)});
  }`;
    };
    e.compute({ name: "InstanceNormalizationNHWC", shaderCache: { hint: `${d}`, inputDependencies: f }, getRunData: () => ({ outputs: [{ dims: o, dataType: t[0].dataType }], dispatchGroup: { x: Math.ceil(c / 64) }, programUniforms: m }), getShaderSource: x2 }, { inputs: [t[0], w] });
  }, Jl = (e, t) => {
    t.format === "NHWC" ? yh(e, e.inputs, t) : gh(e, e.inputs, t);
  };
});
var bh;
var _h;
var td;
var rd = L(() => {
  "use strict";
  ee();
  ae();
  ue();
  bh = (e) => {
    if (!e || e.length < 2) throw new Error("layerNorm requires at least 2 inputs.");
  }, _h = (e, t, n) => {
    let r = t.simplified, o = e[0].dims, a = e[1], s = !r && e[2], u = o, d = E.normalizeAxis(t.axis, o.length), c = E.sizeToDimension(o, d), m = E.sizeFromDimension(o, d), f = E.size(a.dims), g = s ? E.size(s.dims) : 0;
    if (f !== m || s && g !== m) throw new Error(`Size of X.shape()[axis:] == ${m}.
       Size of scale and bias (if provided) must match this.
       Got scale size of ${f} and bias size of ${g}`);
    let _ = [];
    for (let A = 0; A < o.length; ++A) A < d ? _.push(o[A]) : _.push(1);
    let b = he(m), w = ["type", "type"], x2 = [{ type: 12, data: c }, { type: 1, data: m }, { type: 12, data: Math.floor(m / b) }, { type: 1, data: t.epsilon }];
    s && w.push("type");
    let v = n > 1, $ = n > 2, T = (A) => {
      let I = ve(e[0].dataType), z2 = [P("x", e[0].dataType, e[0].dims, b), P("scale", a.dataType, a.dims, b)];
      s && z2.push(P("bias", s.dataType, s.dims, b)), z2.push(N("output", e[0].dataType, u, b)), v && z2.push(N("mean_data_output", 1, _)), $ && z2.push(N("inv_std_output", 1, _));
      let D = [{ name: "norm_count", type: "u32" }, { name: "norm_size", type: "f32" }, { name: "norm_size_vectorized", type: "u32" }, { name: "epsilon", type: "f32" }];
      return `
  ${A.registerUniforms(D).declareVariables(...z2)}
  ${A.mainStart()}
    ${A.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.norm_count")}
    let offset = global_idx * uniforms.norm_size_vectorized;
    var mean_vector = ${fo("f32", b)};
    var mean_square_vector = ${fo("f32", b)};

    for (var h: u32 = 0u; h < uniforms.norm_size_vectorized; h++) {
      let value = ${Mt(I, b, "x[h + offset]")};
      mean_vector += value;
      mean_square_vector += value * value;
    }
    let mean = ${je("mean_vector", b)} / uniforms.norm_size;
    let inv_std_dev = inverseSqrt(${je("mean_square_vector", b)} / uniforms.norm_size ${r ? "" : "- mean * mean"} + uniforms.epsilon);

    for (var j: u32 = 0; j < uniforms.norm_size_vectorized; j++) {
      let f32input = ${Mt(I, b, "x[j + offset]")};
      let f32scale = ${Mt(I, b, "scale[j]")};
      output[j + offset] = ${z2[0].type.value}((f32input ${r ? "" : "- mean"}) * inv_std_dev * f32scale
        ${s ? `+ ${Mt(I, b, "bias[j]")}` : ""}
      );
    }

    ${v ? "mean_data_output[global_idx] = mean" : ""};
    ${$ ? "inv_std_output[global_idx] = inv_std_dev" : ""};
  }`;
    }, C = [{ dims: u, dataType: e[0].dataType }];
    return v && C.push({ dims: _, dataType: 1 }), $ && C.push({ dims: _, dataType: 1 }), { name: "LayerNormalization", shaderCache: { hint: `${b};${n};${r}`, inputDependencies: w }, getRunData: () => ({ outputs: C, dispatchGroup: { x: Math.ceil(c / 64) }, programUniforms: x2 }), getShaderSource: T };
  }, td = (e, t) => {
    bh(e.inputs), e.compute(_h(e.inputs, t, e.outputCount));
  };
});
var wh;
var nd;
var od = L(() => {
  "use strict";
  ae();
  nn();
  on();
  wh = (e) => {
    if (!e || e.length !== 2) throw new Error("MatMul requires 2 inputs.");
    if (e[0].dims[e[0].dims.length - 1] !== e[1].dims[e[1].dims.length - 2]) throw new Error("shared dimension does not match.");
  }, nd = (e) => {
    wh(e.inputs);
    let t = tt.calcShape(e.inputs[0].dims, e.inputs[1].dims, true);
    if (!t) throw new Error("Can't use matmul on the given tensors");
    let n = t[t.length - 1], r = e.inputs[0].dims[e.inputs[0].dims.length - 1];
    if (n < 8 && r < 8) e.compute(rn(e.inputs, { activation: "" }, t));
    else {
      let o = t[t.length - 2], a = E.size(e.inputs[0].dims.slice(0, -2)), s = E.size(e.inputs[1].dims.slice(0, -2));
      if (a !== 1 && o === 1 && s === 1) {
        let u = e.inputs[0].reshape([1, a, r]), d = e.inputs[1].reshape([1, r, n]), c = [1, a, n], m = [u, d];
        e.compute(ar(m, { activation: "" }, t, c), { inputs: m });
      } else e.compute(ar(e.inputs, { activation: "" }, t));
    }
  };
});
var vh;
var $h;
var xh;
var id;
var ad;
var sd = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  vh = (e, t) => {
    if (e.length < 3 || e.length > 4) throw new Error("MatMulNBits requires 3 or 4 inputs");
    let n = e[0], r = n.dims.length;
    if (n.dims[r - 1] !== t.k) throw new Error("The last dim of input shape does not match the k value");
    let o = Math.floor((t.k + t.blockSize - 1) / t.blockSize), a = t.blockSize / 8 * t.bits, s = e[1];
    if (!E.areEqual(s.dims, [t.n, o, a])) throw new Error("The second inputs must be 3D tensor with shape N X nBlocksPerCol X blobSize");
    let d = e[2].dims;
    if (E.size(d) !== t.n * o) throw new Error("scales input size error.");
    if (e.length === 4) {
      let m = e[3].dims, f = t.n * (t.bits === 8 ? o : Math.floor((o * t.bits + 7) / 8));
      if (E.size(m) !== f) throw new Error("zeroPoints input size error.");
    }
  }, $h = (e, t) => {
    let n = e[0].dims, r = n.length, o = n[r - 2], a = t.k, s = t.n, u = n.slice(0, r - 2), d = E.size(u), m = e[1].dims[2] / 4, f = e[0].dataType, g = he(t.k), _ = he(m), b = he(s), w = u.concat([o, s]), x2 = o > 1 && s / b % 2 === 0 ? 2 : 1, v = E.size(w) / b / x2, $ = 64, T = [], C = [d, o, a / g], A = E.convertShape(e[1].dims).slice();
    A.splice(-1, 1, m / _), T.push(...W(C)), T.push(...W(A)), T.push(...W(e[2].dims)), e.length === 4 && T.push(...W(E.convertShape(e[3].dims)));
    let I = [d, o, s / b];
    T.push(...W(I));
    let z2 = (D) => {
      let R = C.length, H = P("a", e[0].dataType, R, g), q = P("b", 12, A.length, _), Y = P("scales", e[2].dataType, e[2].dims.length), ne = [H, q, Y], F2 = e.length === 4 ? P("zero_points", 12, e[3].dims.length) : void 0;
      F2 && ne.push(F2);
      let me = I.length, oe2 = N("output", e[0].dataType, me, b), j2 = ve(e[0].dataType), ie = (() => {
        switch (g) {
          case 1:
            return `array<${j2}, 8>`;
          case 2:
            return `mat4x2<${j2}>`;
          case 4:
            return `mat2x4<${j2}>`;
          default:
            throw new Error(`${g}-component is not supported.`);
        }
      })(), Z = () => {
        let pe2 = `
          // reuse a data
            var input_offset = ${H.indicesToOffset(`${H.type.indices}(batch, row, word_offset)`)};
            var a_data: ${ie};
            for (var j: u32 = 0; j < ${8 / g}; j++) {
              a_data[j] = ${H.getByOffset("input_offset")};
              input_offset++;
            }
          `;
        for (let J = 0; J < b * x2; J++) pe2 += `
            b_value = ${_ === 1 ? `b${J}_data` : `b${J}_data[i]`};
            b_value_lower = unpack4xU8(b_value & b_mask);
            b_value_upper = unpack4xU8((b_value >> 4) & b_mask);
            b_quantized_values = ${ie}(${Array.from({ length: 4 }, (V, O) => `${j2}(b_value_lower[${O}]), ${j2}(b_value_upper[${O}])`).join(", ")});
            b_dequantized_values = ${g === 1 ? `${ie}(${Array.from({ length: 8 }, (V, O) => `(b_quantized_values[${O}] - ${F2 ? `zero_point${J}` : "zero_point"}) * scale${J}`).join(", ")});` : `(b_quantized_values - ${ie}(${Array(8).fill(`${F2 ? `zero_point${J}` : "zero_point"}`).join(",")})) * scale${J};`};
            workgroup_shared[local_id.x * ${x2} + ${Math.floor(J / b)}]${b > 1 ? `[${J % b}]` : ""} += ${Array.from({ length: 8 / g }, (V, O) => `${g === 1 ? `a_data[${O}] * b_dequantized_values[${O}]` : `dot(a_data[${O}], b_dequantized_values[${O}])`}`).join(" + ")};
          `;
        return pe2;
      }, ce = () => {
        let pe2 = `
            var col_index = col * ${b};
            ${F2 ? `
            let zero_point_bytes_per_col = (nBlocksPerCol + 1) / 2;
            var zero_point_byte_count: u32;
            var zero_point_word_index: u32;
            var zero_point_byte_offset: u32;
            let zero_point_nibble_offset: u32 = block & 0x1u;
            var zero_point_bits_offset: u32;
            var zero_point_word: u32;` : `
            // The default zero point is 8 for unsigned 4-bit quantization.
            let zero_point = ${j2}(8);`}
            `;
        for (let J = 0; J < b * x2; J++) pe2 += `
            let scale${J} = ${Y.getByOffset("col_index * nBlocksPerCol + block")};
            ${F2 ? `
            zero_point_byte_count = col_index * zero_point_bytes_per_col + (block >> 0x1u);
            zero_point_word_index = zero_point_byte_count >> 0x2u;
            zero_point_byte_offset = zero_point_byte_count & 0x3u;
            zero_point_bits_offset = (zero_point_byte_offset << 3) + (zero_point_nibble_offset << 2);
            zero_point_word = ${F2.getByOffset("zero_point_word_index")} >> zero_point_bits_offset;
            let zero_point${J} = ${j2}((zero_point_word) & 0xFu);` : ""}
            col_index += 1;`;
        return pe2;
      }, Te2 = () => {
        let pe2 = `col_index = col * ${b};`;
        for (let J = 0; J < b * x2; J++) pe2 += `
            let b${J}_data = ${q.getByIndices(`${q.type.indices}(col_index, block, word)`)};
            col_index += 1;`;
        return pe2 += `
            var b_value: u32;
            let b_mask: u32 = 0x0F0F0F0Fu;
            var b_value_lower: vec4<u32>;
            var b_value_upper: vec4<u32>;
            var b_quantized_values: ${ie};
            var b_dequantized_values: ${ie};`, pe2;
      };
      return `
        var<workgroup> workgroup_shared: array<${oe2.type.value}, ${x2 * $}>;
        ${D.declareVariables(...ne, oe2)}
        ${D.mainStart([$, 1, 1])}
          let output_indices = ${oe2.offsetToIndices(`(global_idx / ${$}) * ${x2}`)};
          let col = output_indices[2];
          let row = output_indices[1];
          let batch = output_indices[0];
          let nBlocksPerCol = uniforms.b_shape[1];

          for (var block = local_id.x; block < nBlocksPerCol; block += ${$}) {
            //process one block
            var word_offset: u32 = block * ${t.blockSize / g};
            ${ce()}
            for (var word: u32 = 0; word < ${m}; word += ${_}) {
              ${Te2()}
              for (var i: u32 = 0; i < ${_}; i++) {
                ${Z()}
                word_offset += ${8 / g};
              }
            }
          }
          workgroupBarrier();

          if (local_id.x < ${x2}) {
            var output_value: ${oe2.type.value} = ${oe2.type.value}(0);
            var workgroup_shared_offset: u32 = local_id.x;
            for (var b: u32 = 0u; b < ${$}u; b++) {
              output_value += workgroup_shared[workgroup_shared_offset];
              workgroup_shared_offset += ${x2};
            }
            ${oe2.setByIndices(`${oe2.type.indices}(batch, row, col + local_id.x)`, "output_value")};
          }
        }`;
    };
    return { name: "MatMulNBits", shaderCache: { hint: `${t.blockSize};${t.bits};${g};${_};${b};${x2};${$}`, inputDependencies: Array(e.length).fill("rank") }, getRunData: () => ({ outputs: [{ dims: w, dataType: f }], dispatchGroup: { x: v }, programUniforms: T }), getShaderSource: z2 };
  }, xh = (e, t) => {
    let n = e[0].dims, r = n.length, o = n[r - 2], a = t.k, s = t.n, u = n.slice(0, r - 2), d = E.size(u), m = e[1].dims[2] / 4, f = e[0].dataType, g = he(t.k), _ = he(m), b = u.concat([o, s]), w = 128, x2 = s % 8 === 0 ? 8 : s % 4 === 0 ? 4 : 1, v = w / x2, $ = v * _ * 8, T = $ / g, C = $ / t.blockSize, A = E.size(b) / x2, I = [], z2 = [d, o, a / g], D = E.convertShape(e[1].dims).slice();
    D.splice(-1, 1, m / _), I.push(...W(z2)), I.push(...W(D)), I.push(...W(e[2].dims)), e.length === 4 && I.push(...W(E.convertShape(e[3].dims)));
    let R = [d, o, s];
    I.push(...W(R));
    let H = (q) => {
      let Y = z2.length, ne = P("a", e[0].dataType, Y, g), F2 = P("b", 12, D.length, _), me = P("scales", e[2].dataType, e[2].dims.length), oe2 = [ne, F2, me], j2 = e.length === 4 ? P("zero_points", 12, e[3].dims.length) : void 0;
      j2 && oe2.push(j2);
      let ie = R.length, Z = N("output", e[0].dataType, ie), ce = ve(e[0].dataType), Te2 = () => {
        switch (g) {
          case 1:
            return `
          let a_data0 = vec4<${ce}>(sub_a[word_offset], sub_a[word_offset + 1], sub_a[word_offset + 2], sub_a[word_offset + 3]);
          let a_data1 = vec4<${ce}>(sub_a[word_offset + 4], sub_a[word_offset + 5], sub_a[word_offset + 6], sub_a[word_offset + 7]);`;
          case 2:
            return `
          let a_data0 = vec4<${ce}>(sub_a[word_offset], sub_a[word_offset + 1]);
          let a_data1 = vec4<${ce}>(sub_a[word_offset + 2], sub_a[word_offset + 3]);`;
          case 4:
            return `
          let a_data0 = sub_a[word_offset];
          let a_data1 = sub_a[word_offset + 1];`;
          default:
            throw new Error(`${g}-component is not supported.`);
        }
      };
      return `
        var<workgroup> sub_a: array<${ne.type.value}, ${T}>;
        var<workgroup> inter_results: array<array<${Z.type.value}, ${v}>, ${x2}>;
        ${q.declareVariables(...oe2, Z)}
        ${q.mainStart([v, x2, 1])}
          let output_indices = ${Z.offsetToIndices(`workgroup_index * ${x2}`)};
          let col = output_indices[2];
          let row = output_indices[1];
          let batch = output_indices[0];
          let n_blocks_per_col = uniforms.b_shape[1];
          let num_tiles =  (n_blocks_per_col - 1) / ${C} + 1;

          // Loop over shared dimension.
          for (var tile: u32 = 0; tile < num_tiles; tile += 1) {
            let a_col_start = tile * ${T};
            // load one tile A data into shared memory.
            for (var a_offset = local_idx; a_offset < ${T}; a_offset += ${w})
            {
              let a_col = a_col_start + a_offset;
              if (a_col < uniforms.a_shape[2])
              {
                sub_a[a_offset] = ${ne.getByIndices(`${ne.type.indices}(batch, row, a_col)`)};
              } else {
                sub_a[a_offset] = ${ne.type.value}(0);
              }
            }
            workgroupBarrier();

            // each thread process one block
            let b_row = col + local_id.y;
            let block = tile * ${C} + local_id.x;
            ${j2 ? `
            let zero_point_bytes_per_col = (n_blocks_per_col + 1) / 2;
            let zero_point_byte_count = b_row * zero_point_bytes_per_col + (block >> 0x1u);
            let zero_point_word_index = zero_point_byte_count >> 0x2u;
            let zero_point_byte_offset = zero_point_byte_count & 0x3u;
            let zero_point_nibble_offset: u32 = block & 0x1u;
            let zero_point_bits_offset = (zero_point_byte_offset << 3) + (zero_point_nibble_offset << 2);
            let zero_point_word = ${j2.getByOffset("zero_point_word_index")} >> zero_point_bits_offset;
            let zero_point = ${ce}((zero_point_word) & 0xFu);` : `
            // The default zero point is 8 for unsigned 4-bit quantization.
            let zero_point = ${ce}(8);`}
            let scale = ${me.getByOffset("b_row * n_blocks_per_col + block")};
            let b_data = ${F2.getByIndices(`${F2.type.indices}(b_row, block, 0)`)};
            var word_offset = local_id.x * ${t.blockSize / g};
            for (var i: u32 = 0; i < ${_}; i++) {
              ${Te2()}
              let b_value = ${_ === 1 ? "b_data" : "b_data[i]"};
              let b_value_lower = unpack4xU8(b_value & 0x0F0F0F0Fu);
              let b_value_upper = unpack4xU8((b_value >> 4) & 0x0F0F0F0Fu);
              let b_quantized_values = mat2x4<${ce}>(${Array.from({ length: 4 }, (pe2, J) => `${ce}(b_value_lower[${J}]), ${ce}(b_value_upper[${J}])`).join(", ")});
              let b_dequantized_values = (b_quantized_values - mat2x4<${ce}>(${Array(8).fill("zero_point").join(",")})) * scale;
              inter_results[local_id.y][local_id.x] += ${Array.from({ length: 2 }, (pe2, J) => `${`dot(a_data${J}, b_dequantized_values[${J}])`}`).join(" + ")};
              word_offset += ${8 / g};
            }
            workgroupBarrier();
          }

          if (local_idx < ${x2}) {
            var output_value: ${Z.type.value} = ${Z.type.value}(0);
            for (var b = 0u; b < ${v}; b++) {
              output_value += inter_results[local_idx][b];
            }
            if (col + local_idx < uniforms.output_shape[2])
            {
              ${Z.setByIndices(`${Z.type.indices}(batch, row, col + local_idx)`, "output_value")}
            }
          }
        }`;
    };
    return { name: "BlockwiseMatMulNBits32", shaderCache: { hint: `${t.blockSize};${g};${_};${v};${x2}`, inputDependencies: Array(e.length).fill("rank") }, getRunData: () => ({ outputs: [{ dims: b, dataType: f }], dispatchGroup: { x: A }, programUniforms: I }), getShaderSource: H };
  }, id = (e, t) => {
    vh(e.inputs, t), t.blockSize === 32 && e.adapterInfo.isVendor("intel") && e.adapterInfo.isArchitecture("gen-12lp") ? e.compute(xh(e.inputs, t)) : e.compute($h(e.inputs, t));
  }, ad = (e) => te(e);
});
var Sh;
var Th;
var Ch;
var Ih;
var Ah;
var Eh;
var kh;
var Ph;
var ud;
var ld = L(() => {
  "use strict";
  ee();
  ae();
  ue();
  Sh = (e) => {
    if (!e || e.length < 1) throw new Error("Too few inputs");
    if (e[0].dataType !== 1 && e[0].dataType !== 10) throw new Error("Input type must be float or float16.");
    if (e.length >= 2) {
      let t = e[0].dims.length * 2 === e[1].dims[0];
      if (e.length === 4 && (t = e[3].dims[0] * 2 === e[1].dims[0]), !t) throw new Error("The pads should be a 1D tensor of shape [2 * input_rank] or [2 * num_axes].");
    }
  }, Th = (e, t, n) => {
    let r = "";
    for (let o = t - 1; o >= 0; --o) r += `
            k = i32(${e.indicesGet("indices", o)}) - ${K("uniforms.pads", o, n)};
            if (k < 0) {
              break;
            }
            if (k >= i32(${K("uniforms.x_shape", o, t)})) {
              break;
            }
            offset += k * i32(${K("uniforms.x_strides", o, t)});
        `;
    return `
          value = ${e.type.value}(uniforms.constant_value);
          for (var i = 0; i < 1; i++) {
            var offset = 0;
            var k = 0;
            ${r}
            value = x[offset];
          }
      `;
  }, Ch = (e, t, n) => {
    let r = "";
    for (let o = t - 1; o >= 0; --o) r += `
                k = i32(${e.indicesGet("indices", o)}) - ${K("uniforms.pads", o, n)};
                if (k < 0) {
                  k = -k;
                }
                {
                  let _2n_1 = 2 * (i32(${K("uniforms.x_shape", o, t)}) - 1);
                  k = k % _2n_1;
                  if(k >= i32(${K("uniforms.x_shape", o, t)})) {
                    k = _2n_1 - k;
                  }
                }
                offset += k * i32(${K("uniforms.x_strides", o, t)});
            `;
    return `
              var offset = 0;
              var k = 0;
              ${r}
              value = x[offset];
          `;
  }, Ih = (e, t, n) => {
    let r = "";
    for (let o = t - 1; o >= 0; --o) r += `
                k = i32(${e.indicesGet("indices", o)}) - ${K("uniforms.pads", o, n)};
                if (k < 0) {
                  k = 0;
                }
                if (k >= i32(${K("uniforms.x_shape", o, t)})) {
                  k = i32(${K("uniforms.x_shape", o, t)}) - 1;
                }
                offset += k * i32(${K("uniforms.x_strides", o, t)});
            `;
    return `
              var offset = 0;
              var k = 0;
              ${r}
              value = x[offset];
          `;
  }, Ah = (e, t, n) => {
    let r = "";
    for (let o = t - 1; o >= 0; --o) r += `
                k = i32(${e.indicesGet("indices", o)}) - ${K("uniforms.pads", o, n)};
                if (k < 0)  {
                  k += i32(${K("uniforms.x_shape", o, t)}]);
                }
                if (k >= i32(${K("uniforms.x_shape", o, t)})) {
                  k -= i32(${K("uniforms.x_shape", o, t)});
                }
                offset += k * i32(${K("uniforms.x_strides", o, t)});
            `;
    return `
              var offset = 0;
              var k = 0;
              ${r}
              value = x[offset];
          `;
  }, Eh = (e, t, n) => {
    switch (n.mode) {
      case 0:
        return Th(e, t, n.pads.length);
      case 1:
        return Ch(e, t, n.pads.length);
      case 2:
        return Ih(e, t, n.pads.length);
      case 3:
        return Ah(e, t, n.pads.length);
      default:
        throw new Error("Invalid mode");
    }
  }, kh = (e, t) => {
    let n = E.padShape(e[0].dims.slice(), t.pads), r = e[0].dims, o = E.size(n), a = [{ type: 12, data: o }, { type: 6, data: t.pads }], s = e.length >= 3 && e[2].data;
    t.mode === 0 && a.push({ type: s ? e[2].dataType : 1, data: t.value }), a.push(...W(e[0].dims, n));
    let u = ["rank"], d = (c) => {
      let m = N("output", e[0].dataType, n.length), f = P("x", e[0].dataType, r.length), g = f.type.value, _ = Eh(m, r.length, t), b = [{ name: "output_size", type: "u32" }, { name: "pads", type: "i32", length: t.pads.length }];
      return t.mode === 0 && b.push({ name: "constant_value", type: s ? g : "f32" }), `
            ${c.registerUniforms(b).declareVariables(f, m)}
            ${c.mainStart()}
            ${c.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}

            let indices = ${m.offsetToIndices("global_idx")};

            var value = ${g}(0);
            ${_}
            output[global_idx] = value;
        }`;
    };
    return { name: "Pad", shaderCache: { hint: `${t.mode}${s}`, inputDependencies: u }, getRunData: () => ({ outputs: [{ dims: n, dataType: e[0].dataType }], dispatchGroup: { x: Math.ceil(E.size(n) / 64) }, programUniforms: a }), getShaderSource: d };
  }, Ph = (e, t) => {
    if (e.length > 1) {
      let n = e[1].getBigInt64Array(), r = e.length >= 3 && e[2].data ? e[2].dataType === 10 ? e[2].getUint16Array()[0] : e[2].getFloat32Array()[0] : 0, o = e[0].dims.length, a = new Int32Array(2 * o).fill(0);
      if (e.length >= 4) {
        let u = e[3].getBigInt64Array();
        for (let d = 0; d < u.length; d++) a[Number(u[d])] = Number(n[d]), a[Number(u[d]) + o] = Number(n[d + u.length]);
      } else n.forEach((u, d) => a[Number(d)] = Number(u));
      let s = [];
      return a.forEach((u) => s.push(u)), { mode: t.mode, value: r, pads: s };
    } else return t;
  }, ud = (e, t) => {
    Sh(e.inputs);
    let n = Ph(e.inputs, t);
    e.compute(kh(e.inputs, n), { inputs: [0] });
  };
});
var ln;
var dd;
var cd;
var pd;
var md;
var Oh;
var zh;
var fd;
var hd;
var gd;
var yd;
var bd;
var _d;
var wd;
var vd;
var $d;
var xd;
var Sd;
var Td;
var Cd = L(() => {
  "use strict";
  Ve();
  ee();
  ae();
  ue();
  ln = (e) => {
    if (we.webgpu.validateInputContent && (!e || e.length !== 1)) throw new Error("Pool ops requires 1 input.");
  }, dd = (e, t, n) => {
    let r = t.format === "NHWC", o = e.dims.slice();
    r && o.splice(1, 0, o.pop());
    let a = Object.hasOwnProperty.call(t, "dilations"), s = t.kernelShape.slice(), u = t.strides.slice(), d = a ? t.dilations.slice() : [], c = t.pads.slice();
    Dt.adjustPoolAttributes(n, o, s, u, d, c);
    let m = Dt.computePoolOutputShape(n, o, u, d, s, c, t.autoPad), f = Object.assign({}, t);
    a ? Object.assign(f, { kernelShape: s, strides: u, pads: c, dilations: d, cacheKey: t.cacheKey }) : Object.assign(f, { kernelShape: s, strides: u, pads: c, cacheKey: t.cacheKey });
    let g = m.slice();
    return g.push(g.splice(1, 1)[0]), [f, r ? g : m];
  }, cd = (e, t) => {
    let n = t.format === "NHWC", r = E.size(e), o = E.size(t.kernelShape), a = [{ type: 12, data: r }, { type: 12, data: o }], s = [{ name: "outputSize", type: "u32" }, { name: "kernelSize", type: "u32" }];
    if (t.kernelShape.length <= 2) {
      let u = t.kernelShape[t.kernelShape.length - 1], d = t.strides[t.strides.length - 1], c = t.pads[t.pads.length / 2 - 1], m = t.pads[t.pads.length - 1], f = !!(c + m);
      a.push({ type: 12, data: u }, { type: 12, data: d }, { type: 12, data: c }, { type: 12, data: m }), s.push({ name: "kw", type: "u32" }, { name: "sw", type: "u32" }, { name: "pwStart", type: "u32" }, { name: "pwEnd", type: "u32" });
      let g = false;
      if (t.kernelShape.length === 2) {
        let _ = t.kernelShape[t.kernelShape.length - 2], b = t.strides[t.strides.length - 2], w = t.pads[t.pads.length / 2 - 2], x2 = t.pads[t.pads.length - 2];
        g = !!(w + x2), a.push({ type: 12, data: _ }, { type: 12, data: b }, { type: 12, data: w }, { type: 12, data: x2 }), s.push({ name: "kh", type: "u32" }, { name: "sh", type: "u32" }, { name: "phStart", type: "u32" }, { name: "phEnd", type: "u32" });
      }
      return [a, s, true, f, g];
    } else {
      if (n) throw new Error("Pooling with kernelShape.length > 2 is not supported for NHWC format.");
      let u = E.computeStrides(t.kernelShape);
      a.push({ type: 12, data: u }, { type: 12, data: t.pads }, { type: 12, data: t.strides }), s.push({ name: "kernelStrides", type: "u32", length: u.length }, { name: "pads", type: "u32", length: t.pads.length }, { name: "strides", type: "u32", length: t.strides.length });
      let d = t.pads.reduce((c, m) => c + m);
      return [a, s, !!d, false, false];
    }
  }, pd = (e, t, n, r, o, a, s, u, d, c, m, f) => {
    let g = o.format === "NHWC", _ = t.type.value, b = N("output", t.type.tensor, r);
    if (o.kernelShape.length <= 2) {
      let w = "", x2 = "", v = "", $ = n - (g ? 2 : 1);
      if (m ? w = `
                for (var i: u32 = 0u; i < uniforms.kw; i++) {
                  xIndices[${$}] = indices[${$}] * uniforms.sw - uniforms.pwStart + i;
                  if (xIndices[${$}] < 0 || xIndices[${$}]
                      >= uniforms.x_shape[${$}]) {
                    pad++;
                    continue;
                  }
                  let x_val = x[${t.indicesToOffset("xIndices")}];
                  ${a}
                }` : w = `
                for (var i: u32 = 0u; i < uniforms.kw; i++) {
                  xIndices[${$}] = indices[${$}] * uniforms.sw - uniforms.pwStart + i;
                  let x_val = x[${t.indicesToOffset("xIndices")}];
                  ${a}
                }`, o.kernelShape.length === 2) {
        let C = n - (g ? 3 : 2);
        f ? x2 = `
                for (var j: u32 = 0u; j < uniforms.kh; j++) {
                  xIndices[${C}] = indices[${C}] * uniforms.sh - uniforms.phStart + j;
                  if (xIndices[${C}] < 0 || xIndices[${C}] >= uniforms.x_shape[${C}]) {
                    pad += i32(uniforms.kw);
                    continue;
                  }
              ` : x2 = `
                for (var j: u32 = 0u; j < uniforms.kh; j++) {
                  xIndices[${C}] = indices[${C}] * uniforms.sh - uniforms.phStart + j;
                `, v = `
              }
            `;
      }
      return `
            ${e.registerUniforms(d).declareVariables(t, b)}

            ${e.mainStart()}
              ${e.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}

              let indices = ${b.offsetToIndices("global_idx")};
              var xIndices = ${b.offsetToIndices("global_idx")};

              var value = ${_}(${u});
              var pad = 0;
              ${x2}
              ${w}
              ${v}
              ${s}

              output[global_idx] = value;
            }`;
    } else {
      if (g) throw new Error("Pooling with kernelShape.length > 2 is not supported for NHWC format.");
      let w = o.kernelShape.length, x2 = o.pads.length, v = "";
      return c ? v = `
                if (xIndices[j] >= uniforms.x_shape[j]) {
                  pad++;
                  isPad = true;
                  break;
                }
              }
              if (!isPad) {
                let x_val = x[${t.indicesToOffset("xIndices")}];
                ${a}
              }` : v = `
              }
              let x_val = x[${t.indicesToOffset("xIndices")}];
              ${a}
            `, `
            ${e.registerUniforms(d).declareVariables(t, b)}

            ${e.mainStart()}
              ${e.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}
              let indices = ${b.offsetToIndices("global_idx")};
              var xIndices = ${b.offsetToIndices("global_idx")};

              var offsets: array<u32, ${w}>;

              var value = ${_}(${u});
              var pad = 0;
              var isPad = false;

              for (var i: u32 = 0u; i < uniforms.kernelSize; i++) {
                var offset = i;
                for (var j = 0u; j < ${w - 1}u; j++) {
                  offsets[j] = offset / ${K("uniforms.kernelStrides", "j", w)};
                  offset -= offsets[j] * ${K("uniforms.kernelStrides", "j", w)};
                }
                offsets[${w - 1}] = offset;

                isPad = false;
                for (var j = ${n - w}u; j < ${n}u; j++) {
                  xIndices[j] = indices[j] * ${K("uniforms.strides", `j - ${n - w}u`, w)}
                    + offsets[j - ${n - w}u] - ${K("uniforms.pads", "j - 2u", x2)};
                  ${v}
              }
              ${s}

              output[global_idx] = value;
            }`;
    }
  }, md = (e) => `${e.format};${e.ceilMode};${e.autoPad};${e.kernelShape.length}`, Oh = (e) => `${md(e)};${e.countIncludePad}`, zh = (e) => `${md(e)};${e.storageOrder};${e.dilations}`, fd = (e) => ({ format: e.format, autoPad: ["NOTSET", "VALID", "SAME_UPPER", "SAME_LOWER"][e.auto_pad], ceilMode: e.ceil_mode, kernelShape: e.kernel_shape, strides: e.strides, pads: e.pads }), hd = (e, t, n, r) => {
    let [o, a] = dd(t, r, n), s = P("x", t.dataType, t.dims.length), u = s.type.value, d = "value += x_val;", c = "";
    o.countIncludePad ? c += `value /= ${u}(uniforms.kernelSize);` : c += `value /= ${u}(i32(uniforms.kernelSize) - pad);`;
    let [m, f, g, _, b] = cd(a, o);
    m.push(...W(t.dims, a));
    let w = ["rank"];
    return { name: e, shaderCache: { hint: `${r.cacheKey};${g};${_};${b}`, inputDependencies: w }, getRunData: () => ({ outputs: [{ dims: a, dataType: t.dataType }], dispatchGroup: { x: Math.ceil(E.size(a) / 64) }, programUniforms: m }), getShaderSource: (x2) => pd(x2, s, t.dims.length, a.length, o, d, c, 0, f, g, _, b) };
  }, gd = (e) => {
    let t = e.count_include_pad !== 0, n = fd(e);
    if (n.ceilMode !== 0) throw new Error("using ceil() in shape computation is not yet supported for AveragePool");
    let r = { countIncludePad: t, ...n, cacheKey: "" };
    return { ...r, cacheKey: Oh(r) };
  }, yd = (e, t) => {
    ln(e.inputs), e.compute(hd("AveragePool", e.inputs[0], false, t));
  }, bd = { autoPad: "", ceilMode: 0, countIncludePad: false, kernelShape: [], strides: [], pads: [], storageOrder: 0, dilations: [] }, _d = (e) => {
    let t = e.format;
    return { format: t, ...bd, cacheKey: t };
  }, wd = (e, t) => {
    ln(e.inputs), e.compute(hd("GlobalAveragePool", e.inputs[0], true, t));
  }, vd = (e, t, n, r) => {
    let [o, a] = dd(t, r, n), s = `
      value = max(x_val, value);
    `, u = "", d = P("x", t.dataType, t.dims.length), c = ["rank"], [m, f, g, _, b] = cd(a, o);
    return m.push(...W(t.dims, a)), { name: e, shaderCache: { hint: `${r.cacheKey};${g};${_};${b}`, inputDependencies: c }, getRunData: () => ({ outputs: [{ dims: a, dataType: t.dataType }], dispatchGroup: { x: Math.ceil(E.size(a) / 64) }, programUniforms: m }), getShaderSource: (w) => pd(w, d, t.dims.length, a.length, o, s, u, t.dataType === 10 ? -65504 : -1e5, f, g, _, b) };
  }, $d = (e, t) => {
    ln(e.inputs), e.compute(vd("MaxPool", e.inputs[0], false, t));
  }, xd = (e) => {
    let t = e.storage_order, n = e.dilations, r = fd(e);
    if (t !== 0) throw new Error("column major storage order is not yet supported for MaxPool");
    if (r.ceilMode !== 0) throw new Error("using ceil() in shape computation is not yet supported for MaxPool");
    let o = { storageOrder: t, dilations: n, ...r, cacheKey: "" };
    return { ...o, cacheKey: zh(o) };
  }, Sd = (e) => {
    let t = e.format;
    return { format: t, ...bd, cacheKey: t };
  }, Td = (e, t) => {
    ln(e.inputs), e.compute(vd("GlobalMaxPool", e.inputs[0], true, t));
  };
});
var Bh;
var Mh;
var Id;
var Ad;
var Ed = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  Bh = (e, t) => {
    if (e.length < 2 || e.length > 3) throw new Error("DequantizeLinear requires 2 or 3 inputs.");
    if (e.length === 3 && e[1].dims === e[2].dims) throw new Error("x-scale and x-zero-point must have the same shape.");
    if (e.length === 3 && e[0].dataType !== e[2].dataType) throw new Error("x and x-zero-point must have the same data type.");
    if (e[0].dataType === 6 && e.length > 2) throw new Error("In the case of dequantizing int32 there is no zero point.");
    if (e[1].dims.length !== 0 && e[1].dims.length !== 1 && e[1].dims.length !== e[0].dims.length) throw new Error("scale input must be a scalar, a 1D tensor, or have the same rank as the input tensor.");
    if (e.length > 2) {
      if (e[0].dataType !== e[2].dataType) throw new Error("x and x-zero-point must have the same data type.");
      if (e[1].dims.length !== e[2].dims.length) throw new Error("scale and zero-point inputs must have the same rank.");
      if (!e[1].dims.map((n, r) => n === e[2].dims[r]).reduce((n, r) => n && r, true)) throw new Error("scale and zero-point inputs must have the same shape.");
    }
    if (t.blockSize > 0) {
      if (e[1].dims.length === 0 || e[1].dims.length === 1 && e[1].dims[0] === 1) throw new Error("blockSize must be set only for block quantization.");
      if (!e[1].dims.map((o, a) => a === t.axis || o === e[0].dims[a]).reduce((o, a) => o && a, true)) throw new Error("For block qunatization, scale input shape to match the input shape except for the axis");
      if (e[1].dims.length !== e[0].dims.length) throw new Error("For block qunatization the scale input rank must be the same as the x rank.");
      let n = e[0].dims[t.axis], r = e[1].dims[t.axis];
      if (t.blockSize < Math.ceil(n / r) || t.blockSize > Math.ceil(n / (r - 1) - 1)) throw new Error("blockSize must be with in the range [ceil(dI / Si), ceil(dI / (Si - 1) - 1)].");
    }
  }, Mh = (e, t) => {
    let n = E.normalizeAxis(t.axis, e[0].dims.length), r = e[0].dataType, o = r === 3, a = e[0].dims, s = e[1].dataType, u = E.size(a), d = r === 3 || r === 2, c = d ? [Math.ceil(E.size(e[0].dims) / 4)] : e[0].dims, m = e[1].dims, f = e.length > 2 ? e[2] : void 0, g = f ? d ? [Math.ceil(E.size(f.dims) / 4)] : f.dims : void 0, _ = m.length === 0 || m.length === 1 && m[0] === 1, b = _ === false && m.length === 1, w = he(u), x2 = _ && (!d || w === 4), v = x2 ? w : 1, $ = x2 && !d ? w : 1, T = P("input", d ? 12 : r, c.length, $), C = P("scale", s, m.length), A = f ? P("zero_point", d ? 12 : r, g.length) : void 0, I = N("output", s, a.length, v), z2 = [T, C];
    A && z2.push(A);
    let D = [c, m];
    f && D.push(g);
    let R = [{ type: 12, data: u / v }, { type: 12, data: n }, { type: 12, data: t.blockSize }, ...W(...D, a)], H = (q) => {
      let Y = [{ name: "output_size", type: "u32" }, { name: "axis", type: "u32" }, { name: "block_size", type: "u32" }];
      return `
      ${q.registerUniforms(Y).declareVariables(...z2, I)}
      ${q.mainStart()}
          ${q.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
          let output_indices = ${I.offsetToIndices("global_idx")};

          // Set input x
          ${d ? `
            let input = ${T.getByOffset("global_idx / 4")};
            let x_vec = ${o ? "unpack4xI8(input)" : "unpack4xU8(input)"};
            let x_value = ${v === 1 ? "x_vec[global_idx % 4]" : "x_vec"};` : `let x_value = ${T.getByOffset("global_idx")};`};

          // Set scale input
          ${_ ? `let scale_value= ${C.getByOffset("0")}` : b ? `
            let scale_index = ${I.indicesGet("output_indices", "uniforms.axis")};
            let scale_value= ${C.getByOffset("scale_index")};` : `
            var scale_indices: ${C.type.indices} = output_indices;
            let index = ${C.indicesGet("scale_indices", "uniforms.axis")} / uniforms.block_size;
            ${C.indicesSet("scale_indices", "uniforms.axis", "index")};
            let scale_value= ${C.getByIndices("scale_indices")};`};

          // Set zero-point input
          ${A ? _ ? d ? `
                let zero_point_input = ${A.getByOffset("0")};
                let zero_point_vec =  ${o ? "unpack4xI8(zero_point_input)" : "unpack4xU8(zero_point_input)"};
                let zero_point_value= zero_point_vec[0]` : `let zero_point_value = ${A.getByOffset("0")}` : b ? d ? `
                let zero_point_index = ${I.indicesGet("output_indices", "uniforms.axis")};
                let zero_point_input = ${A.getByOffset("zero_point_index / 4")};
                let zero_point_vec =  ${o ? "unpack4xI8(zero_point_input)" : "unpack4xU8(zero_point_input)"};
                let zero_point_value = zero_point_vec[zero_point_index % 4]` : `
                let zero_point_index = ${I.indicesGet("output_indices", "uniforms.axis")};
                let zero_point_value = ${A.getByOffset("zero_point_index")};` : d ? `
                let zero_point_offset = ${C.indicesToOffset("scale_indices")};
                let zero_point_input = ${A.getByOffset("zero_point_offset / 4")};
                let zero_point_vec = ${o ? "unpack4xI8(zero_point_input)" : "unpack4xU8(zero_point_input)"};
                let zero_point_value = zero_point_vec[zero_point_offset % 4];` : `let zero_point_value = ${A.getByIndices("scale_indices")};` : `let zero_point_value = ${d ? o ? "i32" : "u32" : T.type.value}(0);`};
      // Compute and write output
      ${I.setByOffset("global_idx", `${I.type.value}(x_value - zero_point_value) * scale_value`)};
      }`;
    };
    return { name: "DequantizeLinear", shaderCache: { hint: t.cacheKey, inputDependencies: A ? ["rank", "rank", "rank"] : ["rank", "rank"] }, getShaderSource: H, getRunData: () => ({ outputs: [{ dims: a, dataType: s }], dispatchGroup: { x: Math.ceil(u / v / 64), y: 1, z: 1 }, programUniforms: R }) };
  }, Id = (e, t) => {
    Bh(e.inputs, t), e.compute(Mh(e.inputs, t));
  }, Ad = (e) => te({ axis: e.axis, blockSize: e.blockSize });
});
var Rh;
var Uh;
var kd;
var Pd = L(() => {
  "use strict";
  Ve();
  ee();
  ue();
  Rh = (e, t, n) => {
    let r = e === t, o = e < t && n < 0, a = e > t && n > 0;
    if (r || o || a) throw new Error("Range these inputs' contents are invalid.");
  }, Uh = (e, t, n, r) => {
    let o = Math.abs(Math.ceil((t - e) / n)), a = [o], s = o, u = [{ type: 12, data: s }, { type: r, data: e }, { type: r, data: n }, ...W(a)], d = (c) => {
      let m = N("output", r, a.length), f = m.type.value, g = [{ name: "outputSize", type: "u32" }, { name: "start", type: f }, { name: "delta", type: f }];
      return `
        ${c.registerUniforms(g).declareVariables(m)}
        ${c.mainStart()}
        ${c.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}
        output[global_idx] = uniforms.start + ${f}(global_idx) * uniforms.delta;
      }`;
    };
    return { name: "Range", shaderCache: { hint: `${r}` }, getShaderSource: d, getRunData: () => ({ outputs: [{ dims: a, dataType: r }], dispatchGroup: { x: Math.ceil(s / 64) }, programUniforms: u }) };
  }, kd = (e) => {
    let t = 0, n = 0, r = 0;
    e.inputs[0].dataType === 6 ? (t = e.inputs[0].getInt32Array()[0], n = e.inputs[1].getInt32Array()[0], r = e.inputs[2].getInt32Array()[0]) : e.inputs[0].dataType === 1 && (t = e.inputs[0].getFloat32Array()[0], n = e.inputs[1].getFloat32Array()[0], r = e.inputs[2].getFloat32Array()[0]), we.webgpu.validateInputContent && Rh(t, n, r), e.compute(Uh(t, n, r, e.inputs[0].dataType), { inputs: [] });
  };
});
var Nh;
var Vh;
var Od;
var zd;
var Dd = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  Nh = (e, t, n, r) => {
    if (e !== "none" && r !== "i32" && r !== "u32" && r !== "f32") throw new Error(`Input ${r} is not supported with reduction ${e}.`);
    let o = `{
                var oldValue = 0;
                loop {
                  let newValueF32 =`, a = `;
                  let newValue = bitcast<i32>(newValueF32);
                  let res = atomicCompareExchangeWeak(&${t}, oldValue, newValue);
                  if res.exchanged {
                    break;
                  }
                  oldValue = res.old_value;
                }
              }`;
    switch (e) {
      case "none":
        return `${t}=${n};`;
      case "add":
        return r === "i32" || r === "u32" ? `atomicAdd(&${t}, bitcast<${r}>(${n}));` : `
              ${o}bitcast<${r}>(oldValue) + (${n})${a}`;
      case "max":
        return r === "i32" || r === "u32" ? `atomicMax(&${t}, bitcast<${r}>(${n}));` : `
                ${o}max(bitcast<f32>(oldValue), (${n}))${a}`;
      case "min":
        return r === "i32" || r === "u32" ? `atomicMin(&${t}, bitcast<${r}>(${n}));` : `${o}min(bitcast<${r}>(oldValue), (${n}))${a}`;
      case "mul":
        return `${o}(bitcast<${r}>(oldValue) * (${n}))${a}`;
      default:
        throw new Error(`Reduction ${e} is not supported.`);
    }
  }, Vh = (e, t) => {
    let n = e[0].dims, r = e[1].dims, o = n, a = 1, s = Math.ceil(E.sizeToDimension(r, r.length - 1) / a), u = r[r.length - 1], d = E.sizeFromDimension(n, u), c = [{ type: 12, data: s }, { type: 12, data: u }, { type: 12, data: d }, ...W(e[1].dims, e[2].dims, o)], m = (f) => {
      let g = P("indices", e[1].dataType, e[1].dims.length), _ = P("updates", e[2].dataType, e[2].dims.length, a), b = t.reduction !== "none" && t.reduction !== "" ? as("output", e[0].dataType, o.length) : N("output", e[0].dataType, o.length, a);
      return `
      ${f.registerUniform("output_size", "u32").registerUniform("last_index_dimension", "u32").registerUniform("num_updates_elements", "u32").declareVariables(g, _, b)}
      ${f.mainStart()}
        ${f.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
  var data_offset = 0u;
  let indices_start = uniforms.last_index_dimension * global_idx;
  let indices_end = indices_start + uniforms.last_index_dimension;
  for (var i = indices_start; i < indices_end; i++) {
    var index = i32(indices[i].x);
    ${e[0].dims.length === 1 ? `
    let element_count_dim = uniforms.output_strides;
    let dim_value = uniforms.output_shape;` : `
    let element_count_dim = uniforms.output_strides[i - indices_start];
    let dim_value = uniforms.output_shape[i - indices_start];`}
    if (index >= 0) {
      if (index >= i32(dim_value)) {
        index = i32(dim_value - 1);
      }
    } else {
      if (index < -i32(dim_value)) {
        index = 0;
      } else {
        index += i32(dim_value);
      }
    }
    data_offset += u32((u32(index) * element_count_dim));
  }

  for (var i = 0u; i < uniforms.num_updates_elements; i++) {
    let value = updates[uniforms.num_updates_elements * global_idx + i];
    ${Nh(t.reduction, "output[data_offset + i]", "value", b.type.value)}
  }

      }`;
    };
    return { name: "ScatterND", shaderCache: { hint: `${t.cacheKey}_${t.reduction}`, inputDependencies: ["rank", "rank"] }, getRunData: () => ({ outputs: [{ dims: o, dataType: e[0].dataType }], dispatchGroup: { x: Math.ceil(s / 64) }, programUniforms: c }), getShaderSource: m };
  }, Od = (e) => te({ reduction: e.reduction }), zd = (e, t) => {
    e.compute(Vh(e.inputs, t), { inputs: [e.inputs[1], e.inputs[2]], outputs: [] });
  };
});
var Lh;
var Wh;
var Gh;
var Bd;
var Hh;
var Fh;
var qh;
var jh;
var Kh;
var Zh;
var Qh;
var Yh;
var Md;
var Xh;
var Jh;
var eg;
var tg;
var rg;
var Rd;
var Ud;
var Nd = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  Lh = (e, t) => {
    if (e.every((n) => n > 0 || (() => {
      throw new Error("Resize requires scales input values to be positive");
    })), e.length > 0) {
      if (t.mode === "linear") {
        if (!(e.length === 2 || e.length === 3 || e.length === 4 && e[0] === 1 && e[1] === 1 || e.length === 4 && e[0] === 1 && e[3] === 1 || e.length === 5 && e[0] === 1 && e[1] === 1)) throw new Error(`For linear mode, Resize requires scales to be 2D, 3D, 4D with either two outermost or one innermost and
            one outermost scale values equal to 1, or 5D with two outermost scale values equal to 1`);
      } else if (t.mode === "cubic" && !(e.length === 2 || e.length === 4 && e[0] === 1 && e[1] === 1 || e.length === 4 && e[0] === 1 && e[3] === 1)) throw new Error("Resize requires scales input size to be 2 or 4 for cubic mode");
    }
  }, Wh = (e, t, n) => {
    t.every((o) => o >= 0 && o < n || (() => {
      throw new Error("Resize requires axes input values to be positive and less than rank");
    }));
    let r = new Array(n).fill(1);
    return t.forEach((o, a) => r[o] = e[a]), r;
  }, Gh = (e, t, n, r, o, a) => {
    let [s, u, d] = n > 10 ? [1, 2, 3] : [-1, e.length > 1 ? 1 : -1, -1], c = e[0].dims.length;
    if (s > 0 && e.length > s && e[s].dims.length > 0) e[s].getFloat32Array().forEach((m) => a.push(m));
    else if (t.coordinateTransformMode === "tf_crop_and_resize") throw new Error("Resize requires RoI input to be specified when coordinateTransformMode is tfCropAndResize");
    if (u > 0 && e.length > u && e[u].dims.length === 1 && e[u].dims[0] > 0) {
      if (e[u].getFloat32Array().forEach((m) => r.push(m)), r.length !== 0 && r.length !== c && n >= 18 && r.length !== t.axes.length) throw new Error("Resize requires scales input size to be same as input rank or axes size for opset 18 and up");
      Lh(r, t), t.axes.length > 0 && Wh(r, t.axes, c).forEach((m, f) => r[f] = m);
    }
    if (d > 0 && e.length > d && e[d].dims.length === 1 && e[d].dims[0] > 0 && (e[d].getBigInt64Array().forEach((m) => o.push(Number(m))), o.length !== 0 && o.length !== c && n >= 18 && o.length !== t.axes.length)) throw new Error("Resize requires sizes input size to be same as input rank or axes size for opset 18 and up");
    if (t.axes.length > 0) {
      if (r.length !== 0 && r.length !== t.axes.length) throw new Error('Resize requires "scales" input size to be of axes rank when axes attributes is specified');
      if (o.length !== 0 && o.length !== t.axes.length) throw new Error('Resize requires "sizes" input size to be of rank axes rank when axes attributes is specified');
    }
    if (typeof r < "u" && typeof o < "u" && r.length > 0 && o.length > c) throw new Error("Resize requires only of scales or sizes to be specified");
  }, Bd = (e, t, n, r) => `
  // The whole part and the fractional part are calculated separately due to inaccuracy of floating
  // point division. As an example, f32(21) / f32(7) may evaluate to 2.99... instead of 3, causing an
  // offset-by-one error later in floor().
  let big = (${e}) * (${t});
  let whole = ${r}(big / (${n}));
  let fract = ${r}(big % (${n})) / ${r}(${n});
  return whole + fract;
`, Hh = (e, t) => `fn getOriginalCoordinateFromResizedCoordinate(xResized: u32, xScale: f32, lengthResized: u32,
     lengthOriginal: u32, roiStart: f32, roiEnd: f32) -> ${t} { ` + (() => {
    switch (e) {
      case "asymmetric":
        return `
          if (xScale < 1.0 || floor(xScale) != xScale) {
            return ${t}(xResized) / ${t}(xScale);
          } else {
            ${Bd("xResized", "lengthOriginal", "lengthResized", t)}
          }
        `;
      case "pytorch_half_pixel":
        return `if (lengthResized > 1) {
                    return (${t}(xResized) + 0.5) / ${t}(xScale) - 0.5;
                  } else {
                    return 0.0;
                  }`;
      case "tf_half_pixel_for_nn":
        return `return (${t}(xResized) + 0.5) / ${t}(xScale);`;
      case "align_corners":
        return `if (lengthResized == 1) {
                    return 0.0;
                  } else {
                    ${Bd("xResized", "lengthOriginal - 1", "lengthResized - 1", t)}
                  }`;
      case "tf_crop_and_resize":
        return `if (lengthResized > 1) {
                    return ${t}(roiStart) * ${t}(lengthOriginal - 1) +
                        (${t}(xResized) * ${t}(roiEnd - roiStart) * ${t}(lengthOriginal - 1)) /
                        ${t}(lengthResized - 1);
                  } else {
                    return 0.5 * ${t}(roiStart + roiEnd) * ${t}(lengthOriginal - 1);
                  }`;
      case "half_pixel_symmetric":
        return `const outputWidth = ${t}xScale * ${t}(lengthResized);
                  const adjustment = ${t}(lengthResized) / outputWidth;
                  const center = ${t}(lengthOriginal) / 2;
                  const offset = center * (1 - adjustment);
                  return offset + ((${t}(xResized) + 0.5) / ${t}(xScale)) - 0.5;`;
      case "half_pixel":
        return `return ((${t}(xResized) + 0.5) / ${t}(xScale)) - 0.5;`;
      default:
        throw new Error(`Coordinate transform mode ${e} is not supported`);
    }
  })() + "}", Fh = (e, t, n) => `fn getNearestPixelFromOriginal(xOriginal: ${n}, isDownSample: bool) -> ${n} {` + (() => {
    switch (e) {
      case "round_prefer_ceil":
        return "if (fract(xOriginal) == 0.5) {             return ceil(xOriginal);           } else {             return round(xOriginal);           }";
      case "floor":
        return "return floor(xOriginal);";
      case "ceil":
        return "return ceil(xOriginal);";
      case "round_prefer_floor":
        return "if (fract(xOriginal) == 0.5) {                     return floor(xOriginal);                   } else {                     return round(xOriginal);                   }";
      case "simple":
      default:
        if (t < 11) return "if (isDownSample)                     {                       return ceil(xOriginal);                     } else {                       return xOriginal;                     }";
        throw new Error(`Nearest mode ${e} is not supported`);
    }
  })() + "}", qh = (e, t, n) => {
    let r = new Array(n).fill(0).concat(new Array(n).fill(1)), o = e.length === 0 ? r : e.slice();
    return t.length > 0 ? (t.forEach((a, s) => {
      r[a] = o[s], r[s + n] = o[t.length + s];
    }), r) : o;
  }, jh = (e, t, n, r) => {
    let o = [];
    if (n.length > 0) if (r.length > 0) {
      if (e.forEach((a) => o.push(a)), Math.max(...r) > e.length) throw new Error("axes is out of bound");
      r.forEach((a, s) => o[a] = n[s]);
    } else n.forEach((a) => o.push(a));
    else {
      if (t.length === 0) throw new Error("Resize requires either scales or sizes.");
      o = e.map((a, s) => Math.round(a * t[s]));
    }
    return o;
  }, Kh = (e, t, n) => {
    let r = (() => {
      switch (n.keepAspectRatioPolicy) {
        case "not_larger":
          return n.axes.length > 0 ? Math.min(...n.axes.map((a) => t[a]), Number.MAX_VALUE) : Math.min(...t, Number.MAX_VALUE);
        case "not_smaller":
          return n.axes.length > 0 ? Math.max(...n.axes.map((a) => t[a]), Number.MIN_VALUE) : Math.max(...t, Number.MIN_VALUE);
        default:
          throw new Error(`Keep aspect ratio policy ${n.keepAspectRatioPolicy} is not supported`);
      }
    })();
    t.fill(1, 0, t.length);
    let o = e.slice();
    return n.axes.length > 0 ? (n.axes.forEach((a) => t[a] = r), n.axes.forEach((a) => o[a] = Math.round(e[a] * t[a]))) : (t.fill(r, 0, t.length), o.forEach((a, s) => o[s] = Math.round(a * t[s]))), o;
  }, Zh = (e, t, n, r, o) => `
    fn calculateOriginalIndicesFromOutputIndices(output_indices: ${e.type.indices}) -> array<${e.type.value}, ${n.length}> {
      var original_indices: array<${e.type.value}, ${n.length}>;
      for (var i:u32 = 0; i < ${n.length}; i++) {
        var output_index = ${e.indicesGet("output_indices", "i")};
        var scale = ${K("uniforms.scales", "i", r)};
        var roi_low = ${K("uniforms.roi", "i", o)};
        var roi_hi = ${K("uniforms.roi", `i + ${t.length}`, o)};
        if (scale == 1.0) {
          original_indices[i] = ${e.type.value}(output_index);
        } else {
          var input_shape_i = ${K("uniforms.input_shape", "i", t.length)};
          var output_shape_i = ${K("uniforms.output_shape", "i", n.length)};
          original_indices[i] = getOriginalCoordinateFromResizedCoordinate(output_index, scale, output_shape_i,
                                                                           input_shape_i, roi_low, roi_hi);
        }
      }
      return original_indices;
    }`, Qh = (e, t, n, r, o, a, s) => `
    fn calculateInputIndicesFromOutputIndices(output_indices: ${t.type.indices}) -> ${e.type.indices} {
      var input_indices: ${e.type.indices};
      for (var i:u32 = 0; i < ${r.length}; i++) {
        var output_index = ${t.indicesGet("output_indices", "i")};
        var input_index: u32;
        var scale = ${K("uniforms.scales", "i", o)};
        if (scale == 1.0) {
          input_index = output_index;
        } else {
          var roi_low = ${K("uniforms.roi", "i", a)};
          var roi_hi = ${K("uniforms.roi", `i + ${n.length}`, a)};
          var input_shape_i = ${K("uniforms.input_shape", "i", n.length)};
          var output_shape_i = ${K("uniforms.output_shape", "i", r.length)};
          var original_idx = getOriginalCoordinateFromResizedCoordinate(output_index, scale, output_shape_i,
                                                                        input_shape_i, roi_low, roi_hi);
          if (!${s} || (original_idx >= 0 && original_idx < ${t.type.value}(input_shape_i))) {
            if (original_idx < 0) {
              input_index = 0;
            } else if (original_idx > ${t.type.value}(input_shape_i - 1)) {
              input_index = input_shape_i - 1;
            } else {
              input_index = u32(getNearestPixelFromOriginal(original_idx, scale < 1));
            }
          } else {
            input_index = u32(original_idx);
          }
        }
        ${e.indicesSet("input_indices", "i", "input_index")}
      }
      return input_indices;
    }`, Yh = (e, t) => `
    fn checkInputIndices(input_indices: ${e.type.indices}) -> bool {
      for (var i:u32 = 0; i < ${t.length}; i++) {
        var input_index = ${e.indicesGet("input_indices", "i")};
        if (input_index < 0 || input_index >= ${K("uniforms.input_shape", "i", t.length)}) {
          return false;
        }
      }
      return true;
    }`, Md = (e, t, n, r) => e.rank > r ? `
    ${e.indicesSet("input_indices", t, "channel")};
    ${e.indicesSet("input_indices", n, "batch")};
` : "", Xh = (e, t, n, r, o) => {
    let [s, u, d, c] = n.length === 2 ? [-1, 0, 1, -1] : [0, 2, 3, 1], m = e.type.value;
    return `
    fn getInputValue(batch: u32, channel: u32, row: u32, col: u32) -> ${m} {
      var input_indices: ${e.type.indices};
      ${e.indicesSet("input_indices", u, `max(0, min(row, ${n[u]} - 1))`)};
      ${e.indicesSet("input_indices", d, `max(0, min(col, ${n[d]} - 1))`)};
      ${Md(e, c, s, 2)}
      return ${e.getByIndices("input_indices")};
    }

    fn bilinearInterpolation(output_indices: ${t.type.indices}) -> ${m} {
      var originalIndices = calculateOriginalIndicesFromOutputIndices(output_indices);
      var row:${m} = originalIndices[${u}];
      var col:${m} = originalIndices[${d}];
      ${r ? `if (row < 0 || row > (${n[u]} - 1) || col < 0 || col > (${n[d]} - 1)) {
        return ${o};
      }` : ""};
      row = max(0, min(row, ${n[u]} - 1));
      col = max(0, min(col, ${n[d]} - 1));
      var row1: u32 = u32(row);
      var col1: u32 = u32(col);
      var row2: u32 = u32(row + 1);
      var col2: u32 = u32(col + 1);
      var channel: u32 = ${n.length > 2 ? `u32(originalIndices[${c}])` : "0"};
      var batch: u32 =  ${n.length > 2 ? `u32(originalIndices[${s}])` : "0"};
      var x11: ${m} = getInputValue(batch, channel, row1, col1);
      var x12: ${m} = getInputValue(batch, channel, row1, col2);
      var x21: ${m} = getInputValue(batch, channel, row2, col1);
      var x22: ${m} = getInputValue(batch, channel, row2, col2);
      var dx1: ${m} = abs(row - ${m}(row1));
      var dx2: ${m} = abs(${m}(row2) - row);
      var dy1: ${m} = abs(col - ${m}(col1));
      var dy2: ${m} = abs(${m}(col2) - col);
      if (row1 == row2) {
        dx1 = 0.5;
        dx2 = 0.5;
      }
      if (col1 == col2) {
        dy1 = 0.5;
        dy2 = 0.5;
      }
      return (x11 * dx2 * dy2 + x12 * dx2 * dy1 + x21 * dx1 * dy2 + x22 * dx1 * dy1);
    }`;
  }, Jh = (e, t, n, r, o, a, s, u, d, c) => {
    let m = n.length === 2, f = true, [g, _] = m ? [0, 1] : f ? [2, 3] : [1, 2], b = e.type.value, w = (x2) => {
      let v = x2 === g ? "row" : "col";
      return `
      fn ${v}CubicInterpolation(input_indices: ${e.type.indices}, output_indices: ${t.type.indices}) -> ${b} {
        var output_index = ${t.indicesGet("output_indices", x2)};
        var originalIdx: ${b} = getOriginalCoordinateFromResizedCoordinate(output_index, ${o[x2]},
        ${r[x2]}, ${n[x2]}, ${a[x2]}, ${a[x2]} + ${n.length});
        var fractOriginalIdx: ${b} = originalIdx - floor(originalIdx);
        var coefs = getCubicInterpolationCoefs(fractOriginalIdx);

        if (${u} && (originalIdx < 0 || originalIdx > (${n[x2]} - 1))) {
          return ${d};
        }
        var data: array<${b}, 4> = array<${b}, 4>(0.0, 0.0, 0.0, 0.0);
        for (var i: i32 = -1; i < 3; i++) {
          var ${v}: ${b} = originalIdx + ${b}(i);
          if (${v} < 0 || ${v} >= ${n[x2]}) {
            ${c ? `coefs[i + 1] = 0.0;
                        continue;` : u ? `return ${d};` : `${v} = max(0, min(${v}, ${n[x2]} - 1));`};
          }
        var input_indices_copy: ${e.type.indices} = input_indices;
          ${e.indicesSet("input_indices_copy", x2, `u32(${v})`)};
          data[i + 1] = ${x2 === g ? e.getByIndices("input_indices_copy") : "rowCubicInterpolation(input_indices_copy, output_indices)"};
        }
        return cubicInterpolation1D(data, coefs);
      }`;
    };
    return `
    ${w(g)};
    ${w(_)};
  fn getCubicInterpolationCoefs(s: ${b}) -> array<${b}, 4> {
    var absS = abs(s);
    var coeffs: array<${b}, 4> = array<${b}, 4>(0.0, 0.0, 0.0, 0.0);
    var oneMinusAbsS: ${b} = 1.0 - absS;
    var twoMinusAbsS: ${b} = 2.0 - absS;
    var onePlusAbsS: ${b} = 1.0 + absS;
    coeffs[0] = ((${s} * onePlusAbsS - 5 * ${s}) * onePlusAbsS + 8 * ${s}) * onePlusAbsS - 4 * ${s};
    coeffs[1] = ((${s} + 2) * absS - (${s} + 3)) * absS * absS + 1;
    coeffs[2] = ((${s} + 2) * oneMinusAbsS - (${s} + 3)) * oneMinusAbsS * oneMinusAbsS + 1;
    coeffs[3] = ((${s} * twoMinusAbsS - 5 * ${s}) * twoMinusAbsS + 8 * ${s}) * twoMinusAbsS - 4 * ${s};
    return coeffs;
  }

  fn cubicInterpolation1D(x: array<${b}, 4>, coefs: array<${b}, 4>) -> ${b} {
    var coefsSum: ${b} = coefs[0] + coefs[1] + coefs[2] + coefs[3];
    return (x[0] * coefs[0] + x[1] * coefs[1]+ x[2] * coefs[2]+ x[3] * coefs[3]) / coefsSum;
  }

  fn bicubicInterpolation(output_indices: ${t.type.indices}) -> ${b} {
    var input_indices: ${e.type.indices} = output_indices;
    return colCubicInterpolation(input_indices, output_indices);
  }
    `;
  }, eg = (e, t, n, r, o) => {
    let [s, u, d, c, m] = n.length === 3 ? [-1, 0, 1, 2, -1] : [0, 2, 3, 4, 1], f = e.type.value;
    return `
    fn getInputValue(batch: u32, channel: u32, depth:u32, height: u32, width: u32) -> ${f} {
      var input_indices: ${e.type.indices};
      ${e.indicesSet("input_indices", u, `max(0, min(depth, ${n[u]} - 1))`)};
      ${e.indicesSet("input_indices", d, `max(0, min(height, ${n[d]} - 1))`)};
      ${e.indicesSet("input_indices", c, `max(0, min(width, ${n[c]} - 1))`)};
      ${Md(e, m, s, 3)}
      return ${e.getByIndices("input_indices")};
    }

    fn trilinearInterpolation(output_indices: ${t.type.indices}) -> ${f} {
      var originalIndices = calculateOriginalIndicesFromOutputIndices(output_indices);
      var depth:${f} = originalIndices[${u}];
      var height:${f} = originalIndices[${d}];
      var width:${f} = originalIndices[${c}];
      ${r ? `if (depth < 0 || depth > (${n[u]} - 1) || height < 0 || height > (${n[d]} - 1) || width < 0 || (width > ${n[c]} - 1)) {
      return ${o};
        }` : ""};

    depth = max(0, min(depth, ${n[u]} - 1));
      height = max(0, min(height, ${n[d]} - 1));
      width = max(0, min(width, ${n[c]} - 1));
      var depth1: u32 = u32(depth);
      var height1: u32 = u32(height);
      var width1: u32 = u32(width);
      var depth2: u32 = u32(depth + 1);
      var height2: u32 = u32(height + 1);
      var width2: u32 = u32(width + 1);
      var channel: u32 = ${n.length > 3 ? `u32(originalIndices[${m}])` : "0"};
      var batch: u32 =  ${n.length > 3 ? `u32(originalIndices[${s}])` : "0"};

      var x111: ${f} = getInputValue(batch, channel, depth1, height1, width1);
      var x112: ${f} = getInputValue(batch, channel, depth1, height1, width2);
      var x121: ${f} = getInputValue(batch, channel, depth1, height2, width1);
      var x122: ${f} = getInputValue(batch, channel, depth1, height2, width2);
      var x211: ${f} = getInputValue(batch, channel, depth2, height1, width1);
      var x212: ${f} = getInputValue(batch, channel, depth2, height1, width2);
      var x221: ${f} = getInputValue(batch, channel, depth2, height2, width1);
      var x222: ${f} = getInputValue(batch, channel, depth2, height2, width2);
      var dx1: ${f} = abs(depth - ${f}(depth1));
      var dx2: ${f} = abs(${f}(depth2) - depth);
      var dy1: ${f} = abs(height - ${f}(height1));
      var dy2: ${f} = abs(${f}(height2) - height);
      var dz1: ${f} = abs(width - ${f}(width1));
      var dz2: ${f} = abs(${f}(width2) - width);
      if (depth1 == depth2) {
        dx1 = 0.5;
        dx2 = 0.5;
      }
      if (height1 == height2) {
        dy1 = 0.5;
        dy2 = 0.5;
      }
      if (width1 == width2) {
        dz1 = 0.5;
        dz2 = 0.5;
      }
      return (x111 * dx2 * dy2 * dz2 + x112 * dx2 * dy2 * dz1 + x121 * dx2 * dy1 *dz2 + x122 * dx2 * dy1 * dz1 +
              x211 * dx1 * dy2 * dz2 + x212 * dx1 * dy2 * dz1 + x221 * dx1 * dy1 *dz2 + x222 * dx1 * dy1 * dz1);
    }`;
  }, tg = (e, t, n, r, o, a) => {
    let s = e.dims, u = qh(a, t.axes, s.length), d = jh(s, r, o, t.axes), c = r.slice();
    r.length === 0 && (c = s.map(($, T) => $ === 0 ? 1 : d[T] / $), t.keepAspectRatioPolicy !== "stretch" && (d = Kh(s, c, t)));
    let m = N("output", e.dataType, d.length), f = P("input", e.dataType, s.length), g = E.size(d), _ = s.length === d.length && s.every(($, T) => $ === d[T]), b = t.coordinateTransformMode === "tf_crop_and_resize", w = t.extrapolationValue, x2 = f.type.value, v = ($) => `
      ${_ ? "" : `
      ${Hh(t.coordinateTransformMode, x2)};
      ${(() => {
      switch (t.mode) {
        case "nearest":
          return `
              ${Yh(f, s)};
              ${Fh(t.nearestMode, n, x2)};
              ${Qh(f, m, s, d, c.length, u.length, b)};
              `;
        case "linear":
          return `
              ${Zh(m, s, d, c.length, u.length)};
              ${(() => {
            if (s.length === 2 || s.length === 4) return `${Xh(f, m, s, b, w)}`;
            if (s.length === 3 || s.length === 5) return `${eg(f, m, s, b, w)}`;
            throw Error("Linear mode only supports input dims 2, 3, 4 and 5 are supported in linear mode.");
          })()};
            `;
        case "cubic":
          return `
            ${(() => {
            if (s.length === 2 || s.length === 4) return `${Jh(f, m, s, d, c, u, t.cubicCoeffA, b, t.extrapolationValue, t.excludeOutside)}`;
            throw Error("Cubic mode only supports input dims 2 and 4 are supported in linear mode.");
          })()};
            `;
        default:
          throw Error("Invalid resize mode");
      }
    })()};
      `}
      ${$.registerUniform("output_size", "u32").registerUniform("scales", "f32", c.length).registerUniform("roi", "f32", u.length).declareVariables(f, m)}
      ${$.mainStart()}
        ${$.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
        ${_ ? "output[global_idx] = input[global_idx];" : `
        let output_indices = ${m.offsetToIndices("global_idx")};
        var input_indices: ${f.type.indices};
        ${(() => {
      switch (t.mode) {
        case "nearest":
          return `input_indices = calculateInputIndicesFromOutputIndices(output_indices);
                if (checkInputIndices(input_indices)) {
                  output[global_idx] = ${f.getByIndices("input_indices")};
                } else {
                  output[global_idx] = ${t.extrapolationValue};
                }`;
        case "linear":
          return `output[global_idx] = ${s.length === 2 || s.length === 4 ? "bilinearInterpolation" : "trilinearInterpolation"}(output_indices);`;
        case "cubic":
          return "output[global_idx] = bicubicInterpolation(output_indices);";
        default:
          throw Error(`Unsupported resize mode: ${t.mode}`);
      }
    })()};
`}
      }`;
    return { name: "Resize", shaderCache: { hint: `${t.cacheKey}|${n}|${c.length > 0 ? t.mode === "cubic" ? c : c.length : ""}|${o.length > 0 ? o : ""}|${u.length > 0 ? u : ""}|${_}|${t.mode === "nearest" ? s.length : s}`, inputDependencies: ["rank"] }, getShaderSource: v, getRunData: () => ({ outputs: [{ dims: d, dataType: e.dataType }], dispatchGroup: { x: Math.ceil(g / 64) }, programUniforms: [{ type: 12, data: g }, { type: 1, data: c }, { type: 1, data: u }, ...W(s, d)] }) };
  }, rg = (e) => {
    let t = e.customDataBuffer;
    return new Uint32Array(t, t.byteOffset, 1)[0];
  }, Rd = (e, t) => {
    let n = [], r = [], o = [], a = rg(e);
    if (t.antialias !== 0) throw Error("Only default value (0) for Antialias attribute is supported");
    Gh(e.inputs, t, a, n, r, o), e.compute(tg(e.inputs[0], t, a, n, r, o), { inputs: [0] });
  }, Ud = (e) => {
    let t = e.antialias, n = e.axes, r = e.coordinateTransformMode, o = e.cubicCoeffA, a = e.excludeOutside !== 0, s = e.extrapolationValue, u = e.keepAspectRatioPolicy, d = e.mode, c = e.nearestMode === "" ? "simple" : e.nearestMode;
    return te({ antialias: t, axes: n, coordinateTransformMode: r, cubicCoeffA: o, excludeOutside: a, extrapolationValue: s, keepAspectRatioPolicy: u, mode: d, nearestMode: c });
  };
});
var ng;
var og;
var Vd;
var Ld = L(() => {
  "use strict";
  ee();
  ae();
  ue();
  ng = (e) => {
    if (!e || e.length < 3) throw new Error("layerNorm requires at least 3 inputs.");
    let t = e[0], n = e[1], r = e[2];
    if (t.dataType !== n.dataType || t.dataType !== r.dataType) throw new Error("All inputs must have the same data type");
    if (t.dims.length !== 3 && t.dims.length !== 2) throw new Error("Input must be 2D or 3D");
    if (n.dims.length !== 3 && n.dims.length !== 2) throw new Error("Skip must be 2D or 3D");
    let o = t.dims[t.dims.length - 1], a = t.dims[t.dims.length - 2];
    if (n.dims[n.dims.length - 1] !== o) throw new Error("Skip must have the same hidden size as input");
    if (n.dims[n.dims.length - 2] !== a) throw new Error("Skip must have the same sequence length as input");
    if (r.dims.length !== 1) throw new Error("Gamma must be 1D");
    if (r.dims[r.dims.length - 1] !== o) throw new Error("Gamma must have the same hidden size as input");
    if (e.length > 3) {
      let s = e[3];
      if (s.dims.length !== 1) throw new Error("Beta must be 1D");
      if (s.dims[s.dims.length - 1] !== o) throw new Error("Beta must have the same hidden size as input");
    }
    if (e.length > 4) {
      let s = e[4];
      if (s.dims.length !== 1) throw new Error("Bias must be 1D");
      if (s.dims[s.dims.length - 1] !== o) throw new Error("Bias must have the same hidden size as input");
    }
  }, og = (e, t, n, r) => {
    let o = t.simplified, a = e[0].dims, s = E.size(a), u = a, d = s, c = a.slice(-1)[0], m = r ? a.slice(0, -1).concat(1) : [], f = !o && e.length > 3, g = e.length > 4, _ = r && n > 1, b = r && n > 2, w = n > 3, x2 = 64, v = he(c), $ = [{ type: 12, data: d }, { type: 12, data: v }, { type: 12, data: c }, { type: 1, data: t.epsilon }], T = (A) => {
      let I = [{ name: "output_size", type: "u32" }, { name: "components", type: "u32" }, { name: "hidden_size", type: "u32" }, { name: "epsilon", type: "f32" }], z2 = [P("x", e[0].dataType, e[0].dims, v), P("skip", e[1].dataType, e[1].dims, v), P("gamma", e[2].dataType, e[2].dims, v)];
      f && z2.push(P("beta", e[3].dataType, e[3].dims, v)), g && z2.push(P("bias", e[4].dataType, e[4].dims, v)), z2.push(N("output", e[0].dataType, u, v)), _ && z2.push(N("mean_output", 1, m)), b && z2.push(N("inv_std_output", 1, m)), w && z2.push(N("input_skip_bias_sum", e[0].dataType, u, v));
      let D = ve(e[0].dataType), R = ve(1, v);
      return `

      ${A.registerUniforms(I).declareVariables(...z2)}
      var<workgroup> sum_shared : array<${R}, ${x2}>;
      var<workgroup> sum_squared_shared : array<${R}, ${x2}>;

      ${A.mainStart([x2, 1, 1])}
        let ix = local_id.x;
        let iy = global_id.x / ${x2};

        let hidden_size_vectorized: u32 = uniforms.hidden_size / uniforms.components;
        var stride = hidden_size_vectorized / ${x2};
        let offset = ix * stride + iy * hidden_size_vectorized;
        let offset1d = stride * ix;
        if (ix == ${x2 - 1}) {
          stride = hidden_size_vectorized - stride * ix;
        }
        for (var i: u32 = 0; i < stride; i++) {
          let skip_value = skip[offset + i];
          let bias_value = ${g ? "bias[offset1d + i]" : D + "(0.0)"};
          let input_value = x[offset + i];
          let value = input_value + skip_value + bias_value;
          ${w ? "input_skip_bias_sum[offset + i] = value;" : ""}
          output[offset + i] = value;
          let f32_value = ${Mt(D, v, "value")};
          sum_shared[ix] += f32_value;
          sum_squared_shared[ix] += f32_value * f32_value;
        }
        workgroupBarrier();

        var reduce_size : u32 = ${x2};
        for (var curr_size = reduce_size >> 1;  curr_size > 0; curr_size = reduce_size >> 1) {
          reduce_size = curr_size + (reduce_size & 1);
          if (ix < curr_size) {
            sum_shared[ix] += sum_shared[ix + reduce_size];
            sum_squared_shared[ix] += sum_squared_shared[ix + reduce_size];
          }
          workgroupBarrier();
        }

        let sum = sum_shared[0];
        let square_sum = sum_squared_shared[0];
        let mean = ${je("sum", v)} / f32(uniforms.hidden_size);
        let inv_std_dev = inverseSqrt(${je("square_sum", v)} / f32(uniforms.hidden_size) ${o ? "" : "- mean * mean"} + uniforms.epsilon);
        ${_ ? "mean_output[global_idx] = mean;" : ""}
        ${b ? "inv_std_output[global_idx] = inv_std_dev;" : ""}

        for (var i: u32 = 0; i < stride; i++) {
          output[offset + i] = (output[offset + i] ${o ? "" : `- ${D}(mean)`}) *
            ${D}(inv_std_dev) * gamma[offset1d + i]
            ${f ? "+ beta[offset1d + i]" : ""};
        }
      }`;
    }, C = [{ dims: u, dataType: e[0].dataType }];
    return n > 1 && C.push({ dims: m, dataType: 1 }), n > 2 && C.push({ dims: m, dataType: 1 }), n > 3 && C.push({ dims: a, dataType: e[0].dataType }), { name: "SkipLayerNormalization", shaderCache: { hint: `${v};${_};${b};${w}`, inputDependencies: e.map((A, I) => "type") }, getShaderSource: T, getRunData: () => ({ outputs: C, dispatchGroup: { x: Math.ceil(d / c) }, programUniforms: $ }) };
  }, Vd = (e, t) => {
    ng(e.inputs);
    let r = [0];
    e.outputCount > 1 && r.push(-3), e.outputCount > 2 && r.push(-3), e.outputCount > 3 && r.push(3), e.compute(og(e.inputs, t, e.outputCount, false), { outputs: r });
  };
});
var ig;
var dn;
var ag;
var Wd;
var sg;
var ug;
var Gd;
var Hd;
var Fd = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ue();
  ig = (e, t) => {
    if (!e || e.length < 1) throw new Error("too few inputs");
    if (t.axes.length !== 0) {
      if (t.axes.length !== t.starts.length || t.axes.length !== t.ends.length) throw new Error("axes, starts and ends must have the same length");
    } else if (t.starts.length !== t.ends.length) throw new Error("starts and ends must have the same length");
    e.slice(1).forEach((n, r) => {
      if (e[r + 1].dataType !== 6 && e[r + 1].dataType !== 7) throw new Error(`Input ${r} must be an array of int32 or int64`);
    });
  }, dn = (e, t) => {
    let n = [];
    if (e.length > t) if (e[t].dataType === 7) e[t].getBigInt64Array().forEach((r) => n.push(Number(r)));
    else if (e[t].dataType === 6) e[t].getInt32Array().forEach((r) => n.push(Number(r)));
    else throw new Error(`Input ${t} must be an array of int32 or int64`);
    return n;
  }, ag = (e, t) => {
    if (e.length > 1) {
      let n = dn(e, 1), r = dn(e, 2), o = dn(e, 3);
      return o.length === 0 && (o = [...Array(e[0].dims.length).keys()]), te({ starts: n, ends: r, axes: o });
    } else return t;
  }, Wd = (e, t, n, r, o) => {
    let a = e;
    return e < 0 && (a += n[r[t]]), o[t] < 0 ? Math.max(0, Math.min(a, n[r[t]] - 1)) : Math.max(0, Math.min(a, n[r[t]]));
  }, sg = (e, t, n) => `fn calculateInputIndices(output_indices: ${t.type.indices}) -> ${e.type.indices} {
          var input_indices: ${e.type.indices};
          var carry = 0u;
          for (var i = ${n.length - 1}; i >= 0; i--) {
            let input_shape_i = ${K("uniforms.input_shape", "i", n.length)};
            let steps_i = ${K("uniforms.steps", "i", n.length)};
            let signs_i = ${K("uniforms.signs", "i", n.length)};
            let starts_i = ${K("uniforms.starts", "i", n.length)};
            var output_index = ${t.indicesGet("output_indices", "i")};
            var input_index = output_index * steps_i + starts_i + carry;
            carry = input_index / input_shape_i;
            input_index = input_index % input_shape_i;
            if (signs_i < 0) {
              input_index = input_shape_i - input_index - 1u + starts_i;
            }
            ${e.indicesSet("input_indices", "i", "input_index")};
          }
          return input_indices;
      }`, ug = (e, t) => {
    let n = e[0].dims, r = E.size(n), o = t.axes.length > 0 ? E.normalizeAxes(t.axes, n.length) : [...Array(n.length).keys()], a = dn(e, 4);
    a.forEach((v) => v !== 0 || (() => {
      throw new Error("step cannot be 0");
    })), a.length === 0 && (a = Array(o.length).fill(1));
    let s = t.starts.map((v, $) => Wd(v, $, n, o, a)), u = t.ends.map((v, $) => Wd(v, $, n, o, a));
    if (o.length !== s.length || o.length !== u.length) throw new Error("start, ends and axes should have the same number of elements");
    if (o.length !== n.length) for (let v = 0; v < n.length; ++v) o.includes(v) || (s.splice(v, 0, 0), u.splice(v, 0, n[v]), a.splice(v, 0, 1));
    let d = a.map((v) => Math.sign(v));
    a.forEach((v, $, T) => {
      if (v < 0) {
        let C = (u[$] - s[$]) / v, A = s[$], I = A + C * a[$];
        s[$] = I, u[$] = A, T[$] = -v;
      }
    });
    let c = n.slice(0);
    o.forEach((v, $) => {
      c[v] = Math.ceil((u[v] - s[v]) / a[v]);
    });
    let m = { dims: c, dataType: e[0].dataType }, f = N("output", e[0].dataType, c.length), g = P("input", e[0].dataType, e[0].dims.length), _ = E.size(c), b = [{ name: "outputSize", type: "u32" }, { name: "starts", type: "u32", length: s.length }, { name: "signs", type: "i32", length: d.length }, { name: "steps", type: "u32", length: a.length }], w = [{ type: 12, data: _ }, { type: 12, data: s }, { type: 6, data: d }, { type: 12, data: a }, ...W(e[0].dims, c)], x2 = (v) => `
      ${v.registerUniforms(b).declareVariables(g, f)}
        ${sg(g, f, n)}
        ${v.mainStart()}
          ${v.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}
          let output_indices = ${f.offsetToIndices("global_idx")};
          let input_indices = calculateInputIndices(output_indices);
          ${f.setByOffset("global_idx", g.getByIndices("input_indices"))}
      }`;
    return { name: "Slice", shaderCache: { hint: `${d.length}_${s.length}_${a.length}`, inputDependencies: ["rank"] }, getShaderSource: x2, getRunData: () => ({ outputs: [m], dispatchGroup: { x: Math.ceil(r / 64) }, programUniforms: w }) };
  }, Gd = (e, t) => {
    ig(e.inputs, t);
    let n = ag(e.inputs, t);
    e.compute(ug(e.inputs, n), { inputs: [0] });
  }, Hd = (e) => {
    let t = e.starts, n = e.ends, r = e.axes;
    return te({ starts: t, ends: n, axes: r });
  };
});
var lg;
var dg;
var qd;
var jd;
var Kd = L(() => {
  "use strict";
  ee();
  ae();
  Se();
  ct();
  ue();
  lg = (e) => {
    if (!e || e.length !== 1) throw new Error("Softmax op requires 1 input.");
  }, dg = (e, t) => {
    let n = e.inputs[0], r = n.dims, o = E.size(r), a = r.length, s = E.normalizeAxis(t.axis, a), u = s < r.length - 1, d, c = [];
    u ? (c = Array.from({ length: a }, (z2, D) => D), c[s] = a - 1, c[a - 1] = s, d = e.compute(Pe(n, c), { inputs: [n], outputs: [-1] })[0]) : d = n;
    let m = d.dims, f = m[a - 1], g = o / f, _ = he(f), b = f / _, w = 64;
    g === 1 && (w = 256);
    let x2 = (z2, D) => D === 4 ? `max(max(${z2}.x, ${z2}.y), max(${z2}.z, ${z2}.w))` : D === 2 ? `max(${z2}.x, ${z2}.y)` : D === 3 ? `max(max(${z2}.x, ${z2}.y), ${z2}.z)` : z2, v = P("x", d.dataType, d.dims, _), $ = N("result", d.dataType, d.dims, _), T = v.type.value, C = ve(d.dataType) === "f32" ? `var threadMax = ${T}(-3.402823e+38f);` : `var threadMax = ${T}(-65504.0h);`, A = (z2) => `
      var<workgroup> rowMaxShared : ${T};
      var<workgroup> rowSumShared : ${T};
      var<workgroup> threadShared : array<${T}, ${w}>;

      fn getValue(row: i32, col: i32, row_stride: i32) -> ${T} {
        let index = row * row_stride + col;
        return x[index];
      }

      fn setValue(row: i32, col: i32, row_stride: i32, value: ${T}) {
        let index = row * row_stride + col;
        result[index] = value;
      }
      ${z2.registerUniform("packedCols", "i32").declareVariables(v, $)}
      ${z2.mainStart(w)}
        let gindex = i32(global_idx);
        let lindex = i32(local_idx);
        const wg = ${w};
        let row = gindex / wg;
        let cols = uniforms.packedCols;
        let row_stride : i32 = uniforms.packedCols;

        // find the rows max
        ${C}
        for (var col = lindex; col < cols; col += wg) {
          let value = getValue(row, col, row_stride);
          threadMax = max(threadMax, value);
        }
        if (lindex < cols) {
          threadShared[lindex] = threadMax;
        }
        workgroupBarrier();

        var reduceSize = min(cols, wg);
        for (var currSize = reduceSize >> 1;  currSize > 0; currSize = reduceSize >> 1) {
          reduceSize = currSize + (reduceSize & 1);
          if (lindex < currSize) {
            threadShared[lindex] = max(threadShared[lindex], threadShared[lindex + reduceSize]);
          }
          workgroupBarrier();
        }
        if (lindex == 0) {
          rowMaxShared = ${T}(${x2("threadShared[0]", _)});
        }
        workgroupBarrier();

        // find the rows sum
        var threadSum = ${T}(0.0);
        for (var col = lindex; col < cols; col += wg) {
          let subExp = exp(getValue(row, col, row_stride) - rowMaxShared);
          threadSum += subExp;
        }
        threadShared[lindex] = threadSum;
        workgroupBarrier();

        for (var currSize = wg >> 1;  currSize > 0; currSize = currSize >> 1) {
          if (lindex < currSize) {
            threadShared[lindex] = threadShared[lindex] + threadShared[lindex + currSize];
          }
          workgroupBarrier();
        }
        if (lindex == 0) {
          rowSumShared = ${T}(${je("threadShared[0]", _)});
        }
        workgroupBarrier();

        // calculate final value for each element in the row
        for (var col = lindex; col < cols; col += wg) {
          var value = exp(getValue(row, col, row_stride) - rowMaxShared) / rowSumShared;
          // max operation protects against NaN since all values should be >=0
          value = max(value, ${T}(0.0));
          setValue(row, col, row_stride, value);
        }
      }`, I = e.compute({ name: "Softmax", shaderCache: { hint: `${_};${w}`, inputDependencies: ["type"] }, getRunData: () => ({ outputs: [{ dims: m, dataType: d.dataType }], dispatchGroup: { x: g }, programUniforms: [{ type: 6, data: b }] }), getShaderSource: A }, { inputs: [d], outputs: [u ? -1 : 0] })[0];
    u && e.compute(Pe(I, c), { inputs: [I] });
  }, qd = (e, t) => {
    lg(e.inputs), dg(e, t);
  }, jd = (e) => te({ axis: e.axis });
});
var Zd;
var cg;
var pg;
var mg;
var Qd;
var Yd = L(() => {
  "use strict";
  ee();
  ae();
  ue();
  Zd = (e) => Array.from(e.getBigInt64Array(), Number), cg = (e) => {
    if (!e || e.length !== 2) throw new Error("Tile requires 2 inputs.");
    if (e[0].dataType !== 1 && e[0].dataType !== 10 && e[0].dataType !== 6 && e[0].dataType !== 12) throw new Error("Tile only support float, float16, int32, and uint32 data types");
    if (e[1].dataType !== 7) throw new Error("Tile `repeats` input should be of int64 data type");
    if (e[1].dims.length !== 1) throw new Error("Tile `repeats` input should be 1-D");
    if (Zd(e[1]).length !== e[0].dims.length) throw new Error("Tile `repeats` input should have same number of elements as rank of input data tensor");
  }, pg = (e, t) => {
    let n = [];
    for (let r = 0; r < e.length; ++r) n.push(e[r] * t[r]);
    return n;
  }, mg = (e, t) => {
    let n = e[0].dims, r = t ?? Zd(e[1]), o = pg(n, r), a = E.size(o), s = e[0].dataType, u = P("input", s, n.length), d = N("output", s, o.length), c = (m) => `
      const inputShape = ${u.indices(...n)};
      ${m.registerUniform("output_size", "u32").declareVariables(u, d)}
      ${m.mainStart()}
      ${m.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
      let output_indices = ${d.offsetToIndices("global_idx")};
      var input_indices: ${u.type.indices};
      for (var i = 0; i < ${n.length}; i++) {
        let input_dim_i = ${u.indicesGet("uniforms.input_shape", "i")};
        let input_dim_value = ${d.indicesGet("output_indices", "i")}  % input_dim_i;

        ${u.indicesSet("input_indices", "i", "input_dim_value")}
      }
      ${d.setByOffset("global_idx", u.getByIndices("input_indices"))}
    }`;
    return { name: "Tile", shaderCache: { hint: `${r}`, inputDependencies: ["rank"] }, getRunData: () => ({ outputs: [{ dims: o, dataType: e[0].dataType }], dispatchGroup: { x: Math.ceil(a / 64) }, programUniforms: [{ type: 12, data: a }, ...W(e[0].dims, o)] }), getShaderSource: c };
  }, Qd = (e) => {
    cg(e.inputs), e.compute(mg(e.inputs), { inputs: [0] });
  };
});
var fg;
var hg;
var Xd;
var Jd = L(() => {
  "use strict";
  ee();
  ae();
  ue();
  fg = (e, t, n, r, o) => {
    let a = N("output_data", o, n.length, 4), s = P("a_data", t[1].dataType, t[1].dims.length, 4), u = P("b_data", t[2].dataType, t[2].dims.length, 4), d = P("c_data", t[0].dataType, t[0].dims.length, 4), c, m = (f, g, _) => `select(${g}, ${f}, ${_})`;
    if (!r) c = a.setByOffset("global_idx", m(s.getByOffset("global_idx"), u.getByOffset("global_idx"), d.getByOffset("global_idx")));
    else {
      let f = (g, _, b = "") => {
        let w = `a_data[index_a${_}][component_a${_}]`, x2 = `b_data[index_b${_}][component_b${_}]`, v = `bool(c_data[index_c${_}] & (0xffu << (component_c${_} * 8)))`;
        return `
            let output_indices${_} = ${a.offsetToIndices(`global_idx * 4u + ${_}u`)};
            let offset_a${_} = ${s.broadcastedIndicesToOffset(`output_indices${_}`, a)};
            let offset_b${_} = ${u.broadcastedIndicesToOffset(`output_indices${_}`, a)};
            let offset_c${_} = ${d.broadcastedIndicesToOffset(`output_indices${_}`, a)};
            let index_a${_} = offset_a${_} / 4u;
            let index_b${_} = offset_b${_} / 4u;
            let index_c${_} = offset_c${_} / 4u;
            let component_a${_} = offset_a${_} % 4u;
            let component_b${_} = offset_b${_} % 4u;
            let component_c${_} = offset_c${_} % 4u;
            ${g}[${_}] = ${b}(${m(w, x2, v)});
          `;
      };
      o === 9 ? c = `
            var data = vec4<u32>(0);
            ${f("data", 0, "u32")}
            ${f("data", 1, "u32")}
            ${f("data", 2, "u32")}
            ${f("data", 3, "u32")}
            output_data[global_idx] = dot(vec4<u32>(0x1, 0x100, 0x10000, 0x1000000), vec4<u32>(data));` : c = `
            ${f("output_data[global_idx]", 0)}
            ${f("output_data[global_idx]", 1)}
            ${f("output_data[global_idx]", 2)}
            ${f("output_data[global_idx]", 3)}
          `;
    }
    return `
        ${e.registerUniform("vec_size", "u32").declareVariables(d, s, u, a)}
        ${e.mainStart()}
        ${e.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.vec_size")}
        ${c}
      }`;
  }, hg = (e) => {
    let t = e[1].dims, n = e[2].dims, r = e[0].dims, o = e[1].dataType, a = !(E.areEqual(t, n) && E.areEqual(n, r)), s = t, u = E.size(t);
    if (a) {
      let c = tt.calcShape(tt.calcShape(t, n, false), r, false);
      if (!c) throw new Error("Can't perform where op on the given tensors");
      s = c, u = E.size(s);
    }
    let d = Math.ceil(u / 4);
    return { name: "Where", shaderCache: { inputDependencies: ["rank", "rank", "rank"] }, getShaderSource: (c) => fg(c, e, s, a, o), getRunData: () => ({ outputs: [{ dims: s, dataType: o }], dispatchGroup: { x: Math.ceil(u / 64 / 4) }, programUniforms: [{ type: 12, data: d }, ...W(r, t, n, s)] }) };
  }, Xd = (e) => {
    e.compute(hg(e.inputs));
  };
});
var ec;
var tc = L(() => {
  "use strict";
  Bs();
  Yr();
  Us();
  Vs();
  Tu();
  Mu();
  Nu();
  tl();
  ul();
  cl();
  fl();
  _l();
  $l();
  Sl();
  Il();
  kl();
  zl();
  Ml();
  Nl();
  Wl();
  Yl();
  ed();
  rd();
  od();
  sd();
  Eo();
  ld();
  Cd();
  Ed();
  Pd();
  Dd();
  Zr();
  Nd();
  Oo();
  Ld();
  Fd();
  Kd();
  Po();
  Yd();
  ct();
  Jr();
  Jd();
  ec = /* @__PURE__ */ new Map([["Abs", [Ls]], ["Acos", [Ws]], ["Acosh", [Gs]], ["Add", [Cu]], ["ArgMax", [Ds, go]], ["ArgMin", [zs, go]], ["Asin", [Hs]], ["Asinh", [Fs]], ["Atan", [qs]], ["Atanh", [js]], ["Attention", [Ms]], ["AveragePool", [yd, gd]], ["BatchNormalization", [Rs]], ["BiasAdd", [Ns]], ["BiasSplitGelu", [Su]], ["Cast", [Zs, Ks]], ["Ceil", [Ys]], ["Clip", [Qs]], ["Concat", [Ru, Uu]], ["Conv", [To, So]], ["ConvTranspose", [sl, il]], ["Cos", [Xs]], ["Cosh", [Js]], ["CumSum", [ll, dl]], ["DepthToSpace", [pl, ml]], ["DequantizeLinear", [Id, Ad]], ["Div", [Iu]], ["Einsum", [yl, bl]], ["Elu", [eu, or]], ["Equal", [Au]], ["Erf", [tu]], ["Exp", [ru]], ["Expand", [vl]], ["FastGelu", [xl]], ["Floor", [nu]], ["FusedConv", [To, So]], ["Gather", [Cl, Tl]], ["GatherElements", [Bl, Dl]], ["GatherBlockQuantized", [Pl, Ol]], ["GatherND", [Al, El]], ["Gelu", [ou]], ["Gemm", [Ul, Rl]], ["GlobalAveragePool", [wd, _d]], ["GlobalMaxPool", [Td, Sd]], ["Greater", [Ou]], ["GreaterOrEqual", [Du]], ["GridSample", [Vl, Ll]], ["GroupQueryAttention", [Ql]], ["HardSigmoid", [pu, cu]], ["InstanceNormalization", [Jl]], ["LayerNormalization", [td]], ["LeakyRelu", [iu, or]], ["Less", [zu]], ["LessOrEqual", [Bu]], ["Log", [vu]], ["MatMul", [nd]], ["MatMulNBits", [id, ad]], ["MaxPool", [$d, xd]], ["Mul", [Eu]], ["MultiHeadAttention", [Fl, Hl]], ["Neg", [su]], ["Not", [au]], ["Pad", [ud]], ["Pow", [ku]], ["QuickGelu", [$u, or]], ["Range", [kd]], ["Reciprocal", [uu]], ["ReduceMin", [Is]], ["ReduceMean", [$s]], ["ReduceMax", [Cs]], ["ReduceSum", [Es]], ["ReduceProd", [As]], ["ReduceL1", [xs]], ["ReduceL2", [Ss]], ["ReduceLogSum", [Ps]], ["ReduceLogSumExp", [Ts]], ["ReduceSumSquare", [ks]], ["Relu", [lu]], ["Resize", [Rd, Ud]], ["RotaryEmbedding", [Kl]], ["ScatterND", [zd, Od]], ["Sigmoid", [du]], ["Sin", [mu]], ["Sinh", [fu]], ["Slice", [Gd, Hd]], ["SkipLayerNormalization", [Vd]], ["Split", [ql, jl]], ["Sqrt", [hu]], ["Softmax", [qd, jd]], ["Sub", [Pu]], ["Tan", [gu]], ["Tanh", [bu]], ["ThresholdedRelu", [wu, or]], ["Tile", [Qd]], ["Transpose", [ls, ds]], ["Where", [Xd]]]);
});
var cn;
var rc = L(() => {
  "use strict";
  Ve();
  et();
  ue();
  cn = class {
    constructor(t) {
      this.backend = t;
      this.repo = /* @__PURE__ */ new Map(), this.attributesBound = false;
    }
    getArtifact(t) {
      return this.repo.get(t);
    }
    setArtifact(t, n) {
      this.repo.set(t, n);
    }
    run(t, n, r, o, a) {
      Ne(t.programInfo.name);
      let s = this.backend.device, u = this.backend.getComputePassEncoder();
      this.backend.writeTimestamp(this.backend.pendingDispatchNumber * 2);
      let d = [];
      for (let m of n) d.push({ binding: d.length, resource: { buffer: m.buffer } });
      for (let m of r) d.push({ binding: d.length, resource: { buffer: m.buffer } });
      a && d.push({ binding: d.length, resource: a });
      let c = s.createBindGroup({ layout: t.computePipeline.getBindGroupLayout(0), entries: d, label: t.programInfo.name });
      if (this.backend.sessionStatus === "capturing") {
        let m = { kernelId: this.backend.currentKernelId, computePipeline: t.computePipeline, bindGroup: c, dispatchGroup: o };
        this.backend.capturedCommandList.get(this.backend.currentSessionId).push(m);
      }
      u.setPipeline(t.computePipeline), u.setBindGroup(0, c), u.dispatchWorkgroups(...o), this.backend.writeTimestamp(this.backend.pendingDispatchNumber * 2 + 1), this.backend.pendingDispatchNumber++, (this.backend.pendingDispatchNumber >= this.backend.maxDispatchNumber || this.backend.queryType === "at-passes") && this.backend.endComputePass(), this.backend.pendingDispatchNumber >= this.backend.maxDispatchNumber && this.backend.flush(), Me(t.programInfo.name);
    }
    dispose() {
    }
    build(t, n) {
      Ne(t.name);
      let r = this.backend.device, o = [];
      [{ feature: "shader-f16", extension: "f16" }, { feature: "subgroups", extension: "subgroups" }].forEach((f) => {
        r.features.has(f.feature) && o.push(`enable ${f.extension};`);
      });
      let s = ss(n, this.backend.device.limits), u = t.getShaderSource(s), d = `${o.join(`
`)}
${s.additionalImplementations}
${u}`, c = r.createShaderModule({ code: d, label: t.name });
      le("verbose", () => `[WebGPU] ${t.name} shader code: ${d}`);
      let m = r.createComputePipeline({ compute: { module: c, entryPoint: "main" }, layout: "auto", label: t.name });
      return Me(t.name), { programInfo: t, computePipeline: m, uniformVariablesInfo: s.variablesInfo };
    }
    normalizeDispatchGroupSize(t) {
      let n = typeof t == "number" ? t : t.x, r = typeof t == "number" ? 1 : t.y || 1, o = typeof t == "number" ? 1 : t.z || 1, a = this.backend.device.limits.maxComputeWorkgroupsPerDimension;
      if (n <= a && r <= a && o <= a) return [n, r, o];
      let s = n * r * o, u = Math.ceil(Math.sqrt(s));
      if (u > a) {
        if (u = Math.ceil(Math.cbrt(s)), u > a) throw new Error("Total dispatch size exceeds WebGPU maximum.");
        return [u, u, u];
      } else return [u, u, 1];
    }
  };
});
var nc = {};
Wt(nc, { WebGpuBackend: () => Do });
var gg;
var yg;
var zo;
var Do;
var oc = L(() => {
  "use strict";
  Ve();
  ee();
  et();
  no();
  is();
  tc();
  rc();
  gg = (e, t) => {
    if (t.length !== e.length) throw new Error(`inputDependencies length ${t.length} is not equal to inputTensors length ${e.length}.`);
    let n = [];
    for (let r = 0; r < e.length; ++r) {
      let o = e[r].dataType;
      switch (t[r]) {
        case "none": {
          n.push("");
          break;
        }
        case "type": {
          n.push(`${o}`);
          break;
        }
        case "rank": {
          let a = e[r].dims.length;
          n.push(`${o};${a}`);
          break;
        }
        case "dims": {
          let a = e[r].dims.join(",");
          n.push(`${o};${a}`);
          break;
        }
        default:
          throw new Error(`unsupported input dependency: ${t[r]}`);
      }
    }
    return n.join("|");
  }, yg = (e, t, n) => {
    let r = e.name;
    return e.shaderCache?.hint && (r += "[" + e.shaderCache.hint + "]"), r += ":" + n + `:${gg(t, e.shaderCache?.inputDependencies ?? new Array(t.length).fill("dims"))}`, r;
  }, zo = class {
    constructor(t) {
      t && (this.architecture = t.architecture, this.vendor = t.vendor);
    }
    isArchitecture(t) {
      return this.architecture === t;
    }
    isVendor(t) {
      return this.vendor === t;
    }
  }, Do = class {
    constructor() {
      this.currentSessionId = null;
      this.currentKernelId = null;
      this.commandEncoder = null;
      this.computePassEncoder = null;
      this.maxDispatchNumber = 16;
      this.pendingDispatchNumber = 0;
      this.pendingKernels = [];
      this.pendingQueries = /* @__PURE__ */ new Map();
      this.sessionStatus = "default";
      this.capturedCommandList = /* @__PURE__ */ new Map();
      this.capturedPendingKernels = /* @__PURE__ */ new Map();
      this.sessionExternalDataMapping = /* @__PURE__ */ new Map();
    }
    get currentKernelCustomData() {
      if (this.currentKernelId === null) throw new Error("currentKernelCustomData(): currentKernelId is null. (should not happen)");
      let t = this.kernelCustomData.get(this.currentKernelId);
      return t || (t = {}, this.kernelCustomData.set(this.currentKernelId, t)), t;
    }
    async initialize(t, n) {
      this.env = t;
      let r = [], o = { requiredLimits: { maxComputeWorkgroupStorageSize: n.limits.maxComputeWorkgroupStorageSize, maxComputeWorkgroupsPerDimension: n.limits.maxComputeWorkgroupsPerDimension, maxStorageBufferBindingSize: n.limits.maxStorageBufferBindingSize, maxBufferSize: n.limits.maxBufferSize, maxComputeInvocationsPerWorkgroup: n.limits.maxComputeInvocationsPerWorkgroup, maxComputeWorkgroupSizeX: n.limits.maxComputeWorkgroupSizeX, maxComputeWorkgroupSizeY: n.limits.maxComputeWorkgroupSizeY, maxComputeWorkgroupSizeZ: n.limits.maxComputeWorkgroupSizeZ }, requiredFeatures: r }, a = (s) => n.features.has(s) && r.push(s) && true;
      a("chromium-experimental-timestamp-query-inside-passes") || a("timestamp-query"), a("shader-f16"), a("subgroups"), this.device = await n.requestDevice(o), this.adapterInfo = new zo(n.info || await n.requestAdapterInfo()), this.gpuDataManager = os(this), this.programManager = new cn(this), this.kernels = /* @__PURE__ */ new Map(), this.kernelPersistentData = /* @__PURE__ */ new Map(), this.kernelCustomData = /* @__PURE__ */ new Map(), Nr(t.logLevel, !!t.debug), this.device.onuncapturederror = (s) => {
        s.error instanceof GPUValidationError && console.error(`An uncaught WebGPU validation error was raised: ${s.error.message}`);
      }, Object.defineProperty(this.env.webgpu, "device", { value: this.device, writable: false, enumerable: true, configurable: false }), Object.defineProperty(this.env.webgpu, "adapter", { value: n, writable: false, enumerable: true, configurable: false }), this.setQueryType();
    }
    dispose() {
      typeof this.querySet < "u" && this.querySet.destroy(), this.gpuDataManager.dispose();
    }
    getCommandEncoder() {
      return this.commandEncoder || (this.commandEncoder = this.device.createCommandEncoder()), this.commandEncoder;
    }
    getComputePassEncoder() {
      if (!this.computePassEncoder) {
        let t = this.getCommandEncoder(), n = {};
        this.queryType === "at-passes" && (n.timestampWrites = { querySet: this.querySet, beginningOfPassWriteIndex: this.pendingDispatchNumber * 2, endOfPassWriteIndex: this.pendingDispatchNumber * 2 + 1 }), this.computePassEncoder = t.beginComputePass(n);
      }
      return this.computePassEncoder;
    }
    endComputePass() {
      this.computePassEncoder && (this.computePassEncoder.end(), this.computePassEncoder = null);
    }
    flush() {
      if (!this.commandEncoder) return;
      Ne(), this.endComputePass();
      let t;
      this.queryType !== "none" && (this.commandEncoder.resolveQuerySet(this.querySet, 0, this.pendingDispatchNumber * 2, this.queryResolveBuffer, 0), t = this.device.createBuffer({ size: this.pendingDispatchNumber * 2 * 8, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }), this.pendingQueries.set(t, this.pendingKernels), this.pendingKernels = [], this.commandEncoder.copyBufferToBuffer(this.queryResolveBuffer, 0, t, 0, this.pendingDispatchNumber * 2 * 8)), this.device.queue.submit([this.commandEncoder.finish()]), this.gpuDataManager.refreshPendingBuffers(), this.commandEncoder = null, this.pendingDispatchNumber = 0, this.queryType !== "none" && t.mapAsync(GPUMapMode.READ).then(() => {
        let n = new BigUint64Array(t.getMappedRange()), r = this.pendingQueries.get(t);
        for (let o = 0; o < n.length / 2; o++) {
          let a = r[o], s = a.kernelId, u = this.kernels.get(s), d = u.kernelType, c = u.kernelName, m = a.programName, f = a.inputTensorViews, g = a.outputTensorViews, _ = n[o * 2], b = n[o * 2 + 1];
          typeof this.queryTimeBase > "u" && (this.queryTimeBase = _);
          let w = Number(_ - this.queryTimeBase), x2 = Number(b - this.queryTimeBase);
          if (!Number.isSafeInteger(w) || !Number.isSafeInteger(x2)) throw new RangeError("incorrect timestamp range");
          if (this.env.webgpu.profiling?.ondata) this.env.webgpu.profiling.ondata({ version: 1, inputsMetadata: f.map((v) => ({ dims: v.dims, dataType: Je(v.dataType) })), outputsMetadata: g.map((v) => ({ dims: v.dims, dataType: Je(v.dataType) })), kernelId: s, kernelType: d, kernelName: c, programName: m, startTime: w, endTime: x2 });
          else {
            let v = "";
            f.forEach((T, C) => {
              v += `input[${C}]: [${T.dims}] | ${Je(T.dataType)}, `;
            });
            let $ = "";
            g.forEach((T, C) => {
              $ += `output[${C}]: [${T.dims}] | ${Je(T.dataType)}, `;
            }), console.log(`[profiling] kernel "${s}|${d}|${c}|${m}" ${v}${$}start time: ${w} ns, execution time: ${x2 - w} ns`);
          }
          $r("GPU", `${m}::${_}::${b}`);
        }
        t.unmap(), this.pendingQueries.delete(t);
      }), Me();
    }
    run(t, n, r, o, a, s) {
      Ne(t.name);
      let u = [];
      for (let T = 0; T < n.length; ++T) {
        let C = n[T].data;
        if (C === 0) continue;
        let A = this.gpuDataManager.get(C);
        if (!A) throw new Error(`no GPU data for input: ${C}`);
        u.push(A);
      }
      let { outputs: d, dispatchGroup: c, programUniforms: m } = t.getRunData(n), f = r.length === 0 ? d.map((T, C) => C) : r;
      if (f.length !== d.length) throw new Error(`Output size ${f.length} must be equal to ${d.length}.`);
      let g = [], _ = [];
      for (let T = 0; T < d.length; ++T) {
        if (!Number.isInteger(f[T]) || f[T] < -3 || f[T] >= s) throw new Error(`Invalid output index: ${f[T]}`);
        if (f[T] === -3) continue;
        let C = f[T] === -1, A = f[T] === -2, I = C || A ? a(d[T].dataType, d[T].dims) : o(f[T], d[T].dataType, d[T].dims);
        if (g.push(I), I.data === 0) continue;
        let z2 = this.gpuDataManager.get(I.data);
        if (!z2) throw new Error(`no GPU data for output: ${I.data}`);
        if (C && this.temporaryData.push(z2), A) {
          let D = this.kernelPersistentData.get(this.currentKernelId);
          D || (D = [], this.kernelPersistentData.set(this.currentKernelId, D)), D.push(z2);
        }
        _.push(z2);
      }
      if (u.length !== n.length || _.length !== g.length) {
        if (_.length === 0) return Me(t.name), g;
        throw new Error(`Program ${t.name} has zero-sized tensor(s) in inputs or outputs. This is not supported now.`);
      }
      let b;
      if (m) {
        let T = 0, C = [];
        m.forEach((D) => {
          let R = typeof D.data == "number" ? [D.data] : D.data;
          if (R.length === 0) return;
          let H = D.type === 10 ? 2 : 4, q, Y;
          D.type === 10 ? (Y = R.length > 4 ? 16 : R.length > 2 ? 8 : R.length * H, q = R.length > 4 ? 16 : H * R.length) : (Y = R.length <= 2 ? R.length * H : 16, q = 16), T = Math.ceil(T / Y) * Y, C.push(T);
          let ne = D.type === 10 ? 8 : 4;
          T += R.length > 4 ? Math.ceil(R.length / ne) * q : R.length * H;
        });
        let A = 16;
        T = Math.ceil(T / A) * A;
        let I = new ArrayBuffer(T);
        m.forEach((D, R) => {
          let H = C[R], q = typeof D.data == "number" ? [D.data] : D.data;
          if (D.type === 6) new Int32Array(I, H, q.length).set(q);
          else if (D.type === 12) new Uint32Array(I, H, q.length).set(q);
          else if (D.type === 10) new Uint16Array(I, H, q.length).set(q);
          else if (D.type === 1) new Float32Array(I, H, q.length).set(q);
          else throw new Error(`Unsupported uniform type: ${Je(D.type)}`);
        });
        let z2 = this.gpuDataManager.create(T, GPUBufferUsage.COPY_DST | GPUBufferUsage.UNIFORM);
        this.device.queue.writeBuffer(z2.buffer, 0, I, 0, T), this.gpuDataManager.release(z2.id), b = { offset: 0, size: T, buffer: z2.buffer };
      }
      let w = this.programManager.normalizeDispatchGroupSize(c), x2 = w[1] === 1 && w[2] === 1, v = yg(t, n, x2), $ = this.programManager.getArtifact(v);
      if ($ || ($ = this.programManager.build(t, w), this.programManager.setArtifact(v, $), le("info", () => `[artifact] key: ${v}, programName: ${t.name}`)), m && $.uniformVariablesInfo) {
        if (m.length !== $.uniformVariablesInfo.length) throw new Error(`Uniform variables count mismatch: expect ${$.uniformVariablesInfo.length}, got ${m.length} in program "${$.programInfo.name}".`);
        for (let T = 0; T < m.length; T++) {
          let C = m[T], A = C.type, I = typeof C.data == "number" ? 1 : C.data.length, [z2, D] = $.uniformVariablesInfo[T];
          if (A !== z2 || I !== D) throw new Error(`Uniform variable ${T} mismatch: expect type ${z2} with size ${D}, got type ${A} with size ${I} in program "${$.programInfo.name}".`);
        }
      }
      if (le("info", () => `[ProgramManager] run "${t.name}" (key=${v}) with ${w[0]}x${w[1]}x${w[2]}`), this.queryType !== "none" || this.sessionStatus === "capturing") {
        let T = { kernelId: this.currentKernelId, programName: $.programInfo.name, inputTensorViews: n, outputTensorViews: g };
        this.pendingKernels.push(T), this.sessionStatus === "capturing" && this.capturedPendingKernels.get(this.currentSessionId).push(T);
      }
      return this.programManager.run($, u, _, w, b), Me(t.name), g;
    }
    upload(t, n) {
      this.gpuDataManager.upload(t, n);
    }
    memcpy(t, n) {
      this.gpuDataManager.memcpy(t, n);
    }
    async download(t, n) {
      await this.gpuDataManager.download(t, n);
    }
    alloc(t) {
      return this.gpuDataManager.create(t).id;
    }
    free(t) {
      return this.gpuDataManager.release(t);
    }
    createKernel(t, n, r, o) {
      let a = ec.get(t);
      if (!a) throw new Error(`kernel not implemented: ${t}`);
      let s = { kernelType: t, kernelName: o, kernelEntry: a[0], attributes: [a[1], r] };
      this.kernels.set(n, s);
    }
    releaseKernel(t) {
      let n = this.kernelPersistentData.get(t);
      if (n) {
        for (let r of n) this.gpuDataManager.release(r.id);
        this.kernelPersistentData.delete(t);
      }
      this.kernelCustomData.delete(t), this.kernels.delete(t);
    }
    computeKernel(t, n, r) {
      let o = this.kernels.get(t);
      if (!o) throw new Error(`kernel not created: ${t}`);
      let a = o.kernelType, s = o.kernelName, u = o.kernelEntry, d = o.attributes;
      if (this.currentKernelId !== null) throw new Error(`kernel "[${a}] ${s}" is not allowed to be called recursively`);
      this.currentKernelId = t, d[0] && (d[1] = d[0](d[1]), d[0] = void 0), le("info", () => `[WebGPU] Start to run kernel "[${a}] ${s}"...`);
      let c = this.env.debug;
      this.temporaryData = [];
      try {
        return c && this.device.pushErrorScope("validation"), u(n, d[1]), 0;
      } catch (m) {
        return r.push(Promise.resolve(`[WebGPU] Kernel "[${a}] ${s}" failed. ${m}`)), 1;
      } finally {
        c && r.push(this.device.popErrorScope().then((m) => m ? `GPU validation error for kernel "[${a}] ${s}": ${m.message}` : null));
        for (let m of this.temporaryData) this.gpuDataManager.release(m.id);
        this.temporaryData = [], this.currentKernelId = null;
      }
    }
    registerBuffer(t, n, r, o) {
      let a = this.sessionExternalDataMapping.get(t);
      a || (a = /* @__PURE__ */ new Map(), this.sessionExternalDataMapping.set(t, a));
      let s = a.get(n), u = this.gpuDataManager.registerExternalBuffer(r, o, s);
      return a.set(n, [u, r]), u;
    }
    unregisterBuffers(t) {
      let n = this.sessionExternalDataMapping.get(t);
      n && (n.forEach((r) => this.gpuDataManager.unregisterExternalBuffer(r[0])), this.sessionExternalDataMapping.delete(t));
    }
    getBuffer(t) {
      let n = this.gpuDataManager.get(t);
      if (!n) throw new Error(`no GPU data for buffer: ${t}`);
      return n.buffer;
    }
    createDownloader(t, n, r) {
      return async () => {
        let o = await lo(this, t, n);
        return Lr(o.buffer, r);
      };
    }
    writeTimestamp(t) {
      this.queryType === "inside-passes" && this.computePassEncoder.writeTimestamp(this.querySet, t);
    }
    setQueryType() {
      this.queryType = "none", (this.env.webgpu.profiling?.mode === "default" || (typeof this.env.trace > "u" ? this.env.wasm.trace : this.env.trace)) && (this.device.features.has("chromium-experimental-timestamp-query-inside-passes") ? this.queryType = "inside-passes" : this.device.features.has("timestamp-query") && (this.queryType = "at-passes"), this.queryType !== "none" && typeof this.querySet > "u" && (this.querySet = this.device.createQuerySet({ type: "timestamp", count: this.maxDispatchNumber * 2 }), this.queryResolveBuffer = this.device.createBuffer({ size: this.maxDispatchNumber * 2 * 8, usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.QUERY_RESOLVE })));
    }
    captureBegin() {
      le("info", "captureBegin"), this.capturedCommandList.get(this.currentSessionId) || this.capturedCommandList.set(this.currentSessionId, []), this.capturedPendingKernels.get(this.currentSessionId) || this.capturedPendingKernels.set(this.currentSessionId, []), this.flush(), this.sessionStatus = "capturing";
    }
    captureEnd() {
      le("info", "captureEnd"), this.flush(), this.sessionStatus = "default";
    }
    replay() {
      le("info", "replay"), this.sessionStatus = "replaying";
      let t = this.capturedCommandList.get(this.currentSessionId), n = this.capturedPendingKernels.get(this.currentSessionId), r = t.length;
      this.pendingKernels = [];
      for (let o = 0; o < r; o++) {
        let a = this.getComputePassEncoder(), s = t[o];
        this.writeTimestamp(this.pendingDispatchNumber * 2), a.setPipeline(s.computePipeline), a.setBindGroup(0, s.bindGroup), a.dispatchWorkgroups(...s.dispatchGroup), this.writeTimestamp(this.pendingDispatchNumber * 2 + 1), this.pendingDispatchNumber++, this.queryType !== "none" && this.pendingKernels.push(n[o]), (this.pendingDispatchNumber >= this.maxDispatchNumber || this.queryType === "at-passes") && this.endComputePass(), this.pendingDispatchNumber >= this.maxDispatchNumber && this.flush();
      }
      this.flush(), this.sessionStatus = "default";
    }
    onCreateSession() {
      this.gpuDataManager.onCreateSession();
    }
    onReleaseSession(t) {
      this.unregisterBuffers(t), this.capturedCommandList.has(t) && this.capturedCommandList.delete(t), this.capturedPendingKernels.has(t) && this.capturedPendingKernels.delete(t), this.gpuDataManager.onReleaseSession(t);
    }
    onRunStart(t) {
      this.currentSessionId = t, this.setQueryType();
    }
  };
});
var ic = {};
Wt(ic, { init: () => bg });
var ur;
var Bo;
var bg;
var ac = L(() => {
  "use strict";
  ee();
  et();
  ae();
  es();
  ur = class e {
    constructor(t, n, r, o) {
      this.module = t;
      this.dataType = n;
      this.data = r;
      this.dims = o;
    }
    getFloat32Array() {
      if (this.dataType !== 1) throw new Error("Invalid data type");
      let t = E.size(this.dims);
      return t === 0 ? new Float32Array() : new Float32Array(this.module.HEAP8.buffer, this.data, t);
    }
    getBigInt64Array() {
      if (this.dataType !== 7) throw new Error("Invalid data type");
      let t = E.size(this.dims);
      return t === 0 ? new BigInt64Array() : new BigInt64Array(this.module.HEAP8.buffer, this.data, t);
    }
    getInt32Array() {
      if (this.dataType !== 6) throw new Error("Invalid data type");
      let t = E.size(this.dims);
      return t === 0 ? new Int32Array() : new Int32Array(this.module.HEAP8.buffer, this.data, t);
    }
    getUint16Array() {
      if (this.dataType !== 10 && this.dataType !== 4) throw new Error("Invalid data type");
      let t = E.size(this.dims);
      return t === 0 ? new Uint16Array() : new Uint16Array(this.module.HEAP8.buffer, this.data, t);
    }
    reshape(t) {
      if (E.size(t) !== E.size(this.dims)) throw new Error("Invalid new shape");
      return new e(this.module, this.dataType, this.data, t);
    }
  }, Bo = class {
    constructor(t, n, r) {
      this.module = t;
      this.backend = n;
      this.customDataOffset = 0;
      this.customDataSize = 0;
      this.adapterInfo = n.adapterInfo;
      let o = t.PTR_SIZE, a = r / t.PTR_SIZE, s = o === 4 ? "i32" : "i64";
      this.opKernelContext = Number(t.getValue(o * a++, s));
      let u = Number(t.getValue(o * a++, s));
      this.outputCount = Number(t.getValue(o * a++, s)), this.customDataOffset = Number(t.getValue(o * a++, "*")), this.customDataSize = Number(t.getValue(o * a++, s));
      let d = [];
      for (let c = 0; c < u; c++) {
        let m = Number(t.getValue(o * a++, s)), f = Number(t.getValue(o * a++, "*")), g = Number(t.getValue(o * a++, s)), _ = [];
        for (let b = 0; b < g; b++) _.push(Number(t.getValue(o * a++, s)));
        d.push(new ur(t, m, f, _));
      }
      this.inputs = d;
    }
    get kernelCustomData() {
      return this.backend.currentKernelCustomData;
    }
    get customDataBuffer() {
      return this.module.HEAPU8.subarray(this.customDataOffset, this.customDataOffset + this.customDataSize);
    }
    compute(t, n) {
      let r = n?.inputs?.map((u) => typeof u == "number" ? this.inputs[u] : u) ?? this.inputs, o = n?.outputs ?? [], a = (u, d, c) => new ur(this.module, d, this.output(u, c), c), s = (u, d) => {
        let c = St(u, d);
        if (!c) throw new Error(`Unsupported data type: ${u}`);
        let m = c > 0 ? this.backend.gpuDataManager.create(c).id : 0;
        return new ur(this.module, u, m, d);
      };
      return this.backend.run(t, r, o, a, s, this.outputCount);
    }
    output(t, n) {
      let r = this.module.stackSave();
      try {
        let o = this.module.PTR_SIZE, a = o === 4 ? "i32" : "i64", s = this.module.stackAlloc((1 + n.length) * o);
        this.module.setValue(s, n.length, a);
        for (let u = 0; u < n.length; u++) this.module.setValue(s + o * (u + 1), n[u], a);
        return this.module._JsepOutput(this.opKernelContext, t, s);
      } catch (o) {
        throw new Error(`Failed to generate kernel's output[${t}] with dims [${n}]. If you are running with pre-allocated output, please make sure the output type/dims are correct. Error: ${o}`);
      } finally {
        this.module.stackRestore(r);
      }
    }
  }, bg = async (e, t, n, r) => {
    let o = t.jsepInit;
    if (!o) throw new Error("Failed to initialize JSEP. The WebAssembly module is not built with JSEP support.");
    if (e === "webgpu") {
      let a = (oc(), Xt(nc)).WebGpuBackend, s = new a();
      await s.initialize(n, r), o("webgpu", [s, (u) => s.alloc(Number(u)), (u) => s.free(u), (u, d, c, m = false) => {
        if (m) le("verbose", () => `[WebGPU] jsepCopyGpuToGpu: src=${Number(u)}, dst=${Number(d)}, size=${Number(c)}`), s.memcpy(Number(u), Number(d));
        else {
          le("verbose", () => `[WebGPU] jsepCopyCpuToGpu: dataOffset=${Number(u)}, gpuDataId=${Number(d)}, size=${Number(c)}`);
          let f = t.HEAPU8.subarray(Number(u >>> 0), Number(u >>> 0) + Number(c));
          s.upload(Number(d), f);
        }
      }, async (u, d, c) => {
        le("verbose", () => `[WebGPU] jsepCopyGpuToCpu: gpuDataId=${u}, dataOffset=${d}, size=${c}`), await s.download(Number(u), () => t.HEAPU8.subarray(Number(d) >>> 0, Number(d + c) >>> 0));
      }, (u, d, c) => s.createKernel(u, Number(d), c, t.UTF8ToString(t._JsepGetNodeName(Number(d)))), (u) => s.releaseKernel(u), (u, d, c, m) => {
        le("verbose", () => `[WebGPU] jsepRun: sessionHandle=${c}, kernel=${u}, contextDataOffset=${d}`);
        let f = new Bo(t, s, Number(d));
        return s.computeKernel(Number(u), f, m);
      }, () => s.captureBegin(), () => s.captureEnd(), () => s.replay()]);
    } else {
      let a = new Fr(n);
      o("webnn", [a, () => a.reserveTensorId(), (s) => a.releaseTensorId(s), async (s, u, d, c, m) => a.ensureTensor(s, u, d, c, m), (s, u) => {
        a.uploadTensor(s, u);
      }, async (s, u) => a.downloadTensor(s, u), (s, u) => a.registerMLContext(s, u), !!n.trace]);
    }
  };
});
var _g;
var Ir;
var Ar;
var Rt;
var wg;
var sc;
var er;
var Er;
var kr;
var uc;
var Pr;
var Or;
var zr;
var Zn = L(() => {
  "use strict";
  Ve();
  La();
  Ga();
  ee();
  $t();
  Br();
  to();
  _g = (e, t) => {
    _e()._OrtInit(e, t) !== 0 && ye("Can't initialize onnxruntime.");
  }, Ir = async (e) => {
    _g(e.wasm.numThreads, rr(e.logLevel));
  }, Ar = async (e, t) => {
    _e().asyncInit?.();
    let n = e.webgpu.adapter;
    if (t === "webgpu") {
      if (typeof navigator > "u" || !navigator.gpu) throw new Error("WebGPU is not supported in current environment");
      if (n) {
        if (typeof n.limits != "object" || typeof n.features != "object" || typeof n.requestDevice != "function") throw new Error("Invalid GPU adapter set in `env.webgpu.adapter`. It must be a GPUAdapter object.");
      } else {
        let r = e.webgpu.powerPreference;
        if (r !== void 0 && r !== "low-power" && r !== "high-performance") throw new Error(`Invalid powerPreference setting: "${r}"`);
        let o = e.webgpu.forceFallbackAdapter;
        if (o !== void 0 && typeof o != "boolean") throw new Error(`Invalid forceFallbackAdapter setting: "${o}"`);
        if (n = await navigator.gpu.requestAdapter({ powerPreference: r, forceFallbackAdapter: o }), !n) throw new Error('Failed to get GPU adapter. You may need to enable flag "--enable-unsafe-webgpu" if you are using Chrome.');
      }
    }
    if (t === "webnn" && (typeof navigator > "u" || !navigator.ml)) throw new Error("WebNN is not supported in current environment");
    {
      let r = (ac(), Xt(ic)).init;
      t === "webgpu" && await r("webgpu", _e(), e, n), t === "webnn" && await r("webnn", _e(), e);
    }
  }, Rt = /* @__PURE__ */ new Map(), wg = (e) => {
    let t = _e(), n = t.stackSave();
    try {
      let r = t.PTR_SIZE, o = t.stackAlloc(2 * r);
      t._OrtGetInputOutputCount(e, o, o + r) !== 0 && ye("Can't get session input/output count.");
      let s = r === 4 ? "i32" : "i64";
      return [Number(t.getValue(o, s)), Number(t.getValue(o + r, s))];
    } finally {
      t.stackRestore(n);
    }
  }, sc = (e, t) => {
    let n = _e(), r = n.stackSave(), o = 0;
    try {
      let a = n.PTR_SIZE, s = n.stackAlloc(2 * a);
      n._OrtGetInputOutputMetadata(e, t, s, s + a) !== 0 && ye("Can't get session input/output metadata.");
      let d = Number(n.getValue(s, "*"));
      o = Number(n.getValue(s + a, "*"));
      let c = n.HEAP32[o / 4];
      if (c === 0) return [d, 0];
      let m = n.HEAPU32[o / 4 + 1], f = [];
      for (let g = 0; g < m; g++) {
        let _ = Number(n.getValue(o + 8 + g * a, "*"));
        f.push(_ !== 0 ? n.UTF8ToString(_) : Number(n.getValue(o + 8 + (g + m) * a, "*")));
      }
      return [d, c, f];
    } finally {
      n.stackRestore(r), o !== 0 && n._OrtFree(o);
    }
  }, er = (e) => {
    let t = _e(), n = t._malloc(e.byteLength);
    if (n === 0) throw new Error(`Can't create a session. failed to allocate a buffer of size ${e.byteLength}.`);
    return t.HEAPU8.set(e, n), [n, e.byteLength];
  }, Er = async (e, t) => {
    let n, r, o = _e();
    Array.isArray(e) ? [n, r] = e : e.buffer === o.HEAPU8.buffer ? [n, r] = [e.byteOffset, e.byteLength] : [n, r] = er(e);
    let a = 0, s = 0, u = 0, d = [], c = [], m = [];
    try {
      if ([s, d] = await Wa(t), t?.externalData && o.mountExternalData) {
        let C = [];
        for (let A of t.externalData) {
          let I = typeof A == "string" ? A : A.path;
          C.push(nr(typeof A == "string" ? A : A.data).then((z2) => {
            o.mountExternalData(I, z2);
          }));
        }
        await Promise.all(C);
      }
      for (let C of t?.executionProviders ?? []) if ((typeof C == "string" ? C : C.name) === "webnn") {
        if (o.shouldTransferToMLTensor = false, typeof C != "string") {
          let I = C, z2 = I?.context, D = I?.gpuDevice, R = I?.deviceType, H = I?.powerPreference;
          z2 ? o.currentContext = z2 : D ? o.currentContext = await o.webnnCreateMLContext(D) : o.currentContext = await o.webnnCreateMLContext({ deviceType: R, powerPreference: H });
        } else o.currentContext = await o.webnnCreateMLContext();
        break;
      }
      a = await o._OrtCreateSession(n, r, s), o.webgpuOnCreateSession?.(a), a === 0 && ye("Can't create a session."), o.jsepOnCreateSession?.(), o.currentContext && (o.webnnRegisterMLContext(a, o.currentContext), o.currentContext = void 0, o.shouldTransferToMLTensor = true);
      let [f, g] = wg(a), _ = !!t?.enableGraphCapture, b = [], w = [], x2 = [], v = [], $ = [];
      for (let C = 0; C < f; C++) {
        let [A, I, z2] = sc(a, C);
        A === 0 && ye("Can't get an input name."), c.push(A);
        let D = o.UTF8ToString(A);
        b.push(D), x2.push(I === 0 ? { name: D, isTensor: false } : { name: D, isTensor: true, type: Je(I), shape: z2 });
      }
      for (let C = 0; C < g; C++) {
        let [A, I, z2] = sc(a, C + f);
        A === 0 && ye("Can't get an output name."), m.push(A);
        let D = o.UTF8ToString(A);
        w.push(D), v.push(I === 0 ? { name: D, isTensor: false } : { name: D, isTensor: true, type: Je(I), shape: z2 });
        {
          if (_ && t?.preferredOutputLocation === void 0) {
            $.push("gpu-buffer");
            continue;
          }
          let R = typeof t?.preferredOutputLocation == "string" ? t.preferredOutputLocation : t?.preferredOutputLocation?.[D] ?? "cpu", H = o.webnnIsGraphOutput;
          if (R === "cpu" && H && H(a, D)) {
            $.push("ml-tensor-cpu-output");
            continue;
          }
          if (R !== "cpu" && R !== "cpu-pinned" && R !== "gpu-buffer" && R !== "ml-tensor") throw new Error(`Not supported preferred output location: ${R}.`);
          if (_ && R !== "gpu-buffer") throw new Error(`Not supported preferred output location: ${R}. Only 'gpu-buffer' location is supported when enableGraphCapture is true.`);
          $.push(R);
        }
      }
      let T = null;
      return $.some((C) => C === "gpu-buffer" || C === "ml-tensor" || C === "ml-tensor-cpu-output") && (u = o._OrtCreateBinding(a), u === 0 && ye("Can't create IO binding."), T = { handle: u, outputPreferredLocations: $, outputPreferredLocationsEncoded: $.map((C) => C === "ml-tensor-cpu-output" ? "ml-tensor" : C).map((C) => eo(C)) }), Rt.set(a, [a, c, m, T, _, false]), [a, b, w, x2, v];
    } catch (f) {
      throw c.forEach((g) => o._OrtFree(g)), m.forEach((g) => o._OrtFree(g)), u !== 0 && o._OrtReleaseBinding(u) !== 0 && ye("Can't release IO binding."), a !== 0 && o._OrtReleaseSession(a) !== 0 && ye("Can't release session."), f;
    } finally {
      o._free(n), s !== 0 && o._OrtReleaseSessionOptions(s) !== 0 && ye("Can't release session options."), d.forEach((f) => o._free(f)), o.unmountExternalData?.();
    }
  }, kr = (e) => {
    let t = _e(), n = Rt.get(e);
    if (!n) throw new Error(`cannot release session. invalid session id: ${e}`);
    let [r, o, a, s, u] = n;
    s && (u && t._OrtClearBoundOutputs(s.handle) !== 0 && ye("Can't clear bound outputs."), t._OrtReleaseBinding(s.handle) !== 0 && ye("Can't release IO binding.")), t.jsepOnReleaseSession?.(e), t.webnnOnReleaseSession?.(e), t.webgpuOnReleaseSession?.(e), o.forEach((d) => t._OrtFree(d)), a.forEach((d) => t._OrtFree(d)), t._OrtReleaseSession(r) !== 0 && ye("Can't release session."), Rt.delete(e);
  }, uc = async (e, t, n, r, o, a, s = false) => {
    if (!e) {
      t.push(0);
      return;
    }
    let u = _e(), d = u.PTR_SIZE, c = e[0], m = e[1], f = e[3], g = f, _, b;
    if (c === "string" && (f === "gpu-buffer" || f === "ml-tensor")) throw new Error("String tensor is not supported on GPU.");
    if (s && f !== "gpu-buffer") throw new Error(`External buffer must be provided for input/output index ${a} when enableGraphCapture is true.`);
    if (f === "gpu-buffer") {
      let v = e[2].gpuBuffer;
      b = St(xt(c), m);
      {
        let $ = u.jsepRegisterBuffer;
        if (!$) throw new Error('Tensor location "gpu-buffer" is not supported without using WebGPU.');
        _ = $(r, a, v, b);
      }
    } else if (f === "ml-tensor") {
      let v = e[2].mlTensor;
      b = St(xt(c), m);
      let $ = u.webnnRegisterMLTensor;
      if (!$) throw new Error('Tensor location "ml-tensor" is not supported without using WebNN.');
      _ = $(r, v, xt(c), m);
    } else {
      let v = e[2];
      if (Array.isArray(v)) {
        b = d * v.length, _ = u._malloc(b), n.push(_);
        for (let $ = 0; $ < v.length; $++) {
          if (typeof v[$] != "string") throw new TypeError(`tensor data at index ${$} is not a string`);
          u.setValue(_ + $ * d, We(v[$], n), "*");
        }
      } else {
        let $ = u.webnnIsGraphInput, T = u.webnnIsGraphOutput;
        if (c !== "string" && $ && T) {
          let C = u.UTF8ToString(o);
          if ($(r, C) || T(r, C)) {
            let A = xt(c);
            b = St(A, m), g = "ml-tensor";
            let I = u.webnnCreateTemporaryTensor, z2 = u.webnnUploadTensor;
            if (!I || !z2) throw new Error('Tensor location "ml-tensor" is not supported without using WebNN.');
            let D = await I(r, A, m);
            z2(D, new Uint8Array(v.buffer, v.byteOffset, v.byteLength)), _ = D;
          } else b = v.byteLength, _ = u._malloc(b), n.push(_), u.HEAPU8.set(new Uint8Array(v.buffer, v.byteOffset, b), _);
        } else b = v.byteLength, _ = u._malloc(b), n.push(_), u.HEAPU8.set(new Uint8Array(v.buffer, v.byteOffset, b), _);
      }
    }
    let w = u.stackSave(), x2 = u.stackAlloc(4 * m.length);
    try {
      m.forEach(($, T) => u.setValue(x2 + T * d, $, d === 4 ? "i32" : "i64"));
      let v = u._OrtCreateTensor(xt(c), _, b, x2, m.length, eo(g));
      v === 0 && ye(`Can't create tensor for input/output. session=${r}, index=${a}.`), t.push(v);
    } finally {
      u.stackRestore(w);
    }
  }, Pr = async (e, t, n, r, o, a) => {
    let s = _e(), u = s.PTR_SIZE, d = Rt.get(e);
    if (!d) throw new Error(`cannot run inference. invalid session id: ${e}`);
    let c = d[0], m = d[1], f = d[2], g = d[3], _ = d[4], b = d[5], w = t.length, x2 = r.length, v = 0, $ = [], T = [], C = [], A = [], I = s.stackSave(), z2 = s.stackAlloc(w * u), D = s.stackAlloc(w * u), R = s.stackAlloc(x2 * u), H = s.stackAlloc(x2 * u);
    try {
      [v, $] = Va(a), wt("wasm prepareInputOutputTensor");
      for (let F2 = 0; F2 < w; F2++) await uc(n[F2], T, A, e, m[t[F2]], t[F2], _);
      for (let F2 = 0; F2 < x2; F2++) await uc(o[F2], C, A, e, f[r[F2]], w + r[F2], _);
      vt("wasm prepareInputOutputTensor");
      for (let F2 = 0; F2 < w; F2++) s.setValue(z2 + F2 * u, T[F2], "*"), s.setValue(D + F2 * u, m[t[F2]], "*");
      for (let F2 = 0; F2 < x2; F2++) s.setValue(R + F2 * u, C[F2], "*"), s.setValue(H + F2 * u, f[r[F2]], "*");
      if (g && !b) {
        let { handle: F2, outputPreferredLocations: me, outputPreferredLocationsEncoded: oe2 } = g;
        if (m.length !== w) throw new Error(`input count from feeds (${w}) is expected to be always equal to model's input count (${m.length}).`);
        wt("wasm bindInputsOutputs");
        for (let j2 = 0; j2 < w; j2++) {
          let ie = t[j2];
          await s._OrtBindInput(F2, m[ie], T[j2]) !== 0 && ye(`Can't bind input[${j2}] for session=${e}.`);
        }
        for (let j2 = 0; j2 < x2; j2++) {
          let ie = r[j2];
          o[j2]?.[3] ? s._OrtBindOutput(F2, f[ie], C[j2], 0) !== 0 && ye(`Can't bind pre-allocated output[${j2}] for session=${e}.`) : s._OrtBindOutput(F2, f[ie], 0, oe2[ie]) !== 0 && ye(`Can't bind output[${j2}] to ${me[j2]} for session=${e}.`);
        }
        vt("wasm bindInputsOutputs"), Rt.set(e, [c, m, f, g, _, true]);
      }
      s.jsepOnRunStart?.(c), s.webnnOnRunStart?.(c);
      let q;
      g ? q = await s._OrtRunWithBinding(c, g.handle, x2, R, v) : q = await s._OrtRun(c, D, z2, w, H, x2, R, v), q !== 0 && ye("failed to call OrtRun().");
      let Y = [], ne = [];
      wt("wasm ProcessOutputTensor");
      for (let F2 = 0; F2 < x2; F2++) {
        let me = Number(s.getValue(R + F2 * u, "*"));
        if (me === C[F2]) {
          Y.push(o[F2]);
          continue;
        }
        let oe2 = s.stackSave(), j2 = s.stackAlloc(4 * u), ie = false, Z, ce = 0;
        try {
          s._OrtGetTensorData(me, j2, j2 + u, j2 + 2 * u, j2 + 3 * u) !== 0 && ye(`Can't access output tensor data on index ${F2}.`);
          let pe2 = u === 4 ? "i32" : "i64", J = Number(s.getValue(j2, pe2));
          ce = s.getValue(j2 + u, "*");
          let V = s.getValue(j2 + u * 2, "*"), O = Number(s.getValue(j2 + u * 3, pe2)), X = [];
          for (let xe2 = 0; xe2 < O; xe2++) X.push(Number(s.getValue(V + xe2 * u, pe2)));
          s._OrtFree(V) !== 0 && ye("Can't free memory for tensor dims.");
          let ze2 = X.reduce((xe2, fe) => xe2 * fe, 1);
          Z = Je(J);
          let Oe = g?.outputPreferredLocations[r[F2]];
          if (Z === "string") {
            if (Oe === "gpu-buffer" || Oe === "ml-tensor") throw new Error("String tensor is not supported on GPU.");
            let xe2 = [];
            for (let fe = 0; fe < ze2; fe++) {
              let Fe = s.getValue(ce + fe * u, "*"), mt2 = s.getValue(ce + (fe + 1) * u, "*"), ft2 = fe === ze2 - 1 ? void 0 : mt2 - Fe;
              xe2.push(s.UTF8ToString(Fe, ft2));
            }
            Y.push([Z, X, xe2, "cpu"]);
          } else if (Oe === "gpu-buffer" && ze2 > 0) {
            let xe2 = s.jsepGetBuffer;
            if (!xe2) throw new Error('preferredLocation "gpu-buffer" is not supported without using WebGPU.');
            let fe = xe2(ce), Fe = St(J, ze2);
            if (Fe === void 0 || !Rr(Z)) throw new Error(`Unsupported data type: ${Z}`);
            ie = true, Y.push([Z, X, { gpuBuffer: fe, download: s.jsepCreateDownloader(fe, Fe, Z), dispose: () => {
              s._OrtReleaseTensor(me) !== 0 && ye("Can't release tensor.");
            } }, "gpu-buffer"]);
          } else if (Oe === "ml-tensor" && ze2 > 0) {
            let xe2 = s.webnnEnsureTensor, fe = s.webnnIsGraphInputOutputTypeSupported;
            if (!xe2 || !fe) throw new Error('preferredLocation "ml-tensor" is not supported without using WebNN.');
            if (St(J, ze2) === void 0 || !Ur(Z)) throw new Error(`Unsupported data type: ${Z}`);
            if (!fe(e, Z, false)) throw new Error(`preferredLocation "ml-tensor" for ${Z} output is not supported by current WebNN Context.`);
            let mt2 = await xe2(e, ce, J, X, false);
            ie = true, Y.push([Z, X, { mlTensor: mt2, download: s.webnnCreateMLTensorDownloader(ce, Z), dispose: () => {
              s.webnnReleaseTensorId(ce), s._OrtReleaseTensor(me);
            } }, "ml-tensor"]);
          } else if (Oe === "ml-tensor-cpu-output" && ze2 > 0) {
            let xe2 = s.webnnCreateMLTensorDownloader(ce, Z)(), fe = Y.length;
            ie = true, ne.push((async () => {
              let Fe = [fe, await xe2];
              return s.webnnReleaseTensorId(ce), s._OrtReleaseTensor(me), Fe;
            })()), Y.push([Z, X, [], "cpu"]);
          } else {
            let xe2 = Gt(Z), fe = new xe2(ze2);
            new Uint8Array(fe.buffer, fe.byteOffset, fe.byteLength).set(s.HEAPU8.subarray(ce, ce + fe.byteLength)), Y.push([Z, X, fe, "cpu"]);
          }
        } finally {
          s.stackRestore(oe2), Z === "string" && ce && s._free(ce), ie || s._OrtReleaseTensor(me);
        }
      }
      g && !_ && (s._OrtClearBoundOutputs(g.handle) !== 0 && ye("Can't clear bound outputs."), Rt.set(e, [c, m, f, g, _, false]));
      for (let [F2, me] of await Promise.all(ne)) Y[F2][2] = me;
      return vt("wasm ProcessOutputTensor"), Y;
    } finally {
      s.webnnOnRunEnd?.(c), s.stackRestore(I), T.forEach((q) => s._OrtReleaseTensor(q)), C.forEach((q) => s._OrtReleaseTensor(q)), A.forEach((q) => s._free(q)), v !== 0 && s._OrtReleaseRunOptions(v), $.forEach((q) => s._free(q));
    }
  }, Or = (e) => {
    let t = _e(), n = Rt.get(e);
    if (!n) throw new Error("invalid session id");
    let r = n[0], o = t._OrtEndProfiling(r);
    o === 0 && ye("Can't get an profile file name."), t._OrtFree(o);
  }, zr = (e) => {
    let t = [];
    for (let n of e) {
      let r = n[2];
      !Array.isArray(r) && "buffer" in r && t.push(r.buffer);
    }
    return t;
  };
});
var Ut;
var He;
var lr;
var mn;
var fn;
var pn;
var Mo;
var Ro;
var jt;
var Kt;
var $g;
var lc;
var dc;
var cc;
var pc;
var mc;
var fc;
var hc;
var Uo = L(() => {
  "use strict";
  Ve();
  Zn();
  $t();
  Tr();
  Ut = () => !!we.wasm.proxy && typeof document < "u", lr = false, mn = false, fn = false, Ro = /* @__PURE__ */ new Map(), jt = (e, t) => {
    let n = Ro.get(e);
    n ? n.push(t) : Ro.set(e, [t]);
  }, Kt = () => {
    if (lr || !mn || fn || !He) throw new Error("worker not ready");
  }, $g = (e) => {
    switch (e.data.type) {
      case "init-wasm":
        lr = false, e.data.err ? (fn = true, Mo[1](e.data.err)) : (mn = true, Mo[0]()), pn && (URL.revokeObjectURL(pn), pn = void 0);
        break;
      case "init-ep":
      case "copy-from":
      case "create":
      case "release":
      case "run":
      case "end-profiling": {
        let t = Ro.get(e.data.type);
        e.data.err ? t.shift()[1](e.data.err) : t.shift()[0](e.data.out);
        break;
      }
      default:
    }
  }, lc = async () => {
    if (!mn) {
      if (lr) throw new Error("multiple calls to 'initWasm()' detected.");
      if (fn) throw new Error("previous call to 'initWasm()' failed.");
      if (lr = true, Ut()) return new Promise((e, t) => {
        He?.terminate(), Ra().then(([n, r]) => {
          try {
            He = r, He.onerror = (a) => t(a), He.onmessage = $g, Mo = [e, t];
            let o = { type: "init-wasm", in: we };
            !o.in.wasm.wasmPaths && (n || Yn) && (o.in.wasm.wasmPaths = { wasm: new URL("ort-wasm-simd-threaded.jsep.wasm", import.meta.url).href }), He.postMessage(o), pn = n;
          } catch (o) {
            t(o);
          }
        }, t);
      });
      try {
        await Cr(we.wasm), await Ir(we), mn = true;
      } catch (e) {
        throw fn = true, e;
      } finally {
        lr = false;
      }
    }
  }, dc = async (e) => {
    if (Ut()) return Kt(), new Promise((t, n) => {
      jt("init-ep", [t, n]);
      let r = { type: "init-ep", in: { epName: e, env: we } };
      He.postMessage(r);
    });
    await Ar(we, e);
  }, cc = async (e) => Ut() ? (Kt(), new Promise((t, n) => {
    jt("copy-from", [t, n]);
    let r = { type: "copy-from", in: { buffer: e } };
    He.postMessage(r, [e.buffer]);
  })) : er(e), pc = async (e, t) => {
    if (Ut()) {
      if (t?.preferredOutputLocation) throw new Error('session option "preferredOutputLocation" is not supported for proxy.');
      return Kt(), new Promise((n, r) => {
        jt("create", [n, r]);
        let o = { type: "create", in: { model: e, options: { ...t } } }, a = [];
        e instanceof Uint8Array && a.push(e.buffer), He.postMessage(o, a);
      });
    } else return Er(e, t);
  }, mc = async (e) => {
    if (Ut()) return Kt(), new Promise((t, n) => {
      jt("release", [t, n]);
      let r = { type: "release", in: e };
      He.postMessage(r);
    });
    kr(e);
  }, fc = async (e, t, n, r, o, a) => {
    if (Ut()) {
      if (n.some((s) => s[3] !== "cpu")) throw new Error("input tensor on GPU is not supported for proxy.");
      if (o.some((s) => s)) throw new Error("pre-allocated output tensor is not supported for proxy.");
      return Kt(), new Promise((s, u) => {
        jt("run", [s, u]);
        let d = n, c = { type: "run", in: { sessionId: e, inputIndices: t, inputs: d, outputIndices: r, options: a } };
        He.postMessage(c, zr(d));
      });
    } else return Pr(e, t, n, r, o, a);
  }, hc = async (e) => {
    if (Ut()) return Kt(), new Promise((t, n) => {
      jt("end-profiling", [t, n]);
      let r = { type: "end-profiling", in: e };
      He.postMessage(r);
    });
    Or(e);
  };
});
var gc;
var xg;
var hn;
var yc = L(() => {
  "use strict";
  Ve();
  Uo();
  ee();
  Sr();
  to();
  gc = (e, t) => {
    switch (e.location) {
      case "cpu":
        return [e.type, e.dims, e.data, "cpu"];
      case "gpu-buffer":
        return [e.type, e.dims, { gpuBuffer: e.gpuBuffer }, "gpu-buffer"];
      case "ml-tensor":
        return [e.type, e.dims, { mlTensor: e.mlTensor }, "ml-tensor"];
      default:
        throw new Error(`invalid data location: ${e.location} for ${t()}`);
    }
  }, xg = (e) => {
    switch (e[3]) {
      case "cpu":
        return new qe(e[0], e[2], e[1]);
      case "gpu-buffer": {
        let t = e[0];
        if (!Rr(t)) throw new Error(`not supported data type: ${t} for deserializing GPU tensor`);
        let { gpuBuffer: n, download: r, dispose: o } = e[2];
        return qe.fromGpuBuffer(n, { dataType: t, dims: e[1], download: r, dispose: o });
      }
      case "ml-tensor": {
        let t = e[0];
        if (!Ur(t)) throw new Error(`not supported data type: ${t} for deserializing MLTensor tensor`);
        let { mlTensor: n, download: r, dispose: o } = e[2];
        return qe.fromMLTensor(n, { dataType: t, dims: e[1], download: r, dispose: o });
      }
      default:
        throw new Error(`invalid data location: ${e[3]}`);
    }
  }, hn = class {
    async fetchModelAndCopyToWasmMemory(t) {
      return cc(await nr(t));
    }
    async loadModel(t, n) {
      Ne();
      let r;
      typeof t == "string" ? r = await this.fetchModelAndCopyToWasmMemory(t) : r = t, [this.sessionId, this.inputNames, this.outputNames, this.inputMetadata, this.outputMetadata] = await pc(r, n), Me();
    }
    async dispose() {
      return mc(this.sessionId);
    }
    async run(t, n, r) {
      Ne();
      let o = [], a = [];
      Object.entries(t).forEach((g) => {
        let _ = g[0], b = g[1], w = this.inputNames.indexOf(_);
        if (w === -1) throw new Error(`invalid input '${_}'`);
        o.push(b), a.push(w);
      });
      let s = [], u = [];
      Object.entries(n).forEach((g) => {
        let _ = g[0], b = g[1], w = this.outputNames.indexOf(_);
        if (w === -1) throw new Error(`invalid output '${_}'`);
        s.push(b), u.push(w);
      });
      let d = o.map((g, _) => gc(g, () => `input "${this.inputNames[a[_]]}"`)), c = s.map((g, _) => g ? gc(g, () => `output "${this.outputNames[u[_]]}"`) : null), m = await fc(this.sessionId, a, d, u, c, r), f = {};
      for (let g = 0; g < m.length; g++) f[this.outputNames[u[g]]] = s[g] ?? xg(m[g]);
      return Me(), f;
    }
    startProfiling() {
    }
    endProfiling() {
      hc(this.sessionId);
    }
  };
});
var _c = {};
Wt(_c, { OnnxruntimeWebAssemblyBackend: () => gn, initializeFlags: () => bc, wasmBackend: () => Sg });
var bc;
var gn;
var Sg;
var wc = L(() => {
  "use strict";
  Ve();
  Uo();
  yc();
  bc = () => {
    (typeof we.wasm.initTimeout != "number" || we.wasm.initTimeout < 0) && (we.wasm.initTimeout = 0);
    let e = we.wasm.simd;
    if (typeof e != "boolean" && e !== void 0 && e !== "fixed" && e !== "relaxed" && (console.warn(`Property "env.wasm.simd" is set to unknown value "${e}". Reset it to \`false\` and ignore SIMD feature checking.`), we.wasm.simd = false), typeof we.wasm.proxy != "boolean" && (we.wasm.proxy = false), typeof we.wasm.trace != "boolean" && (we.wasm.trace = false), typeof we.wasm.numThreads != "number" || !Number.isInteger(we.wasm.numThreads) || we.wasm.numThreads <= 0) if (typeof self < "u" && !self.crossOriginIsolated) we.wasm.numThreads = 1;
    else {
      let t = typeof navigator > "u" ? Wn("node:os").cpus().length : navigator.hardwareConcurrency;
      we.wasm.numThreads = Math.min(4, Math.ceil((t || 1) / 2));
    }
  }, gn = class {
    async init(t) {
      bc(), await lc(), await dc(t);
    }
    async createInferenceSessionHandler(t, n) {
      let r = new hn();
      return await r.loadModel(t, n), r;
    }
  }, Sg = new gn();
});
Ve();
Ve();
Ve();
var Sa = "1.23.2";
{
  let e = (wc(), Xt(_c)).wasmBackend;
  Pt("webgpu", e, 5), Pt("webnn", e, 5), Pt("cpu", e, 10), Pt("wasm", e, 10);
}
Object.defineProperty(we.versions, "web", { value: Sa, enumerable: true });

// lib/landmark-model-loader.ts
function abortable(task, signal, dispose) {
  return new Promise((resolve, reject2) => {
    const abort = () => reject2(signal.reason ?? new DOMException("Cancelled", "AbortError"));
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    task.then((value) => {
      if (signal.aborted) dispose?.(value);
      else resolve(value);
    }, reject2).finally(() => signal.removeEventListener("abort", abort));
  });
}
function createLandmarkModelLoader(directory, classes, startRuntime5) {
  let pending2 = null;
  let ready = null;
  return function loadModel6(signal) {
    signal?.throwIfAborted();
    if (ready) return Promise.resolve(ready);
    if (pending2?.controller.signal.aborted) pending2 = null;
    if (!pending2) {
      const controller = new AbortController();
      const attempt2 = { controller, promise: null };
      pending2 = attempt2;
      attempt2.promise = (async () => {
        const runtime = startRuntime5?.();
        const labelBytes = await downloadModelBytes(`${directory}/labels.json`, { signal: controller.signal, maxBytes: 1024 * 1024 });
        const labels = JSON.parse(new TextDecoder().decode(labelBytes));
        if (!Array.isArray(labels) || labels.length !== classes || labels.some((label) => typeof label !== "string" || !label.trim()) || new Set(labels).size !== classes) {
          throw new Error(`Expected ${classes} distinct, nonempty model labels`);
        }
        const bytes = await downloadModelBytes(`${directory}/model.onnx`, { signal: controller.signal, retries: 2 });
        await runtime;
        controller.signal.throwIfAborted();
        const compilation = new AbortController();
        const abort2 = () => compilation.abort(controller.signal.reason);
        controller.signal.addEventListener("abort", abort2, { once: true });
        const timer = setTimeout(() => compilation.abort(new Error("Model initialization timed out")), 9e4);
        let session;
        try {
          session = await abortable(Kp.create(bytes, {
            executionProviders: ["webgpu", "wasm"]
          }), compilation.signal, (value) => {
            void value.release().catch(() => {
            });
          });
        } finally {
          clearTimeout(timer);
          controller.signal.removeEventListener("abort", abort2);
        }
        if (controller.signal.aborted) {
          await session.release();
          controller.signal.throwIfAborted();
        }
        ready = { session, labels };
        return ready;
      })().catch((error) => {
        if (pending2 === attempt2) pending2 = null;
        throw error;
      });
    }
    const attempt = pending2;
    const abort = () => attempt.controller.abort(signal?.reason);
    signal?.addEventListener("abort", abort, { once: true });
    return attempt.promise.finally(() => signal?.removeEventListener("abort", abort));
  };
}

// lib/landmark-inference.ts
var running = /* @__PURE__ */ new WeakMap();
function waitForRun(lane, signal) {
  return new Promise((resolve, reject2) => {
    const cleanup = () => {
      lane.waiters.delete(done);
      signal?.removeEventListener("abort", abort);
    };
    const done = () => {
      cleanup();
      resolve();
    };
    const abort = () => {
      cleanup();
      reject2(signal?.reason ?? new DOMException("Cancelled", "AbortError"));
    };
    lane.waiters.add(done);
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
  });
}
async function withLandmarkInference(session, options, run2) {
  options.signal?.throwIfAborted();
  options.onPhase?.("inference");
  let previous;
  while (previous = running.get(session)) {
    await waitForRun(previous, options.signal);
    options.signal?.throwIfAborted();
  }
  options.signal?.throwIfAborted();
  const lane = { waiters: /* @__PURE__ */ new Set() };
  running.set(session, lane);
  try {
    const result = await run2();
    options.signal?.throwIfAborted();
    return result;
  } finally {
    running.delete(session);
    for (const done of [...lane.waiters]) done();
  }
}

// lib/onnx-binary.ts
function onnxBinary(file) {
  let pending2;
  return (env) => pending2 ?? (pending2 = downloadModelBytes(`/workers/${file}`, { maxBytes: 32 * 1024 * 1024, retries: 2 }).then((bytes) => {
    env.wasm.wasmBinary = bytes;
  }).catch(() => {
    pending2 = void 0;
  }));
}

// lib/isl263-runtime.ts
var FRAME_COUNT = 200;
var FEATURES_PER_FRAME = 134;
var MIN_VISIBLE_FRAMES = 16;
var MIN_CONFIDENCE = 0.78;
var MIN_MARGIN = 0.18;
var startRuntime = onnxBinary("ort-wasm-simd-threaded.jsep.wasm");
var loadModel2 = createLandmarkModelLoader("/models/isl263-include", 263, () => startRuntime(we));
var prepareIsl263 = () => loadModel2().then(() => void 0);
async function recognizeIsl263(sequence, options = {}) {
  const prepared = prepareIncludeInput(sequence);
  if (prepared.visibleFrames < MIN_VISIBLE_FRAMES) return null;
  options.onPhase?.("loading");
  const { session, labels } = await loadModel2(options.signal);
  options.signal?.throwIfAborted();
  return withLandmarkInference(session, options, async () => {
    const input = new qe("float32", prepared.values, [1, FRAME_COUNT, FEATURES_PER_FRAME]);
    let output = {};
    try {
      output = await session.run({ landmarks: input });
      const logits = output.logits?.data;
      if (!(logits instanceof Float32Array) || logits.length !== labels.length || !logits.every(Number.isFinite)) return null;
      const probabilities = softmax2(logits);
      const best = probabilities.reduce((winner, value, index) => value > probabilities[winner] ? index : winner, 0);
      const runnerUp = probabilities.reduce((winner, value, index) => index !== best && value > probabilities[winner] ? index : winner, best ? 0 : 1);
      const confidence = probabilities[best];
      const margin = confidence - probabilities[runnerUp];
      const label = labels[best];
      if (!label || confidence < MIN_CONFIDENCE || margin < MIN_MARGIN) return null;
      return { label, text: readable(label), confidence, margin };
    } finally {
      input.dispose();
      Object.values(output).forEach((tensor) => tensor.dispose());
    }
  });
}
function prepareIncludeInput(sequence) {
  const recent = sequence.slice(-FRAME_COUNT);
  const frames2 = recent.map(frameFeatures);
  const visibleFrames = frames2.filter((frame) => frame.some((point3) => point3.x !== 0 || point3.y !== 0)).length;
  const values = new Float32Array(FRAME_COUNT * FEATURES_PER_FRAME);
  for (let landmark = 0; landmark < FEATURES_PER_FRAME / 2; landmark += 1) {
    interpolateCoordinate(frames2, landmark, "x");
    interpolateCoordinate(frames2, landmark, "y");
  }
  frames2.forEach((frame, index) => values.set(frame.flatMap((point3) => [point3.x, point3.y]), index * FEATURES_PER_FRAME));
  return { values, visibleFrames };
}
function frameFeatures(frame) {
  const pose = Array.from({ length: 25 }, (_, index) => toPixels(frame.pose[index]));
  const left = hand(frame, "Left");
  const right = hand(frame, "Right");
  return [...pose, ...left, ...right];
}
function hand(frame, handedness) {
  const landmarks = frame.hands.find((candidate) => candidate.handedness === handedness)?.landmarks;
  return Array.from({ length: 21 }, (_, index) => toPixels(landmarks?.[index]));
}
function toPixels(point3) {
  if (!point3 || !Number.isFinite(point3.x) || !Number.isFinite(point3.y)) return { x: 0, y: 0 };
  return { x: point3.x * 1920, y: point3.y * 1080 };
}
function interpolateCoordinate(frames2, landmark, axis) {
  const known = frames2.map((frame, index) => ({ index, value: frame[landmark][axis] })).filter(({ value }) => value !== 0);
  if (!known.length) return;
  for (let index = 0; index < frames2.length; index += 1) {
    if (frames2[index][landmark][axis] !== 0) continue;
    const before = [...known].reverse().find((sample) => sample.index < index) ?? known[0];
    const after = known.find((sample) => sample.index > index) ?? known[known.length - 1];
    const progress = before.index === after.index ? 0 : (index - before.index) / (after.index - before.index);
    frames2[index][landmark][axis] = before.value + (after.value - before.value) * progress;
  }
}
function softmax2(logits) {
  const maximum = Math.max(...logits);
  const values = Array.from(logits, (value) => Math.exp(value - maximum));
  const total = values.reduce((sum, value) => sum + value, 0);
  return values.map((value) => value / total);
}
function readable(label) {
  const words = label.toLowerCase().replace(/(good|how|small|store|street|train|second|you)(afternoon|evening|morning|night|areyou|little|orshop|orroad|station|ticket|number|plural)/g, "$1 $2");
  return words.replace(/\b\w/g, (character) => character.toUpperCase());
}

// lib/bsl1064-runtime.ts
var FRAMES = 16;
var LANDMARKS = 60;
var MIN_CONFIDENCE2 = 0.82;
var MIN_MARGIN2 = 0.14;
var startRuntime2 = onnxBinary("ort-wasm-simd-threaded.jsep.wasm");
var loadModel3 = createLandmarkModelLoader("/models/bsl1064-pose2sign", 1064, () => startRuntime2(we));
var prepareBsl1064 = () => loadModel3().then(() => void 0);
async function recognizeBsl1064(sequence, options = {}) {
  if (sequence.length < FRAMES) return null;
  options.onPhase?.("loading");
  const { session, labels } = await loadModel3(options.signal);
  options.signal?.throwIfAborted();
  return withLandmarkInference(session, options, async () => {
    const input = new qe("float32", prepareBslInput(sequence), [1, 3, FRAMES, LANDMARKS]);
    let output = {};
    try {
      output = await session.run({ pose: input });
      const logits = output.logits?.data;
      if (!(logits instanceof Float32Array) || logits.length !== labels.length || !logits.every(Number.isFinite)) return null;
      const probabilities = softmax3(logits);
      const best = probabilities.reduce((winner, value, index) => value > probabilities[winner] ? index : winner, 0);
      const runnerUp = probabilities.reduce((winner, value, index) => index !== best && value > probabilities[winner] ? index : winner, best ? 0 : 1);
      const confidence = probabilities[best];
      const margin = confidence - probabilities[runnerUp];
      const label = labels[best];
      if (!label || confidence < MIN_CONFIDENCE2 || margin < MIN_MARGIN2) return null;
      return { label, text: readable2(label), confidence, margin };
    } finally {
      input.dispose();
      Object.values(output).forEach((tensor) => tensor.dispose());
    }
  });
}
function prepareBslInput(sequence) {
  const samples = sequence.slice(-FRAMES);
  const values = new Float32Array(3 * FRAMES * LANDMARKS);
  samples.forEach((frame, frameIndex) => {
    const points = [...body18(frame), ...hand2(frame, "Left"), ...hand2(frame, "Right")];
    points.forEach((point3, landmarkIndex) => {
      values[frameIndex * LANDMARKS + landmarkIndex] = point3.x;
      values[FRAMES * LANDMARKS + frameIndex * LANDMARKS + landmarkIndex] = point3.y;
      values[2 * FRAMES * LANDMARKS + frameIndex * LANDMARKS + landmarkIndex] = point3.score;
    });
  });
  return values;
}
function body18(frame) {
  const pose = (index) => point(frame.pose[index]);
  const neck = midpoint(pose(11), pose(12));
  return [pose(0), neck, pose(12), pose(14), pose(16), pose(11), pose(13), pose(15), pose(24), pose(26), pose(28), pose(23), pose(25), pose(27), pose(5), pose(2), pose(8), pose(7)];
}
function hand2(frame, handedness) {
  const landmarks = frame.hands.find((candidate) => candidate.handedness === handedness)?.landmarks;
  return Array.from({ length: 21 }, (_, index) => point(landmarks?.[index]));
}
function point(value) {
  if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.y)) return { x: 0, y: 0, score: 0 };
  return { x: value.x, y: value.y, score: value.visibility ?? 1 };
}
function midpoint(a, b) {
  if (!a.score || !b.score) return { x: 0, y: 0, score: 0 };
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, score: Math.min(a.score, b.score) };
}
function softmax3(logits) {
  const maximum = Math.max(...logits);
  const values = Array.from(logits, (value) => Math.exp(value - maximum));
  const total = values.reduce((sum, value) => sum + value, 0);
  return values.map((value) => value / total);
}
function readable2(label) {
  return label.toLowerCase().replace(/[_.-]+/g, " ").replace(/\b\w/g, (character) => character.toUpperCase());
}

// lib/lse300-runtime.ts
var FRAMES2 = 64;
var LANDMARKS2 = 61;
var FEATURES = LANDMARKS2 * 3;
var MIN_CONFIDENCE3 = 0.76;
var MIN_MARGIN3 = 0.16;
var POSE_INDICES = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24];
var startRuntime3 = onnxBinary("ort-wasm-simd-threaded.jsep.wasm");
var loadModel4 = createLandmarkModelLoader("/models/lse300-swl", 300, () => startRuntime3(we));
var prepareLse300 = () => loadModel4().then(() => void 0);
async function recognizeLse300(sequence, options = {}) {
  if (sequence.length < 18) return null;
  options.onPhase?.("loading");
  const { session, labels } = await loadModel4(options.signal);
  options.signal?.throwIfAborted();
  return withLandmarkInference(session, options, async () => {
    const input = new qe("float32", prepareLseInput(sequence), [1, FRAMES2, FEATURES]);
    let output = {};
    try {
      output = await session.run({ landmarks: input });
      const logits = output.logits?.data;
      if (!(logits instanceof Float32Array) || logits.length !== labels.length || !logits.every(Number.isFinite)) return null;
      const probabilities = softmax4(logits);
      const best = probabilities.reduce((winner, value, index) => value > probabilities[winner] ? index : winner, 0);
      const runnerUp = probabilities.reduce((winner, value, index) => index !== best && value > probabilities[winner] ? index : winner, best ? 0 : 1);
      const confidence = probabilities[best];
      const margin = confidence - probabilities[runnerUp];
      const label = labels[best];
      if (!label || confidence < MIN_CONFIDENCE3 || margin < MIN_MARGIN3) return null;
      return { label, text: readable3(label), confidence, margin };
    } finally {
      input.dispose();
      Object.values(output).forEach((tensor) => tensor.dispose());
    }
  });
}
function prepareLseInput(sequence) {
  const source = sequence.map(framePoints);
  const samples = resample(source, FRAMES2);
  const values = new Float32Array(FRAMES2 * FEATURES);
  samples.forEach((points, frameIndex) => {
    const leftShoulder = points[5];
    const rightShoulder = points[6];
    const centre = leftShoulder.valid && rightShoulder.valid ? midpoint2(leftShoulder, rightShoulder) : { x: 0.5, y: 0.5, z: 0, valid: false };
    const scale = leftShoulder.valid && rightShoulder.valid ? Math.max(Math.hypot(leftShoulder.x - rightShoulder.x, leftShoulder.y - rightShoulder.y), 0.08) : 0.25;
    points.forEach((point3, landmarkIndex) => {
      const offset = frameIndex * FEATURES + landmarkIndex * 3;
      if (!point3.valid) return;
      values[offset] = (point3.x - centre.x) / scale;
      values[offset + 1] = (point3.y - centre.y) / scale;
      values[offset + 2] = (point3.z - centre.z) / scale;
    });
  });
  return values;
}
function framePoints(frame) {
  const pose = POSE_INDICES.map((index) => point2(frame.pose[index]));
  return [...pose, ...hand3(frame, "Left"), ...hand3(frame, "Right")];
}
function hand3(frame, handedness) {
  const landmarks = frame.hands.find((candidate) => candidate.handedness === handedness)?.landmarks;
  return Array.from({ length: 21 }, (_, index) => point2(landmarks?.[index]));
}
function point2(value) {
  if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.y) || !Number.isFinite(value.z) || value.x === 0 && value.y === 0 && value.z === 0) return { x: 0, y: 0, z: 0, valid: false };
  return { x: value.x, y: value.y, z: value.z, valid: true };
}
function midpoint2(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, valid: a.valid && b.valid };
}
function resample(sequence, length) {
  if (!sequence.length) return [];
  return Array.from({ length }, (_, index) => sequence[Math.round(index * (sequence.length - 1) / Math.max(1, length - 1))]);
}
function softmax4(logits) {
  const maximum = Math.max(...logits);
  const values = Array.from(logits, (value) => Math.exp(value - maximum));
  const total = values.reduce((sum, value) => sum + value, 0);
  return values.map((value) => value / total);
}
function readable3(label) {
  const words = label.split("^").map((part) => part.replace(/\([^)]*\)/g, "").replace(/\d+(?=[_.-]|$)/g, "").replace(/[_.-]+/g, " ").trim()).filter(Boolean).join(" ");
  return words.toLocaleLowerCase("es-ES").replace(
    /(^|\s)(\p{L})/gu,
    (_, boundary, letter) => boundary + letter.toLocaleUpperCase("es-ES")
  );
}

// lib/template-matching-client.ts
var MAX_RESULT_AGE_MS = 2500;
var TemplateMatchingClient = class {
  constructor(kind, onResult, onError = () => {
  }, createWorker = () => new Worker("/workers/template-matching.worker.js", { type: "module" })) {
    this.kind = kind;
    this.onResult = onResult;
    this.onError = onError;
    this.createWorker = createWorker;
    this.worker = null;
    this.templates = [];
    this.active = null;
    this.queued = null;
    this.generation = 0;
    this.nextId = 0;
    this.newestTimestamp = -Infinity;
    this.timer = null;
    this.retryAfter = 0;
    this.failures = 0;
    this.closed = false;
  }
  configure(templates = []) {
    this.reset();
    this.templates = templates;
    try {
      this.worker?.postMessage({ type: "configure", kind: this.kind, templates });
    } catch {
      this.fail("Saved signs could not be sent to the matcher. Retrying shortly\u2026");
    }
  }
  submit(frames2) {
    if (this.closed || !frames2.length || this.kind === "personal" && !this.templates.length) return;
    this.newestTimestamp = frames2.at(-1).timestamp;
    this.queued = {
      request: { type: "match", id: ++this.nextId, generation: this.generation, frames: [...frames2] },
      submittedAt: performance.now()
    };
    this.pump();
  }
  reset() {
    this.generation++;
    this.queued = null;
    this.newestTimestamp = -Infinity;
    try {
      this.worker?.postMessage({ type: "cancel" });
    } catch {
      this.fail("Template matching was interrupted. Retrying shortly\u2026");
    }
  }
  terminate() {
    this.closed = true;
    this.queued = null;
    this.dispose();
  }
  pump() {
    if (this.closed || this.active || !this.queued || performance.now() < this.retryAfter) return;
    if (performance.now() - this.queued.submittedAt > MAX_RESULT_AGE_MS) {
      this.queued = null;
      return;
    }
    try {
      if (!this.worker) {
        const worker = this.createWorker();
        this.worker = worker;
        worker.onmessage = ({ data }) => {
          if (worker !== this.worker || data.id !== this.active?.request.id) return;
          if (data.phase) {
            if (data.generation === this.generation) this.armTimeout(data.phase === "loading" ? 4e5 : 2e4);
            return;
          }
          const { request, submittedAt } = this.active;
          this.clearTimer();
          this.active = null;
          if (data.generation === this.generation && request.generation === this.generation) {
            if (data.error) {
              this.fail(data.error);
              return;
            }
            const timestamp = request.frames.at(-1).timestamp;
            if (this.newestTimestamp - timestamp <= MAX_RESULT_AGE_MS && performance.now() - submittedAt <= MAX_RESULT_AGE_MS) this.onResult(data.prediction, timestamp);
            this.failures = 0;
          }
          this.pump();
        };
        worker.onerror = worker.onmessageerror = () => {
          if (worker === this.worker) this.fail("Template matching was interrupted. Retrying shortly\u2026");
        };
        worker.postMessage({ type: "configure", kind: this.kind, templates: this.templates });
      }
      this.active = this.queued;
      this.queued = null;
      this.worker.postMessage(this.active.request);
      this.armTimeout(12e4);
    } catch {
      this.fail("Template matching could not start. Retrying shortly\u2026");
    }
  }
  fail(message) {
    this.dispose();
    this.retryAfter = performance.now() + Math.min(6e4, 5e3 * 2 ** Math.min(this.failures++, 4));
    this.onError(message);
  }
  clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  armTimeout(ms3) {
    this.clearTimer();
    this.timer = setTimeout(() => this.fail("Template matching timed out. Retrying shortly\u2026"), ms3);
  }
  dispose() {
    this.clearTimer();
    if (this.worker) {
      this.worker.onmessage = this.worker.onerror = this.worker.onmessageerror = null;
      this.worker.terminate();
    }
    this.worker = null;
    this.active = null;
  }
};

// public/models/asl2000-tgcn/labels.json
var labels_default = [
  "A",
  "A LOT",
  "ABDOMEN",
  "ABLE",
  "ABOUT",
  "ABOVE",
  "ACCENT",
  "ACCEPT",
  "ACCIDENT",
  "ACCOMPLISH",
  "ACCOUNTANT",
  "ACROSS",
  "ACT",
  "ACTION",
  "ACTIVE",
  "ACTIVITY",
  "ACTOR",
  "ADAPT",
  "ADD",
  "ADDRESS",
  "ADJECTIVE",
  "ADJUST",
  "ADMIRE",
  "ADMIT",
  "ADOPT",
  "ADULT",
  "ADVANCED",
  "ADVANTAGE",
  "ADVERB",
  "AFFECT",
  "AFRAID",
  "AFRICA",
  "AFTER",
  "AFTERNOON",
  "AGAIN",
  "AGAINST",
  "AGE",
  "AGENDA",
  "AGO",
  "AGREE",
  "AGREEMENT",
  "AHEAD",
  "AID",
  "AIM",
  "AIRPLANE",
  "ALARM",
  "ALCOHOL",
  "ALGEBRA",
  "ALL",
  "ALL DAY",
  "ALLERGY",
  "ALLIGATOR",
  "ALLOW",
  "ALMOST",
  "ALONE",
  "ALPHABET",
  "ALREADY",
  "ALSO",
  "ALWAYS",
  "AMAZING",
  "AMERICA",
  "AMPUTATE",
  "ANALYZE",
  "ANATOMY",
  "AND",
  "ANGEL",
  "ANGLE",
  "ANGRY",
  "ANIMAL",
  "ANNIVERSARY",
  "ANNOUNCE",
  "ANNOY",
  "ANOTHER",
  "ANSWER",
  "ANY",
  "ANYWAY",
  "APART",
  "APARTMENT",
  "APOSTROPHE",
  "APPEAR",
  "APPETITE",
  "APPLE",
  "APPOINTMENT",
  "APPRECIATE",
  "APPROACH",
  "APPROPRIATE",
  "APPROVE",
  "APRIL",
  "ARCHERY",
  "AREA",
  "ARGUE",
  "ARIZONA",
  "ARM",
  "ARMY",
  "AROUND",
  "ARREST",
  "ARRIVE",
  "ARROGANT",
  "ART",
  "ARTICLE",
  "ARTIST",
  "ASIA",
  "ASK",
  "ASL",
  "ASSIST",
  "ASSISTANT",
  "ASSUME",
  "ATTEND",
  "ATTENTION",
  "ATTITUDE",
  "ATTORNEY",
  "ATTRACT",
  "AUCTION",
  "AUDIENCE",
  "AUDIOLOGIST",
  "AUDIOLOGY",
  "AUGUST",
  "AUNT",
  "AUSTRALIA",
  "AUSTRIA",
  "AUTHOR",
  "AUTHORITY",
  "AUTUMN",
  "AVAILABLE",
  "AVERAGE",
  "AVOID",
  "AWAKE",
  "AWARD",
  "AWARE",
  "AWAY",
  "AWFUL",
  "AWKWARD",
  "B",
  "BABY",
  "BABYSITTER",
  "BACK",
  "BACKGROUND",
  "BACKPACK",
  "BACON",
  "BAD",
  "BAKE",
  "BALANCE",
  "BALD",
  "BALL",
  "BALLOON",
  "BANANA",
  "BANK",
  "BAPTIZE",
  "BAR",
  "BARELY",
  "BARK",
  "BASEBALL",
  "BASEMENT",
  "BASIC",
  "BASKETBALL",
  "BATH",
  "BATHROOM",
  "BATTERY",
  "BATTLE",
  "BEAR",
  "BEARD",
  "BEAUTIFUL",
  "BECAUSE",
  "BECOME",
  "BED",
  "BEDROOM",
  "BEE",
  "BEER",
  "BEFORE",
  "BEG",
  "BEGINNING",
  "BEHAVIOR",
  "BEHIND",
  "BELIEF",
  "BELIEVE",
  "BELL",
  "BELOW",
  "BELT",
  "BENEFIT",
  "BERRY",
  "BESIDE",
  "BEST",
  "BET",
  "BETTER",
  "BETWEEN",
  "BIBLE",
  "BICYCLE",
  "BIG",
  "BIKE",
  "BINOCULARS",
  "BIOLOGY",
  "BIRD",
  "BIRTH",
  "BIRTHDAY",
  "BITE",
  "BITTER",
  "BLACK",
  "BLAME",
  "BLANKET",
  "BLEND",
  "BLESS",
  "BLIND",
  "BLOOD",
  "BLOW",
  "BLUE",
  "BOAST",
  "BOAT",
  "BODY",
  "BOIL",
  "BONE",
  "BOOK",
  "BOOKSHELF",
  "BOOKSTORE",
  "BOOTS",
  "BORED",
  "BORROW",
  "BOSS",
  "BOTH",
  "BOTHER",
  "BOTTLE",
  "BOTTOM",
  "BOWL",
  "BOWLING",
  "BOX",
  "BOXING",
  "BOY",
  "BOYFRIEND",
  "BRA",
  "BRACELET",
  "BRAG",
  "BRAID",
  "BRAIN",
  "BRAVE",
  "BREAD",
  "BREAK",
  "BREAKDOWN",
  "BREAKFAST",
  "BREATHE",
  "BREEZE",
  "BRIBE",
  "BRIDGE",
  "BRIEF",
  "BRIGHT",
  "BRING",
  "BROCHURE",
  "BROKE",
  "BROTHER",
  "BROWN",
  "BRUSH",
  "BUFFALO",
  "BUG",
  "BUILD",
  "BUILDING",
  "BULL",
  "BULLY",
  "BURP",
  "BUS",
  "BUSH",
  "BUSINESS",
  "BUSY",
  "BUT",
  "BUTTER",
  "BUTTERFLY",
  "BUTTON",
  "BUY",
  "BYE",
  "CABBAGE",
  "CABINET",
  "CAFETERIA",
  "CAKE",
  "CALCULATE",
  "CALCULATOR",
  "CALCULUS",
  "CALIFORNIA",
  "CALL",
  "CALM",
  "CAMEL",
  "CAMERA",
  "CAMP",
  "CAMPING",
  "CAN",
  "CANADA",
  "CANCEL",
  "CANDIDATE",
  "CANDLE",
  "CANDY",
  "CANNOT",
  "CANOE",
  "CAPTAIN",
  "CAPTION",
  "CAR",
  "CARD",
  "CARDS",
  "CARE",
  "CAREFUL",
  "CARELESS",
  "CARNIVAL",
  "CARROT",
  "CARRY",
  "CAT",
  "CATCH",
  "CATEGORY",
  "CATERPILLAR",
  "CATHOLIC",
  "CAUSE",
  "CEILING",
  "CELEBRATE",
  "CEMETERY",
  "CENT",
  "CENTER",
  "CEREAL",
  "CERTIFICATE",
  "CHAIN",
  "CHAIR",
  "CHALLENGE",
  "CHAMPION",
  "CHANCE",
  "CHANGE",
  "CHAPTER",
  "CHARACTER",
  "CHASE",
  "CHAT",
  "CHEAP",
  "CHEAT",
  "CHECK",
  "CHEERLEADER",
  "CHEESE",
  "CHEMICAL",
  "CHEMISTRY",
  "CHERRY",
  "CHICAGO",
  "CHICKEN",
  "CHILD",
  "CHILDREN",
  "CHINA",
  "CHOCOLATE",
  "CHOICE",
  "CHOIR",
  "CHOKE",
  "CHOOSE",
  "CHOP",
  "CHRIST",
  "CHRISTIAN",
  "CHRISTMAS",
  "CHURCH",
  "CIGARETTE",
  "CIRCLE",
  "CITY",
  "CLASS",
  "CLASSROOM",
  "CLEAN",
  "CLEAR",
  "CLEVER",
  "CLICK",
  "CLIMB",
  "CLOCK",
  "CLOSE",
  "CLOSET",
  "CLOTHES",
  "CLOUD",
  "CLOWN",
  "CLUELESS",
  "CLUMSY",
  "COACH",
  "COAT",
  "COCHLEAR IMPLANT",
  "COCONUT",
  "COFFEE",
  "COLD",
  "COLLECT",
  "COLLEGE",
  "COLOR",
  "COMB",
  "COME",
  "COME HERE",
  "COMFORTABLE",
  "COMMA",
  "COMMAND",
  "COMMENT",
  "COMMIT",
  "COMMITTEE",
  "COMMON",
  "COMMON SENSE",
  "COMMUNITY",
  "COMMUTE",
  "COMPANY",
  "COMPARE",
  "COMPETE",
  "COMPLAIN",
  "COMPLETE",
  "COMPLEX",
  "COMPROMISE",
  "COMPUTER",
  "CONCENTRATE",
  "CONCEPT",
  "CONCERN",
  "CONFLICT",
  "CONFRONT",
  "CONFUSED",
  "CONGRATULATIONS",
  "CONGRESS",
  "CONNECT",
  "CONQUER",
  "CONSIDER",
  "CONSTITUTION",
  "CONSTRUCT",
  "CONSUME",
  "CONTACT",
  "CONTEST",
  "CONTINUE",
  "CONTRACT",
  "CONTRIBUTE",
  "CONTROL",
  "CONVERSATION",
  "CONVERT",
  "CONVINCE",
  "COOK",
  "COOKIE",
  "COOL",
  "COOPERATE",
  "COP",
  "COPY",
  "CORN",
  "CORNER",
  "CORRECT",
  "COST",
  "COUCH",
  "COUGH",
  "COUNSEL",
  "COUNSELOR",
  "COUNT",
  "COUNTRY",
  "COURT",
  "COUSIN",
  "COVER",
  "COW",
  "CRAB",
  "CRACKER",
  "CRASH",
  "CRAVE",
  "CRAZY",
  "CREATE",
  "CROCODILE",
  "CROSS",
  "CROWN",
  "CRUEL",
  "CRUSH",
  "CRY",
  "CUBA",
  "CULTURE",
  "CUP",
  "CURIOUS",
  "CURRICULUM",
  "CURSE",
  "CURTAIN",
  "CUSTOMER",
  "CUT",
  "CUTE",
  "D",
  "DAD",
  "DAILY",
  "DAMAGE",
  "DANCE",
  "DANCER",
  "DANGER",
  "DANGEROUS",
  "DARK",
  "DATE",
  "DAUGHTER",
  "DAWN",
  "DAY",
  "DEAD",
  "DEAF",
  "DEATH",
  "DEBATE",
  "DEBT",
  "DECEMBER",
  "DECIDE",
  "DECORATE",
  "DECREASE",
  "DEDUCT",
  "DEEP",
  "DEER",
  "DEFEAT",
  "DEFEND",
  "DEGREE",
  "DELAY",
  "DELICIOUS",
  "DELIVER",
  "DEMAND",
  "DEMOCRAT",
  "DEMONSTRATE",
  "DENTIST",
  "DENY",
  "DEODORANT",
  "DEPARTMENT",
  "DEPEND",
  "DEPOSIT",
  "DEPRESSED",
  "DESCEND",
  "DESCRIBE",
  "DESERT",
  "DESIGN",
  "DESK",
  "DESSERT",
  "DESTROY",
  "DETACH",
  "DETECTIVE",
  "DETERMINE",
  "DEVELOP",
  "DEVIL",
  "DIABETES",
  "DIAMOND",
  "DIAPER",
  "DIARRHEA",
  "DICE",
  "DICTIONARY",
  "DIE",
  "DIFFERENT",
  "DIFFICULT",
  "DIG",
  "DIME",
  "DINING ROOM",
  "DINNER",
  "DINOSAUR",
  "DIPLOMA",
  "DIRECTOR",
  "DIRT",
  "DIRTY",
  "DISAGREE",
  "DISAPPEAR",
  "DISCIPLINE",
  "DISCONNECT",
  "DISCOUNT",
  "DISCOVER",
  "DISCUSS",
  "DISGUST",
  "DISGUSTED",
  "DISMISS",
  "DISSOLVE",
  "DISTURB",
  "DIVE",
  "DIVIDE",
  "DIVISION",
  "DIVORCE",
  "DIZZY",
  "DOCTOR",
  "DOCUMENT",
  "DOG",
  "DOLL",
  "DOLLAR",
  "DOLPHIN",
  "DON'T WANT",
  "DONE",
  "DOOR",
  "DORM",
  "DORMITORY",
  "DOUBLE",
  "DOUBT",
  "DOWN",
  "DOWNSTAIRS",
  "DRAG",
  "DRAGON",
  "DRAMA",
  "DRAW",
  "DRAWER",
  "DREAM",
  "DRESS",
  "DRINK",
  "DRIVE",
  "DROP",
  "DRUG",
  "DRUM",
  "DRUNK",
  "DRY",
  "DUCK",
  "DUE",
  "DULL",
  "DUMB",
  "DURING",
  "DUSK",
  "DUTY",
  "DVD",
  "DYE",
  "E",
  "EACH",
  "EAGLE",
  "EAR",
  "EARLY",
  "EARN",
  "EARRING",
  "EARTH",
  "EARTHQUAKE",
  "EAST",
  "EASTER",
  "EASY",
  "EAT",
  "ECONOMY",
  "EDUCATE",
  "EDUCATION",
  "EFFORT",
  "EGG",
  "EGYPT",
  "EIGHT",
  "EIGHTEEN",
  "EITHER",
  "ELECTRICIAN",
  "ELECTRICITY",
  "ELEMENTARY",
  "ELEPHANT",
  "ELEVATOR",
  "ELSE",
  "EMAIL",
  "EMBARRASS",
  "EMERGENCY",
  "EMOTION",
  "EMPTY",
  "ENCOURAGE",
  "END",
  "ENERGY",
  "ENGAGE",
  "ENGAGEMENT",
  "ENGINE",
  "ENGINEER",
  "ENGLAND",
  "ENGLISH",
  "ENJOY",
  "ENORMOUS",
  "ENOUGH",
  "ENTER",
  "ENVELOPE",
  "ENVIRONMENT",
  "EQUAL",
  "ERASE",
  "ERASER",
  "ESCAPE",
  "ESTABLISH",
  "ETERNITY",
  "EUROPE",
  "EVALUATE",
  "EVENING",
  "EVENT",
  "EVERY",
  "EVERY MONDAY",
  "EVERY TUESDAY",
  "EVERYDAY",
  "EVERYTHING",
  "EVIDENCE",
  "EXACT",
  "EXAGGERATE",
  "EXAMPLE",
  "EXCEPT",
  "EXCHANGE",
  "EXCITED",
  "EXCUSE",
  "EXERCISE",
  "EXHIBIT",
  "EXPAND",
  "EXPECT",
  "EXPENSIVE",
  "EXPERIENCE",
  "EXPERIMENT",
  "EXPERT",
  "EXPLAIN",
  "EXPLODE",
  "EXPRESS",
  "EYE",
  "EYEGLASSES",
  "EYES",
  "F",
  "FACE",
  "FACT",
  "FACULTY",
  "FAIL",
  "FAIRY",
  "FAKE",
  "FALL IN LOVE",
  "FAMILIAR",
  "FAMILY",
  "FAMOUS",
  "FANCY",
  "FAR",
  "FARM",
  "FARMER",
  "FAST",
  "FAT",
  "FATHER",
  "FAULT",
  "FAVORITE",
  "FEAR",
  "FEBRUARY",
  "FEDERAL",
  "FEED",
  "FEEDBACK",
  "FEEL",
  "FENCE",
  "FESTIVAL",
  "FEW",
  "FIGHT",
  "FINAL",
  "FINALLY",
  "FINANCE",
  "FIND",
  "FINE",
  "FINGERSPELL",
  "FINISH",
  "FIRE",
  "FIREFIGHTER",
  "FIRST",
  "FISH",
  "FISHING",
  "FIVE",
  "FIX",
  "FLAG",
  "FLATTER",
  "FLEXIBLE",
  "FLIRT",
  "FLOOD",
  "FLOOR",
  "FLORIDA",
  "FLOWER",
  "FLUTE",
  "FLY",
  "FOLD",
  "FOLLOW",
  "FOOD",
  "FOOL",
  "FOOTBALL",
  "FOR",
  "FORBID",
  "FOREST",
  "FOREVER",
  "FORGET",
  "FORGIVE",
  "FORK",
  "FORM",
  "FORMER",
  "FOUR",
  "FOURTH",
  "FOX",
  "FRANCE",
  "FREE",
  "FREEWAY",
  "FREEZE",
  "FRENCH",
  "FRENCH FRIES",
  "FRIDAY",
  "FRIEND",
  "FRIENDLY",
  "FROG",
  "FROM",
  "FROM NOW ON",
  "FRONT",
  "FRUIT",
  "FULL",
  "FUN",
  "FUNCTION",
  "FUNERAL",
  "FUNNY",
  "FURNITURE",
  "FUTURE",
  "G",
  "GALLAUDET",
  "GAMBLE",
  "GAME",
  "GANG",
  "GARAGE",
  "GAS",
  "GASOLINE",
  "GATHER",
  "GAY",
  "GENERAL",
  "GENERATION",
  "GEOGRAPHY",
  "GEOMETRY",
  "GERMAN",
  "GERMANY",
  "GET",
  "GET UP",
  "GHOST",
  "GIFT",
  "GIRAFFE",
  "GIRL",
  "GIRLFRIEND",
  "GIVE",
  "GIVE UP",
  "GLASS",
  "GLASSES",
  "GLOVES",
  "GO",
  "GOAL",
  "GOAT",
  "GOD",
  "GOLD",
  "GOLF",
  "GONE",
  "GOOD",
  "GOODBYE",
  "GORILLA",
  "GOSSIP",
  "GOVERNMENT",
  "GRAB",
  "GRADUATE",
  "GRADUATION",
  "GRAMMAR",
  "GRANDFATHER",
  "GRANDMA",
  "GRANDMOTHER",
  "GRAPES",
  "GRASS",
  "GRATEFUL",
  "GRAY",
  "GREAT",
  "GREECE",
  "GREEN",
  "GREY",
  "GROUP",
  "GROW",
  "GROW UP",
  "GUESS",
  "GUIDE",
  "GUILTY",
  "GUITAR",
  "GUM",
  "GUN",
  "GYMNASTICS",
  "H",
  "HABIT",
  "HAIR",
  "HAIRCUT",
  "HALF",
  "HALLOWEEN",
  "HAMBURGER",
  "HAMMER",
  "HANG UP",
  "HANUKKAH",
  "HAPPEN",
  "HAPPY",
  "HARD",
  "HARD OF HEARING",
  "HAT",
  "HATE",
  "HAVE",
  "HAWAII",
  "HEAD",
  "HEADACHE",
  "HEALTH",
  "HEAP",
  "HEAR",
  "HEARING",
  "HEARING AID",
  "HEART",
  "HEART ATTACK",
  "HEAVEN",
  "HEAVY",
  "HELICOPTER",
  "HELLO",
  "HELMET",
  "HELP",
  "HER",
  "HERE",
  "HERSELF",
  "HIDE",
  "HIGH",
  "HIGH SCHOOL",
  "HIGHWAY",
  "HILL",
  "HIPPOPOTAMUS",
  "HIS",
  "HISTORY",
  "HIT",
  "HOCKEY",
  "HOLD",
  "HOLY",
  "HOME",
  "HOMEWORK",
  "HONEST",
  "HONEY",
  "HONOR",
  "HOP",
  "HOPE",
  "HORSE",
  "HOSPITAL",
  "HOST",
  "HOT",
  "HOT DOG",
  "HOUR",
  "HOUSE",
  "HOW",
  "HUG",
  "HUMAN",
  "HUMBLE",
  "HUNGRY",
  "HUNT",
  "HURRICANE",
  "HURRY",
  "HURT",
  "HUSBAND",
  "I",
  "ICE CREAM",
  "IDEA",
  "IDENTIFY",
  "IF",
  "IGNORE",
  "ILL",
  "ILLEGAL",
  "IMAGE",
  "IMPACT",
  "IMPORTANT",
  "IMPOSSIBLE",
  "IMPROVE",
  "IN",
  "INCLUDE",
  "INCREASE",
  "INDEPENDENT",
  "INDIA",
  "INDIVIDUAL",
  "INFECTION",
  "INFLUENCE",
  "INFORM",
  "INFORMATION",
  "INNOCENT",
  "INSECT",
  "INSIDE",
  "INSPECT",
  "INSPIRE",
  "INSTEAD",
  "INSTITUTE",
  "INSURANCE",
  "INTEREST",
  "INTERESTING",
  "INTERNATIONAL",
  "INTERNET",
  "INTERPRET",
  "INTERPRETER",
  "INTERRUPT",
  "INTERSECTION",
  "INTERVIEW",
  "INTRODUCE",
  "INVEST",
  "INVESTIGATE",
  "INVITE",
  "INVOLVE",
  "IRAN",
  "IRELAND",
  "IRON",
  "ISLAND",
  "ISRAEL",
  "ITALY",
  "J",
  "JACKET",
  "JAIL",
  "JANUARY",
  "JAPAN",
  "JEALOUS",
  "JESUS",
  "JEWELRY",
  "JEWISH",
  "JOIN",
  "JOKE",
  "JOURNEY",
  "JOY",
  "JUDGE",
  "JULY",
  "JUMP",
  "JUNE",
  "K",
  "KANGAROO",
  "KARATE",
  "KEEP",
  "KEY",
  "KEYBOARD",
  "KICK",
  "KID",
  "KILL",
  "KINDERGARTEN",
  "KING",
  "KISS",
  "KITCHEN",
  "KNEEL",
  "KNIFE",
  "KNOCK",
  "KNOW",
  "LABEL",
  "LADY",
  "LAMP",
  "LAND",
  "LANGUAGE",
  "LAPTOP",
  "LARGE",
  "LAST",
  "LAST WEEK",
  "LAST YEAR",
  "LATE",
  "LATER",
  "LAUGH",
  "LAUNDRY",
  "LAW",
  "LAWYER",
  "LAZY",
  "LEAD",
  "LEADER",
  "LEAF",
  "LEAGUE",
  "LEAK",
  "LEARN",
  "LEAVE",
  "LECTURE",
  "LEFT",
  "LEGAL",
  "LEMON",
  "LEND",
  "LESBIAN",
  "LESS",
  "LESSON",
  "LET",
  "LETTER",
  "LETTUCE",
  "LIABILITY",
  "LIBRARIAN",
  "LIBRARY",
  "LICENSE",
  "LIE",
  "LIFT",
  "LIGHT",
  "LIGHTNING",
  "LIKE",
  "LIMIT",
  "LINE",
  "LINGUISTICS",
  "LION",
  "LIP",
  "LIPSTICK",
  "LIST",
  "LISTEN",
  "LITTLE BIT",
  "LIVE",
  "LOAN",
  "LOBSTER",
  "LOCAL",
  "LOCK",
  "LONELY",
  "LONG",
  "LOOK AT",
  "LOOK FOR",
  "LORD",
  "LOSE",
  "LOUD",
  "LOUSY",
  "LOVE",
  "LUCKY",
  "LUNCH",
  "M",
  "MACHINE",
  "MAD",
  "MAGAZINE",
  "MAGIC",
  "MAINSTREAM",
  "MAJOR",
  "MAKE",
  "MAN",
  "MANAGE",
  "MANAGER",
  "MANY",
  "MARCH",
  "MARRY",
  "MATCH",
  "MATH",
  "MATURE",
  "MAXIMUM",
  "MAYBE",
  "ME",
  "MEAN",
  "MEANING",
  "MEASURE",
  "MEAT",
  "MECHANIC",
  "MEDICINE",
  "MEET",
  "MEETING",
  "MELODY",
  "MELT",
  "MEMBER",
  "MEMORIZE",
  "MENTION",
  "MESSAGE",
  "METAL",
  "MEXICO",
  "MICROPHONE",
  "MICROSCOPE",
  "MICROWAVE",
  "MIDDLE",
  "MIDNIGHT",
  "MILITARY",
  "MILK",
  "MIND",
  "MINE",
  "MINUS",
  "MINUTE",
  "MIRROR",
  "MISS",
  "MISTAKE",
  "MISUNDERSTAND",
  "MIX",
  "MOCK",
  "MOM",
  "MONDAY",
  "MONEY",
  "MONKEY",
  "MONSTER",
  "MONTH",
  "MONTHLY",
  "MOON",
  "MOOSE",
  "MORE",
  "MORNING",
  "MOSQUITO",
  "MOST",
  "MOTHER",
  "MOTIVATE",
  "MOTOR",
  "MOTORCYCLE",
  "MOUNTAIN",
  "MOUSE",
  "MOUTH",
  "MOVE",
  "MOVIE",
  "MUCH",
  "MULTIPLY",
  "MURDER",
  "MUSCLE",
  "MUSEUM",
  "MUSHROOM",
  "MUSIC",
  "MUST",
  "MUSTACHE",
  "MY",
  "MYSELF",
  "N",
  "NAME",
  "NAPKIN",
  "NARROW",
  "NATION",
  "NEAR",
  "NECESSARY",
  "NECK",
  "NECKLACE",
  "NEED",
  "NEGATIVE",
  "NEGOTIATE",
  "NEIGHBOR",
  "NEPHEW",
  "NERVOUS",
  "NETWORK",
  "NEUTRAL",
  "NEVER",
  "NEW",
  "NEW YORK",
  "NEWSPAPER",
  "NEXT",
  "NICE",
  "NICKEL",
  "NIECE",
  "NIGHT",
  "NINE",
  "NINETEEN",
  "NO",
  "NONE",
  "NOON",
  "NORMAL",
  "NORTH",
  "NORTHWEST",
  "NOSE",
  "NOT",
  "NOT YET",
  "NOTHING",
  "NOTICE",
  "NOVEMBER",
  "NOW",
  "NUMBER",
  "NUMEROUS",
  "NUN",
  "NURSE",
  "NUT",
  "O",
  "OBJECTIVE",
  "OBSESS",
  "OBTAIN",
  "OCCUR",
  "OCEAN",
  "OCTOBER",
  "OCTOPUS",
  "ODD",
  "ODOR",
  "OFF",
  "OFFER",
  "OFFICE",
  "OFTEN",
  "OK",
  "OLD",
  "OLYMPICS",
  "ON",
  "ONCE",
  "ONE",
  "ONION",
  "ONLY",
  "OPEN",
  "OPERATE",
  "OPINION",
  "OPPOSITE",
  "OR",
  "ORAL",
  "ORANGE",
  "ORDER",
  "ORGANIZE",
  "OTHER",
  "OUR",
  "OUT",
  "OUTSIDE",
  "OVER",
  "OVERCOME",
  "OVERLOOK",
  "OVERWHELM",
  "OWE",
  "OWL",
  "P",
  "PACK",
  "PAGE",
  "PAIN",
  "PAINT",
  "PAINTER",
  "PANTS",
  "PAPER",
  "PARACHUTE",
  "PARADE",
  "PARAGRAPH",
  "PARALLEL",
  "PARENTS",
  "PART",
  "PARTY",
  "PASS",
  "PAST",
  "PATH",
  "PATIENT",
  "PAUSE",
  "PAY",
  "PAY ATTENTION",
  "PEACE",
  "PEACEFUL",
  "PEACH",
  "PEANUT BUTTER",
  "PEAR",
  "PEEL",
  "PENALTY",
  "PENCIL",
  "PENNSYLVANIA",
  "PENNY",
  "PEOPLE",
  "PEPPER",
  "PERCENT",
  "PERFECT",
  "PERFUME",
  "PERIOD",
  "PERMIT",
  "PERSON",
  "PERSONALITY",
  "PERSPECTIVE",
  "PET",
  "PHILADELPHIA",
  "PHILOSOPHY",
  "PHONE",
  "PHOTOGRAPHER",
  "PHRASE",
  "PHYSICIAN",
  "PHYSICS",
  "PIANO",
  "PICK",
  "PICKLE",
  "PICTURE",
  "PIE",
  "PIECE",
  "PIG",
  "PILLOW",
  "PILOT",
  "PINK",
  "PITY",
  "PIZZA",
  "PLACE",
  "PLAN",
  "PLANT",
  "PLATE",
  "PLAY",
  "PLAYER",
  "PLEASE",
  "PLENTY",
  "PLUS",
  "PNEUMONIA",
  "POCKET",
  "POINT",
  "POLAR BEAR",
  "POLICE",
  "POLICEMAN",
  "POLICY",
  "POLITE",
  "POLITICS",
  "POOP",
  "POOR",
  "POPCORN",
  "POPULAR",
  "POSITION",
  "POSITIVE",
  "POSSIBLE",
  "POST",
  "POSTPONE",
  "POTATO",
  "POTENTIAL",
  "POUND",
  "POUR",
  "POVERTY",
  "POWER",
  "PRACTICE",
  "PRAISE",
  "PRAY",
  "PREACH",
  "PREACHER",
  "PRECIOUS",
  "PRECIPITATION",
  "PRECISE",
  "PREDICT",
  "PREFER",
  "PREGNANT",
  "PREPARE",
  "PRESCHOOL",
  "PRESENT",
  "PRESENTATION",
  "PRESIDENT",
  "PRESSURE",
  "PRETTY",
  "PREVENT",
  "PRICE",
  "PRIDE",
  "PRIEST",
  "PRINCE",
  "PRINCESS",
  "PRINCIPAL",
  "PRINCIPLE",
  "PRINT",
  "PRINTER",
  "PRIORITY",
  "PRISON",
  "PRIVATE",
  "PROBLEM",
  "PROCESS",
  "PROCRASTINATE",
  "PROFESSIONAL",
  "PROFESSOR",
  "PROFIT",
  "PROGRAM",
  "PROGRESS",
  "PROJECT",
  "PROMISE",
  "PROMOTE",
  "PROOF",
  "PROPAGANDA",
  "PROPER",
  "PROSTITUTE",
  "PROTECT",
  "PROUD",
  "PROVE",
  "PROVIDE",
  "PSYCHOLOGIST",
  "PSYCHOLOGY",
  "PUBLIC",
  "PUBLISH",
  "PULL",
  "PUMPKIN",
  "PUNISH",
  "PURCHASE",
  "PURE",
  "PURPLE",
  "PURPOSE",
  "PURSUE",
  "PUSH",
  "PUT",
  "PUT OFF",
  "PUZZLED",
  "Q",
  "QUALITY",
  "QUARREL",
  "QUARTER",
  "QUEEN",
  "QUESTION",
  "QUICK",
  "QUIET",
  "QUIT",
  "QUOTE",
  "R",
  "RABBIT",
  "RACCOON",
  "RACE",
  "RADIO",
  "RAGE",
  "RAIN",
  "RAINBOW",
  "RAKE",
  "RAT",
  "RATHER",
  "READ",
  "READY",
  "REAL",
  "REALIZE",
  "REALLY",
  "REASON",
  "RECEIVE",
  "RECENT",
  "RECLINER",
  "RECOGNIZE",
  "RECOMMEND",
  "RECOVER",
  "RED",
  "REDUCE",
  "REFER",
  "REFEREE",
  "REFUSE",
  "REGULAR",
  "REHEARSE",
  "REJECT",
  "RELATE",
  "RELATIONSHIP",
  "RELAX",
  "RELEASE",
  "RELIEF",
  "RELIGION",
  "RELY",
  "REMEMBER",
  "REMOTE CONTROL",
  "REMOVE",
  "RENT",
  "REPEAT",
  "REPLACE",
  "REPLY",
  "REPORT",
  "REPRESENT",
  "REPUTATION",
  "REQUEST",
  "REQUIRE",
  "RESCUE",
  "RESEARCH",
  "RESIGN",
  "RESIST",
  "RESPECT",
  "RESPONSIBILITY",
  "RESPONSIBLE",
  "REST",
  "RESTAURANT",
  "RESTROOM",
  "RESULT",
  "RETIRE",
  "RETREAT",
  "REVEAL",
  "REVENGE",
  "REVIEW",
  "RICH",
  "RIDE",
  "RIDICULOUS",
  "RIGHT",
  "RING",
  "RISE",
  "RIVER",
  "ROAD",
  "ROAR",
  "ROB",
  "ROBBER",
  "ROBOT",
  "ROCK",
  "ROLE",
  "ROOF",
  "ROOM",
  "ROOMMATE",
  "ROOSTER",
  "ROPE",
  "ROSE",
  "ROUGH",
  "RUBBER",
  "RUDE",
  "RUIN",
  "RULE",
  "RUN",
  "RUSH",
  "RUSSIA",
  "S",
  "SAD",
  "SAFE",
  "SALAD",
  "SALARY",
  "SALT",
  "SALUTE",
  "SAME",
  "SANDWICH",
  "SATISFY",
  "SATURDAY",
  "SAUCE",
  "SAUSAGE",
  "SAVE",
  "SAW",
  "SAY",
  "SCAN",
  "SCARED",
  "SCHEDULE",
  "SCHOOL",
  "SCIENCE",
  "SCIENTIST",
  "SCISSORS",
  "SCOLD",
  "SCORE",
  "SCOTLAND",
  "SCREAM",
  "SCREWDRIVER",
  "SCULPTURE",
  "SEA",
  "SEARCH",
  "SECOND",
  "SECRET",
  "SECRETARY",
  "SEE",
  "SEEM",
  "SELDOM",
  "SELFISH",
  "SELL",
  "SENATE",
  "SEND",
  "SENIOR",
  "SENSITIVE",
  "SENTENCE",
  "SEPARATE",
  "SEPTEMBER",
  "SEQUENCE",
  "SERIOUS",
  "SERVE",
  "SERVICE",
  "SETTLE",
  "SEVEN",
  "SEVERAL",
  "SEW",
  "SHAME",
  "SHAMPOO",
  "SHAPE",
  "SHARE",
  "SHAVE",
  "SHE",
  "SHEEP",
  "SHELF",
  "SHINE",
  "SHIRT",
  "SHOCK",
  "SHOES",
  "SHOOT",
  "SHOP",
  "SHOPPING",
  "SHORT",
  "SHOULD",
  "SHOULDER",
  "SHOUT",
  "SHOVEL",
  "SHOW",
  "SHOWER",
  "SHRIMP",
  "SHY",
  "SICK",
  "SIDE",
  "SIGN",
  "SIGN LANGUAGE",
  "SILENT",
  "SILLY",
  "SILVER",
  "SIMILAR",
  "SIMPLE",
  "SIN",
  "SINCE",
  "SING",
  "SINGER",
  "SINGLE",
  "SIREN",
  "SISTER",
  "SIT",
  "SITUATION",
  "SIX",
  "SIXTEEN",
  "SIZE",
  "SKATE",
  "SKELETON",
  "SKETCH",
  "SKI",
  "SKILL",
  "SKIN",
  "SKINNY",
  "SKIP",
  "SKIRT",
  "SKUNK",
  "SKY",
  "SLAVE",
  "SLEEP",
  "SLEEPY",
  "SLICE",
  "SLIP",
  "SLOW",
  "SMALL",
  "SMART",
  "SMELL",
  "SMILE",
  "SMOKING",
  "SMOOTH",
  "SNACK",
  "SNAKE",
  "SNEEZE",
  "SNOB",
  "SNOW",
  "SNOWMAN",
  "SOAP",
  "SOCCER",
  "SOCIETY",
  "SOCKS",
  "SODA",
  "SOFA",
  "SOFT",
  "SOLDIER",
  "SOLID",
  "SOLVE",
  "SOME",
  "SOMEDAY",
  "SOMEONE",
  "SOMETHING",
  "SOMETIMES",
  "SOMEWHERE",
  "SON",
  "SONG",
  "SOON",
  "SORE THROAT",
  "SORRY",
  "SOUL",
  "SOUND",
  "SOUP",
  "SOUR",
  "SOUTH",
  "SOUTH AMERICA",
  "SPAIN",
  "SPANISH",
  "SPEAK",
  "SPECIAL",
  "SPECIFIC",
  "SPEECH",
  "SPEED",
  "SPELL",
  "SPIDER",
  "SPILL",
  "SPIN",
  "SPIRIT",
  "SPIT",
  "SPOON",
  "SPRAY",
  "SPREAD",
  "SPRING",
  "SPRINT",
  "SQUARE",
  "SQUEEZE",
  "SQUIRREL",
  "STADIUM",
  "STAFF",
  "STAIRS",
  "STAMP",
  "STAND",
  "STANDARD",
  "STAR",
  "STARE",
  "START",
  "STATISTICS",
  "STAY",
  "STEAL",
  "STEEL",
  "STEPFATHER",
  "STICKY",
  "STILL",
  "STING",
  "STINK",
  "STIR",
  "STITCH",
  "STOMACH",
  "STOP",
  "STORE",
  "STORY",
  "STRAIGHT",
  "STRANGE",
  "STRAW",
  "STRAWBERRY",
  "STREET",
  "STRESS",
  "STRETCH",
  "STRICT",
  "STRONG",
  "STRUCTURE",
  "STRUGGLE",
  "STUBBORN",
  "STUCK",
  "STUDENT",
  "STUDY",
  "STUPID",
  "SUBTRACT",
  "SUBWAY",
  "SUE",
  "SUFFER",
  "SUGAR",
  "SUGGEST",
  "SUMMER",
  "SUMMON",
  "SUN",
  "SUNDAY",
  "SUNRISE",
  "SUNSET",
  "SUNSHINE",
  "SUPERMAN",
  "SUPPORT",
  "SUPPOSE",
  "SURE",
  "SURFACE",
  "SURGEON",
  "SURGERY",
  "SURPRISE",
  "SURRENDER",
  "SUSPECT",
  "SUSPEND",
  "SWALLOW",
  "SWEATER",
  "SWEDEN",
  "SWEEP",
  "SWEET",
  "SWEETHEART",
  "SWIM",
  "SWIMMING",
  "SWIMSUIT",
  "SWING",
  "SWITZERLAND",
  "SYMBOL",
  "SYMPATHY",
  "T",
  "TABLE",
  "TAKE",
  "TAKE TURNS",
  "TAKE UP",
  "TALE",
  "TALENT",
  "TALK",
  "TALL",
  "TAN",
  "TASTE",
  "TEA",
  "TEACH",
  "TEACHER",
  "TEAM",
  "TEASE",
  "TECHNOLOGY",
  "TEETH",
  "TELEPHONE",
  "TELESCOPE",
  "TELEVISION",
  "TELL",
  "TEMPERATURE",
  "TEMPLE",
  "TEMPT",
  "TEN",
  "TEND",
  "TENDER",
  "TENNIS",
  "TENT",
  "TERRIBLE",
  "TEST",
  "TESTIFY",
  "TEXAS",
  "TEXT",
  "THAILAND",
  "THAN",
  "THANK YOU",
  "THANKFUL",
  "THANKSGIVING",
  "THAT",
  "THEATER",
  "THEIR",
  "THEM",
  "THEME",
  "THEMSELVES",
  "THEN",
  "THEORY",
  "THERAPY",
  "THERE",
  "THEREFORE",
  "THERMOMETER",
  "THEY",
  "THICK",
  "THIN",
  "THING",
  "THINK",
  "THIRD",
  "THIRSTY",
  "THIS",
  "THOUSAND",
  "THREE",
  "THRILL",
  "THROAT",
  "THROUGH",
  "THROW",
  "THURSDAY",
  "TICKET",
  "TIE",
  "TIGER",
  "TIME",
  "TIPTOE",
  "TIRED",
  "TISSUE",
  "TITLE",
  "TO",
  "TOAST",
  "TOBACCO",
  "TODAY",
  "TOGETHER",
  "TOILET",
  "TOILET PAPER",
  "TOLERATE",
  "TOMATO",
  "TOMORROW",
  "TONGUE",
  "TONIGHT",
  "TOOTH",
  "TOOTHBRUSH",
  "TOP",
  "TOPIC",
  "TORNADO",
  "TORTURE",
  "TOTAL",
  "TOUCH",
  "TOUGH",
  "TOURNAMENT",
  "TOWEL",
  "TOWER",
  "TOWN",
  "TRADE",
  "TRADITION",
  "TRAFFIC",
  "TRAIN",
  "TRANQUIL",
  "TRANSFER",
  "TRANSFORM",
  "TRANSLATE",
  "TRAVEL",
  "TREE",
  "TRIANGLE",
  "TRIP",
  "TROPHY",
  "TROUBLE",
  "TRUCK",
  "TRUE",
  "TRUST",
  "TRUTH",
  "TRY",
  "TUESDAY",
  "TURKEY",
  "TURN",
  "TURTLE",
  "TUTOR",
  "TV",
  "TWIN",
  "TWO",
  "TYPE",
  "U",
  "UGLY",
  "UMBRELLA",
  "UNCLE",
  "UNDER",
  "UNDERSTAND",
  "UNDERWEAR",
  "UNIQUE",
  "UNITED STATES",
  "UNIVERSITY",
  "UNTIL",
  "UP",
  "UPSET",
  "UPSTAIRS",
  "USE",
  "V",
  "VACANT",
  "VACATION",
  "VAGUE",
  "VALLEY",
  "VALUE",
  "VAMPIRE",
  "VEGETABLE",
  "VERB",
  "VERY",
  "VICE PRESIDENT",
  "VIEWPOINT",
  "VIOLIN",
  "VISIT",
  "VISITOR",
  "VISUALIZE",
  "VLOG",
  "VOCABULARY",
  "VOICE",
  "VOLLEYBALL",
  "VOLUNTEER",
  "VOMIT",
  "VOTE",
  "W",
  "WAIT",
  "WAITER",
  "WAKE UP",
  "WALK",
  "WALL",
  "WALLET",
  "WANDER",
  "WANT",
  "WAR",
  "WARM",
  "WARN",
  "WASH",
  "WASH FACE",
  "WASHINGTON",
  "WASTE",
  "WATCH",
  "WATER",
  "WATERFALL",
  "WATERMELON",
  "WAY",
  "WE",
  "WEAK",
  "WEAR",
  "WEATHER",
  "WEDDING",
  "WEDNESDAY",
  "WEEK",
  "WEEKEND",
  "WEEKLY",
  "WEIGH",
  "WEIGHT",
  "WEIRD",
  "WELCOME",
  "WEST",
  "WET",
  "WHALE",
  "WHAT",
  "WHATEVER",
  "WHEELCHAIR",
  "WHEN",
  "WHERE",
  "WHICH",
  "WHILE",
  "WHISTLE",
  "WHITE",
  "WHO",
  "WHY",
  "WIDE",
  "WIFE",
  "WILL",
  "WILLING",
  "WIN",
  "WIND",
  "WINDOW",
  "WINE",
  "WINTER",
  "WISH",
  "WITH",
  "WITHIN",
  "WITHOUT",
  "WITNESS",
  "WOLF",
  "WOMAN",
  "WONDER",
  "WONDERFUL",
  "WOOD",
  "WORD",
  "WORK",
  "WORKER",
  "WORKSHOP",
  "WORLD",
  "WORM",
  "WORRY",
  "WORSE",
  "WORTHLESS",
  "WOW",
  "WRAP",
  "WRENCH",
  "WRISTWATCH",
  "WRITE",
  "WRONG",
  "YEAR",
  "YELLOW",
  "YES",
  "YESTERDAY",
  "YOU",
  "YOUNG",
  "YOUR",
  "YOURSELF",
  "ZERO"
];

// public/models/rsl1000-slovo/labels.json
var labels_default2 = [
  "\u0401",
  "\u0410",
  "\u0420",
  "\u0415",
  "\u0427",
  "\u041B",
  "\u0426",
  "\u0421",
  "\u0419",
  "\u0417",
  "\u042C",
  "\u042F",
  "\u0411",
  "\u0429",
  "\u0423",
  "\u042B",
  "\u0414",
  "\u0424",
  "\u0422",
  "\u042A",
  "\u041E",
  "\u041C",
  "\u041F",
  "\u0425",
  "\u042D",
  "\u041D",
  "\u0412",
  "\u042E",
  "\u0428",
  "\u0416",
  "\u0413",
  "\u041A",
  "\u0418",
  "\u043A\u043E\u0437\u0435\u043B",
  "\u0433\u043D\u0435\u0437\u0434\u043E",
  "\u0432\u043E\u0439",
  "\u043A\u0440\u0435\u0432\u0435\u0442\u043A\u0430",
  "\u0431\u0435\u0433\u0435\u043C\u043E\u0442",
  "\u043D\u0430\u0448\u0435\u0441\u0442\u0432\u0438\u0435",
  "\u043B\u0438\u0441\u0430",
  "\u0434\u0438\u043D\u043E\u0437\u0430\u0432\u0440",
  "\u043F\u0435\u0440\u043E",
  "\u043A\u0440\u043E\u043A\u043E\u0434\u0438\u043B",
  "\u043B\u0435\u0442\u0443\u0447\u0430\u044F \u043C\u044B\u0448\u044C",
  "\u0434\u0438\u043A\u043E\u0435 \u0436\u0438\u0432\u043E\u0442\u043D\u043E\u0435",
  "\u043F\u043E\u043F\u0443\u0433\u0430\u0439",
  "\u0435\u0436\u0438\u043A",
  "\u0432\u043E\u043B\u043A",
  "\u043E\u0432\u0446\u0430",
  "\u043F\u0435\u0442\u0443\u0445",
  "\u0431\u0435\u043B\u043A\u0430",
  "\u043F\u0438\u043D\u0433\u0432\u0438\u043D",
  "\u043F\u043E\u043C\u0435\u0441\u044C",
  "\u043E\u0441\u0435\u043B",
  "\u0434\u044F\u0442\u0435\u043B",
  "\u0432\u043E\u0440\u043E\u0442\u043D\u0438\u043A",
  "\u0430\u043B\u043B\u0438\u0433\u0430\u0442\u043E\u0440",
  "\u043A\u043E\u0448\u043A\u0430",
  "\u0440\u043E\u0433\u0430",
  "\u043B\u043E\u0448\u0430\u0434\u044C",
  "\u0436\u0438\u0440\u0430\u0444",
  "\u0432\u043E\u043B",
  "\u043D\u0430\u0441\u0435\u043B\u044F\u0442\u044C",
  "\u0432\u0435\u0440\u0431\u043B\u044E\u0434",
  "\u043A\u043E\u0437\u0430",
  "\u043F\u043E\u043B\u0437\u0430\u043D\u044C\u0435",
  "\u0431\u0430\u0431\u043E\u0447\u043A\u0430",
  "\u043A\u043B\u044E\u0432",
  "\u0441\u043E\u0431\u0430\u043A\u0430",
  "\u043A\u0440\u043E\u043B\u0438\u043A",
  "\u043F\u0430\u0443\u043A",
  "\u0432\u043E\u0434\u043E\u043F\u043B\u0430\u0432\u0430\u044E\u0449\u0435\u0435",
  "\u043D\u043E\u0441\u043E\u0440\u043E\u0433",
  "\u043C\u044B\u0448\u044C",
  "\u0437\u0432\u0435\u0440\u044C",
  "\u043F\u043B\u0430\u0432\u043D\u0438\u043A",
  "\u043F\u0430\u0443\u0447\u044C\u044F \u0441\u0435\u0442\u044C",
  "\u0436\u0438\u0432\u043E\u0442\u043D\u043E\u0435",
  "\u043B\u0435\u0432",
  "\u0442\u0438\u0433\u0440",
  "\u043C\u0438\u0433\u0440\u0430\u0446\u0438\u044F",
  "\u043A\u043E\u043F\u044B\u0442\u043E",
  "\u0437\u0443\u0431\u044B",
  "\u043A\u043E\u0433\u043E\u0442\u044C",
  "\u0440\u044B\u0431\u0430",
  "\u043B\u043E\u0441\u044C",
  "\u043F\u0447\u0435\u043B\u0430",
  "\u043F\u0442\u0438\u0446\u0430",
  "\u043A\u043E\u043C\u0430\u0440",
  "\u0437\u043C\u0435\u044F",
  "\u0433\u0430\u0432\u043A\u0430\u043D\u044C\u0435",
  "\u0431\u044B\u043A",
  "\u0437\u043E\u043E\u043F\u0430\u0440\u043A",
  "\u043A\u043B\u0435\u0432\u0430\u0442\u044C",
  "\u0430\u043A\u0443\u043B\u0430",
  "\u0440\u044B\u0447\u0430\u0442\u044C",
  "\u043F\u0430\u043D\u0434\u0430",
  "\u043A\u0440\u044B\u0441\u0430",
  "\u043E\u043B\u0435\u043D\u044C",
  "\u0434\u0435\u043B\u0430\u0442\u044C \u0432\u044B\u0432\u043E\u0434\u044B",
  "\u043E\u0440\u0435\u043B",
  "\u043B\u0435\u0431\u0435\u0434\u044C",
  "\u0440\u044B\u0447\u0430\u043D\u0438\u0435",
  "\u043C\u0435\u0434\u0432\u0435\u0434\u044C",
  "\u0441\u043B\u043E\u043D",
  "\u0434\u0435\u043B\u044C\u0444\u0438\u043D",
  "\u043F\u0430\u0432\u043B\u0438\u043D",
  "\u0432\u0438\u043B\u044F\u0442\u044C",
  "\u0441\u043E\u0431\u0430\u0447\u0438\u0439 \u0434\u043E\u043C\u0438\u043A",
  "\u0434\u043E\u043C\u0430\u0448\u043D\u0435\u0435 \u0436\u0438\u0432\u043E\u0442\u043D\u043E\u0435",
  "\u043A\u0443\u0440\u0438\u0446\u0430",
  "\u043C\u0435\u0434\u0443\u0437\u0430",
  "\u043A\u043B\u0435\u0442\u043A\u0430",
  "\u0441\u0432\u0438\u043D\u044C\u044F",
  "\u043B\u044F\u0433\u0443\u0448\u043A\u0430",
  "\u0433\u043E\u043B\u043E\u0432\u0430",
  "\u043A\u043E\u0440\u043C \u0434\u043B\u044F \u0434\u043E\u043C\u0430\u0448\u043D\u0438\u0445 \u0436\u0438\u0432\u043E\u0442\u043D\u044B\u0445",
  "\u043A\u043E\u0440\u043E\u0432\u0430",
  "\u043E\u0431\u0435\u0437\u044C\u044F\u043D\u0430",
  "\u0441\u043E\u0442\u044B",
  "\u043A\u0440\u044B\u043B\u043E",
  "\u0437\u0430\u044F\u0446",
  "\u043F\u0440\u0438\u0440\u0443\u0447\u0435\u043D\u043D\u044B\u0439",
  "\u043F\u043E\u0432\u0435\u0440\u0445\u043D\u043E\u0441\u0442\u043D\u044B\u0439",
  "\u0438\u043D\u0442\u0435\u043B\u043B\u0435\u043A\u0442\u0443\u0430\u043B\u044C\u043D\u044B\u0439",
  "\u0437\u0430\u0441\u0442\u0435\u043D\u0447\u0438\u0432\u044B\u0439",
  "\u0434\u043E\u0431\u0440\u044B\u0439",
  "\u0438\u0441\u0442\u0435\u0440\u0438\u043A",
  "\u0430\u043D\u0438\u043C\u0430\u0442\u043E\u0440",
  "\u043A\u0440\u043E\u0442\u043E\u0441\u0442\u044C",
  "\u0430\u0434\u0430\u043F\u0442\u0438\u0432\u043D\u044B\u0439",
  "\u0430\u043C\u0431\u0438\u0446\u0438\u043E\u0437\u043D\u044B\u0439",
  "\u043F\u0440\u043E\u043D\u044B\u0440\u0430",
  "\u0441\u043A\u0443\u0447\u043D\u044B\u0439",
  "\u0433\u043E\u0440\u0434\u044B\u0439",
  "\u043E\u0434\u0430\u0440\u0435\u043D\u043D\u044B\u0439",
  "\u043F\u0440\u0430\u0433\u043C\u0430\u0442\u0438\u0447\u043D\u044B\u0439",
  "\u0438\u0441\u043F\u043E\u0440\u0447\u0435\u043D\u043D\u044B\u0439",
  "\u043D\u0435\u0436\u043D\u044B\u0439",
  "\u043B\u044E\u0431\u043E\u043F\u044B\u0442\u043D\u044B\u0439",
  "\u0433\u0435\u043D\u0438\u0439",
  "\u0440\u0430\u0441\u0441\u0435\u044F\u043D\u043D\u044B\u0439",
  "\u043D\u0435\u043F\u043E\u0441\u043B\u0443\u0448\u043D\u044B\u0439",
  "\u043D\u0430\u0438\u0432\u043D\u044B\u0439",
  "\u043E\u0441\u0442\u0440\u044B\u0439",
  "\u0432\u0435\u0436\u043B\u0438\u0432\u044B\u0439",
  "\u043E\u0442\u043B\u0438\u0447\u043D\u044B\u0439",
  "\u0441\u043C\u0435\u043B\u043E\u0441\u0442\u044C",
  "\u043F\u0440\u0430\u0432\u0448\u0430",
  "\u0440\u0430\u0437\u0443\u043C\u043D\u044B\u0439",
  "\u043B\u0435\u043D\u0438\u0432\u044B\u0439",
  "\u0434\u0435\u0442\u0441\u043A\u0438\u0439",
  "\u0440\u0435\u0431\u044F\u0447\u0435\u0441\u043A\u0438\u0439",
  "\u0441\u0442\u043E\u0439\u043A\u043E\u0441\u0442\u044C",
  "\u0443\u0432\u0435\u0440\u0435\u043D\u043D\u044B\u0439",
  "\u043E\u0431\u044B\u0447\u043D\u044B\u0439",
  "\u043C\u0438\u043B\u0435\u043D\u044C\u043A\u0438\u0439",
  "\u043E\u0441\u0442\u0440\u043E\u0443\u043C\u0438\u0435",
  "\u043F\u043E\u0441\u043B\u0443\u0448\u043D\u044B\u0439",
  "\u043D\u0435\u0432\u0438\u043D\u043E\u0432\u043D\u044B\u0439",
  "\u043E\u043F\u044B\u0442\u043D\u044B\u0439",
  "\u0438\u043D\u0438\u0446\u0438\u0430\u0442\u0438\u0432\u0430",
  "\u0442\u0449\u0435\u0441\u043B\u0430\u0432\u043D\u044B\u0439",
  "\u0434\u043E\u043C\u0438\u043D\u0430\u043D\u0442\u043D\u044B\u0439",
  "\u043D\u0430\u0431\u043B\u044E\u0434\u0430\u0442\u0435\u043B\u044C\u043D\u043E\u0441\u0442\u044C",
  "\u0441\u0438\u043B\u044C\u043D\u044B\u0439",
  "\u0432\u0440\u0435\u0434\u043D\u044B\u0439; \u043E\u0437\u043E\u0440\u043D\u043E\u0439",
  "\u043D\u0435\u043B\u043E\u0432\u043A\u0438\u0439; \u043D\u0435\u0443\u043A\u043B\u044E\u0436\u0438\u0439",
  "\u0432\u0435\u0440\u043D\u044B\u0439",
  "\u043E\u0441\u043E\u0431\u0435\u043D\u043D\u044B\u0439",
  "\u043C\u044F\u0442\u0435\u0436\u043D\u044B\u0439",
  "\u0436\u0435\u0441\u0442\u043E\u043A\u0438\u0439",
  "\u0437\u0440\u0435\u043B\u0438\u0449\u043D\u044B\u0439",
  "\u0441\u0442\u0440\u043E\u0433\u0438\u0439",
  "\u0437\u043B\u043E\u0431\u043D\u044B\u0439",
  "\u043D\u0435\u0440\u0430\u0434\u0438\u0432\u044B\u0439",
  "\u043B\u043E\u0433\u0438\u0447\u043D\u044B\u0439",
  "\u0442\u043E\u0440\u0436\u0435\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0439",
  "\u0432\u0440\u0430\u0436\u0434\u0435\u0431\u043D\u044B\u0439",
  "\u043F\u043E\u043B\u0443\u0447\u0430\u044E\u0449\u0438\u0439 \u0443\u0434\u043E\u0432\u043E\u043B\u044C\u0441\u0442\u0432\u0438\u0435",
  "\u043F\u043E\u0442\u0440\u044F\u0441\u0430\u044E\u0449\u0438\u0439",
  "\u0434\u043E\u043C\u0438\u043D\u0438\u0440\u0443\u044E\u0449\u0438\u0439",
  "\u0436\u0430\u0434\u043D\u044B\u0439",
  "\u0443\u0433\u0440\u044E\u043C\u044B\u0439",
  "\u0442\u0440\u0443\u0441",
  "\u0436\u0451\u0441\u0442\u043A\u0438\u0439",
  "\u043F\u043E\u0434\u043B\u0438\u043D\u043D\u044B\u0439",
  "\u043C\u0438\u043B\u043E\u0441\u0435\u0440\u0434\u043D\u044B\u0439",
  "\u043C\u043E\u0434\u043D\u044B\u0439",
  "\u043E\u0441\u0442\u043E\u0440\u043E\u0436\u043D\u044B\u0439",
  "\u043D\u0435\u0443\u0434\u043E\u0431\u043D\u043E",
  "\u043D\u0435\u0434\u043E\u0431\u0440\u044B\u0439",
  "\u043A\u0440\u0430\u0441\u0438\u0432\u044B\u0439",
  "\u0436\u0430\u0434\u043D\u043E\u0441\u0442\u044C",
  "\u0432\u044B\u0441\u043E\u043A\u043E\u043C\u0435\u0440\u043D\u044B\u0439",
  "\u043F\u0440\u0438\u043B\u0438\u0447\u043D\u044B\u0439",
  "\u0438\u0441\u043A\u0440\u0435\u043D\u043D\u0438\u0439",
  "\u0430\u043A\u043A\u0443\u0440\u0430\u0442\u043D\u044B\u0439",
  "\u043B\u0438\u0446\u0435\u043C\u0435\u0440\u043D\u044B\u0439",
  "\u043F\u043E\u043B\u043E\u0436\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0439",
  "\u0433\u0440\u0443\u0431\u044B\u0439",
  "\u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0439",
  "\u043E\u0442\u0432\u0440\u0430\u0442\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0439",
  "\u0441\u0442\u0440\u0430\u043D\u043D\u044B\u0439",
  "\u0433\u043B\u0443\u043F\u044B\u0439",
  "\u0430\u0434\u0430\u043F\u0442\u0438\u0432\u043D\u043E\u0435 \u043F\u043E\u0432\u0435\u0434\u0435\u043D\u0438\u0435",
  "\u043E\u0442\u0440\u0438\u0446\u0430\u0442\u0435\u043B\u044C\u043D\u044B\u0439",
  "\u043E\u0436\u0438\u0432\u043B\u0435\u043D\u043D\u044B\u0439",
  "\u0430\u0434\u0430\u043F\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C",
  "\u043E\u0431\u044A\u0435\u043A\u0442\u0438\u0432\u043D\u044B\u0439",
  "\u0430\u0433\u0440\u0435\u0441\u0441\u0438\u0432\u043D\u044B\u0439",
  "\u043F\u0440\u0435\u0434\u0443\u0441\u043C\u043E\u0442\u0440\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0439",
  "\u043D\u0435\u0434\u043E\u0432\u043E\u043B\u044C\u043D\u044B\u0439",
  "\u043C\u0443\u0434\u0440\u044B\u0439",
  "\u043F\u0440\u0438\u0447\u0438\u043D\u044F\u0442\u044C \u0440\u0435\u0437\u043A\u0443\u044E \u0431\u043E\u043B\u044C",
  "\u0442\u0430\u043B\u0430\u043D\u0442",
  "\u043C\u0443\u0436\u0435\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0441\u0442\u044C",
  "\u043D\u0435\u043F\u0440\u0438\u044F\u0442\u043D\u044B\u0439",
  "\u0441\u043C\u0435\u0448\u043D\u043E\u0439",
  "\u0437\u0430\u043F\u0430\u0441\u043B\u0438\u0432\u044B\u0439",
  "\u043C\u0438\u043B\u044B\u0439",
  "\u0442\u0440\u0443\u0441\u043B\u0438\u0432\u043E",
  "\u043E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u043D\u044B\u0439",
  "\u0432\u0435\u0441\u0435\u043B\u044B\u0439",
  "\u0434\u0440\u0443\u0436\u0435\u043B\u044E\u0431\u043D\u044B\u0439",
  "\u043D\u0430\u0445\u0430\u043B\u044C\u043D\u044B\u0439",
  "\u043B\u0438\u0447\u043D\u044B\u0435 \u043A\u0430\u0447\u0435\u0441\u0442\u0432\u0430",
  "\u0431\u0435\u0441\u043F\u043E\u043A\u043E\u044F\u0449\u0438\u0439",
  "\u043D\u0430\u0433\u043B\u043E\u0441\u0442\u044C",
  "\u0437\u043B\u043E",
  "\u043F\u0440\u043E\u0434\u0443\u043C\u0430\u043D\u043D\u044B\u0439",
  "\u0430\u043A\u0442\u0438\u0432\u043D\u044B\u0439",
  "\u0431\u0440\u044E\u0437\u0436\u0430\u0442\u044C",
  "\u0441\u043A\u0440\u043E\u043C\u043D\u044B\u0439",
  "\u043E\u0440\u0430\u043D\u0436\u0435\u0432\u044B\u0439",
  "\u043E\u0441\u043D\u043E\u0432\u043D\u043E\u0439 \u0446\u0432\u0435\u0442",
  "\u0431\u043B\u0435\u0434\u043D\u044B\u0439",
  "\u0442\u0451\u043C\u043D\u044B\u0439",
  "\u0441\u0435\u0440\u0435\u0431\u0440\u043E",
  "\u043D\u0435\u0440\u0430\u0441\u043A\u0440\u0430\u0448\u0435\u043D\u043D\u044B\u0439",
  "\u0440\u043E\u0437\u043E\u0432\u044B\u0439",
  "\u0446\u0432\u0435\u0442\u043E\u0432\u043E\u0439 \u043E\u0442\u0442\u0435\u043D\u043E\u043A",
  "\u043F\u0440\u043E\u0437\u0440\u0430\u0447\u043D\u044B\u0439",
  "\u043E\u0442\u0442\u0435\u043D\u043E\u043A",
  "\u043A\u043E\u0440\u0438\u0447\u043D\u0435\u0432\u044B\u0439",
  "\u0431\u0435\u0436\u0435\u0432\u044B\u0439",
  "\u043D\u0435\u043F\u0440\u043E\u0437\u0440\u0430\u0447\u043D\u043E\u0441\u0442\u044C",
  "\u0446\u0432\u0435\u0442",
  "\u043A\u0440\u0430\u0441\u043D\u043E\u0432\u0430\u0442\u044B\u0439",
  "\u0444\u0438\u043E\u043B\u0435\u0442\u043E\u0432\u044B\u0439",
  "\u0436\u0435\u043B\u0442\u044B\u0439",
  "\u0442\u0435\u043C\u043D\u043E\u0442\u0430",
  "\u043A\u0440\u0430\u0441\u043D\u044B\u0439",
  "\u0437\u043E\u043B\u043E\u0442\u043E\u0439",
  "\u0447\u0435\u0440\u043D\u044B\u0439",
  "\u0440\u043E\u0437\u043E\u0432\u0430\u0442\u043E-\u043B\u0438\u043B\u043E\u0432\u044B\u0439",
  "\u0441\u0435\u0440\u044B\u0439",
  "\u0441\u0438\u043D\u0438\u0439",
  "\u0437\u0435\u043B\u0451\u043D\u044B\u0439",
  "\u0431\u0435\u043B\u044B\u0439",
  "\u0433\u0440\u0443\u0441\u0442\u043D\u044B\u0439",
  "\u043F\u043E\u0434\u0430\u0432\u043B\u0435\u043D\u043D\u044B\u0439",
  "\u043E\u0448\u0435\u043B\u043E\u043C\u0438\u0442\u044C",
  "\u043D\u0435\u0440\u0432\u043D\u044B\u0439",
  "\u043D\u0430\u043F\u0440\u044F\u0436\u0435\u043D\u0438\u0435",
  "\u043F\u0440\u0435\u0434\u0430\u043D\u043D\u044B\u0439",
  "\u043C\u0443\u0440\u0430\u0448\u043A\u0438",
  "\u043E\u0431\u043B\u0435\u0433\u0447\u0435\u043D\u0438\u0435",
  "\u043E\u0436\u0438\u0434\u0430\u0442\u044C",
  "\u0437\u0430\u0432\u0438\u0441\u0442\u044C",
  "\u0436\u0430\u0436\u0434\u0430",
  "\u0441\u043B\u0430\u0431\u044B\u0439",
  "\u043E\u0442\u043D\u043E\u0448\u0435\u043D\u0438\u0435",
  "\u043E\u0442\u0447\u0430\u044F\u0442\u044C\u0441\u044F",
  "\u043F\u0435\u0447\u0430\u043B\u044C",
  "\u043E\u0437\u0430\u0431\u043E\u0447\u0435\u043D\u043D\u044B\u0439",
  "\u0441\u0442\u0440\u0430\u0445",
  "\u0438\u0441\u043F\u0443\u0433\u0430\u043D\u043D\u044B\u0439",
  "\u043D\u0430\u043F\u0443\u0433\u0430\u043D\u043D\u044B\u0439",
  "\u0440\u0430\u0437\u0440\u044B\u0434\u0430\u0442\u044C\u0441\u044F",
  "\u0437\u043B\u043E\u0441\u0442\u044C",
  "\u043E\u0442\u0432\u0440\u0430\u0449\u0435\u043D\u0438\u0435",
  "\u0441\u043E\u0447\u0443\u0432\u0441\u0442\u0432\u0438\u0435",
  "\u043D\u0435\u0443\u0434\u043E\u0431\u0441\u0442\u0432\u043E",
  "\u0441\u0430\u043C\u043E\u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430",
  "\u0431\u044B\u0442\u044C \u043F\u043E\u0442\u0440\u044F\u0441\u0435\u043D\u043D\u044B\u043C",
  "\u0434\u043E\u0432\u0435\u0440\u044F\u0442\u044C",
  "\u0441\u043A\u043E\u0440\u0431\u0435\u0442\u044C",
  "\u0441\u043C\u0443\u0449\u0435\u043D\u043D\u044B\u0439",
  "\u0436\u0435\u043B\u0430\u0442\u044C",
  "\u0432\u0441\u043A\u0440\u0443\u0436\u0438\u0442\u044C",
  "\u0441\u0430\u043C\u043E\u0430\u043D\u0430\u043B\u0438\u0437",
  "\u0436\u0435\u043B\u0430\u043D\u0438\u0435",
  "\u0438\u043C\u043F\u0443\u043B\u044C\u0441",
  "\u043F\u0440\u0435\u0437\u0440\u0435\u043D\u0438\u0435",
  "\u0440\u0430\u0437\u044A\u044F\u0440\u0435\u043D\u043D\u044B\u0439",
  "\u0441\u0430\u043C\u043E\u0432\u043E\u0441\u043F\u0440\u0438\u044F\u0442\u0438\u0435",
  "\u0431\u0435\u0441\u043F\u043E\u043A\u043E\u0438\u0442\u044C\u0441\u044F",
  "\u0432\u043E\u0437\u0440\u0430\u0434\u043E\u0432\u0430\u0442\u044C\u0441\u044F",
  "\u043F\u043E\u0434\u043E\u0437\u0440\u0435\u0432\u0430\u0442\u044C",
  "\u0442\u0435\u0440\u043F\u0435\u0442\u044C",
  "\u0432\u043B\u044E\u0431\u0438\u0442\u044C\u0441\u044F",
  "\u0432\u043E\u0441\u0445\u0438\u0449\u0430\u0442\u044C\u0441\u044F",
  "\u043D\u0440\u0430\u0432\u0438\u0442\u044C\u0441\u044F",
  "\u0437\u043B\u043E\u0439",
  "\u0440\u0430\u0441\u0441\u0442\u0440\u043E\u0435\u043D\u043D\u044B\u0439",
  "\u0440\u0430\u0441\u0441\u043B\u0430\u0431\u043B\u0435\u043D\u0438\u0435",
  "\u0436\u0443\u0442\u043A\u0438\u0439",
  "\u043D\u0435 \u0432\u044B\u043D\u043E\u0441\u0438\u0442\u044C",
  "\u0441\u043F\u043E\u043A\u043E\u0439\u043D\u044B\u0439",
  "\u0433\u043D\u0435\u0432",
  "\u0441\u0430\u0440\u043A\u0430\u0437\u043C",
  "\u043E\u0442\u0432\u0430\u0436\u0438\u0442\u044C\u0441\u044F",
  "\u0441\u043E\u0436\u0430\u043B\u0435\u0442\u044C",
  "\u043B\u0435\u043D\u043D\u043E\u0441\u0442\u044C",
  "\u0440\u0430\u0441\u0441\u043B\u0430\u0431\u0438\u0442\u044C\u0441\u044F",
  "\u0438\u043D\u0442\u0435\u0440\u0435\u0441\u043D\u044B\u0439",
  "\u0441\u0430\u043C\u043E\u043E\u0441\u043E\u0437\u043D\u0430\u043D\u0438\u0435",
  "\u0432\u0435\u0441\u0435\u043D\u043D\u044F\u044F",
  "\u043D\u0435\u043D\u0430\u0432\u0438\u0434\u0435\u0442\u044C",
  "\u0434\u043E\u0431\u0440\u043E\u0442\u0430",
  "\u043E\u0442\u0447\u0430\u044F\u043D\u043D\u044B\u0439",
  "\u0441\u043E\u043C\u043D\u0435\u043D\u0438\u0435",
  "\u0441\u0442\u0440\u0430\u0448\u043D\u044B\u0439",
  "\u043F\u043E\u043A\u0430\u044F\u043D\u0438\u0435",
  "\u0438\u0441\u043F\u044B\u0442\u044B\u0432\u0430\u0442\u044C",
  "\u0441\u0447\u0430\u0441\u0442\u043B\u0438\u0432\u044B\u0439",
  "\u0438\u0441\u043F\u0443\u0433",
  "\u043F\u0440\u0435\u0434\u043F\u043E\u0447\u0438\u0442\u0430\u0442\u044C",
  "\u0434\u0438\u0441\u0442\u0440\u0435\u0441\u0441",
  "\u0432\u043E\u0437\u0431\u0443\u0436\u0434\u0435\u043D\u0438\u0435",
  "\u043D\u0435\u0441\u0447\u0430\u0441\u0442\u044C\u0435",
  "\u0434\u043E\u0432\u043E\u043B\u044C\u043D\u044B\u0439",
  "\u0431\u043B\u0430\u0433\u043E\u0434\u0430\u0440\u043D\u043E\u0441\u0442\u044C",
  "\u0433\u043E\u043B\u043E\u0434",
  "\u0438\u0437\u043D\u043E\u0448\u0435\u043D\u043D\u044B\u0439",
  "\u0441\u0447\u0430\u0441\u0442\u044C\u0435",
  "\u0440\u0430\u0434\u043E\u0441\u0442\u044C",
  "\u0441\u0442\u0440\u0430\u0434\u0430\u0442\u044C",
  "\u043C\u043E\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u0442\u044C",
  "\u0432\u0434\u043E\u0445\u043D\u043E\u0432\u043B\u044F\u0442\u044C",
  "\u043D\u0435\u043F\u0440\u0435\u043A\u043B\u043E\u043D\u043D\u044B\u0439",
  "\u0440\u0430\u0441\u0441\u0435\u0440\u0434\u0438\u0442\u044C\u0441\u044F",
  "\u0436\u0430\u043B\u043E\u0441\u0442\u044C",
  "\u0431\u0435\u0437\u0443\u043C\u043D\u043E",
  "\u0431\u0435\u0437\u0440\u0430\u0437\u043B\u0438\u0447\u0438\u0435",
  "\u0434\u043E\u0441\u0442\u0430\u0432\u043B\u044F\u0442\u044C \u0443\u0434\u043E\u0432\u043E\u043B\u044C\u0441\u0442\u0432\u0438\u0435",
  "\u0438\u0437\u043C\u043E\u0436\u0434\u0435\u043D\u043D\u044B\u0439",
  "\u0434\u043E\u0431\u0440\u043E\u043F\u043E\u0440\u044F\u0434\u043E\u0447\u043D\u043E\u0441\u0442\u044C",
  "\u043B\u044E\u0431\u043E\u0432\u043D\u044B\u0439",
  "\u043F\u043E\u0437\u043E\u0440",
  "\u0437\u0430\u0431\u043E\u0442\u0430",
  "\u0433\u043E\u0440\u0435",
  "\u0432\u043B\u044E\u0431\u043B\u0435\u043D\u043D\u044B\u0439",
  "\u0440\u044B\u0434\u0430\u0442\u044C",
  "\u0432\u0437\u0434\u0440\u0430\u0433\u0438\u0432\u0430\u0442\u044C",
  "\u0441\u0430\u043C\u043E\u043A\u043E\u043D\u0442\u0440\u043E\u043B\u044C",
  "\u043E\u0448\u0430\u0440\u0430\u0448\u0435\u043D\u043D\u044B\u0439",
  "\u043D\u0435\u0432\u0435\u0440\u0438\u0435",
  "\u043E\u0434\u0435\u0440\u0436\u0438\u043C\u044B\u0439",
  "\u0432\u0434\u043E\u0445\u043D\u043E\u0432\u0435\u043D\u0438\u0435",
  "\u0441\u0430\u043C\u043E\u043E\u0431\u043C\u0430\u043D",
  "\u043D\u0430\u0441\u043B\u0430\u0436\u0434\u0430\u0439\u0441\u044F",
  "\u0432\u043E\u0437\u0431\u0443\u0436\u0434\u0435\u043D\u043D\u044B\u0439",
  "\u043B\u044E\u0431\u0438\u0442\u044C",
  "\u0442\u0435\u0440\u043F\u0435\u043D\u0438\u0435",
  "\u043E\u0431\u043D\u0438\u043C\u0430\u0442\u044C",
  "\u0433\u043E\u0440\u044C\u043A\u0438\u0439",
  "\u043F\u0440\u0435\u0437\u0438\u0440\u0430\u0442\u044C",
  "\u0431\u0435\u0441\u043F\u043E\u043A\u043E\u0439\u0441\u0442\u0432\u043E",
  "\u0440\u0430\u0441\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u043E",
  "\u043D\u0430\u0434\u043E\u0435\u043B\u043E",
  "\u0441\u043B\u0430\u0431\u043E\u0441\u0442\u044C",
  "\u043F\u043E\u043A\u0440\u0430\u0441\u043D\u0435\u0442\u044C",
  "\u0433\u043E\u043B\u043E\u0434\u043D\u044B\u0439",
  "\u0440\u0430\u0437\u0433\u043D\u0435\u0432\u0430\u043D\u043D\u044B\u0439",
  "\u0440\u0435\u0432\u043D\u0438\u0432\u044B\u0439",
  "\u0440\u0430\u0437\u0434\u0440\u0430\u0436\u0430\u0442\u044C",
  "\u0441\u043C\u0438\u0440\u0438\u0442\u044C\u0441\u044F",
  "\u043E\u0431\u043C\u0430\u043D\u0447\u0438\u0432\u043E\u0441\u0442\u044C",
  "\u0441\u0430\u043C\u043E\u043C\u043D\u0435\u043D\u0438\u0435",
  "\u0436\u0430\u0436\u0434\u0443\u0449\u0438\u0439",
  "\u0432\u043E\u0437\u0431\u0443\u0436\u0434\u0430\u0442\u044C",
  "\u043D\u0430\u0434\u0435\u044F\u0442\u044C\u0441\u044F",
  "\u0431\u0435\u0441\u043F\u043E\u043A\u043E\u0439\u043D\u044B\u0439",
  "\u043C\u043E\u0442\u0438\u0432\u0430\u0446\u0438\u044F",
  "\u043F\u0440\u0435\u043D\u0435\u0431\u0440\u0435\u0436\u0435\u043D\u0438\u0435",
  "\u0431\u043B\u0430\u0433\u043E\u0433\u043E\u0432\u0435\u043D\u0438\u0435",
  "\u0441\u0443\u043C\u0430\u0442\u043E\u0445\u0430",
  "\u0433\u043E\u0440\u0435\u0432\u0430\u0442\u044C",
  "\u043D\u0435\u0443\u0432\u0430\u0436\u0435\u043D\u0438\u0435",
  "\u0441\u043E\u043C\u043D\u0435\u0432\u0430\u0442\u044C\u0441\u044F",
  "\u043D\u0440\u0430\u0432\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0441\u0442\u044C",
  "\u0433\u043E\u0440\u044E\u044E\u0449\u0438\u0439",
  "\u043D\u0430\u0434\u0435\u0436\u0434\u0430",
  "\u043E\u0434\u0438\u043D\u043E\u043A\u0438\u0439",
  "\u0434\u043E\u0432\u043E\u043B\u044C\u0441\u0442\u0432\u043E",
  "\u0430\u0433\u0440\u0435\u0441\u0441\u0438\u044F",
  "\u0441\u0442\u0440\u0430\u0434\u0430\u043D\u0438\u0435",
  "\u0431\u043B\u0430\u0433\u043E\u043F\u043E\u043B\u0443\u0447\u0438\u0435",
  "\u043B\u044E\u0431\u043E\u0432\u044C",
  "\u0431\u043E\u043B\u044C",
  "\u0441\u043A\u0443\u0447\u0430\u044E\u0449\u0438\u0439",
  "\u0434\u043E\u043C\u043E\u0433\u0430\u0442\u044C\u0441\u044F",
  "\u0440\u0430\u0437\u043E\u0447\u0430\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0439",
  "\u0434\u0440\u043E\u0436\u0430\u0442\u044C",
  "\u0442\u0430\u043A \u0441\u0435\u0431\u0435",
  "\u0441\u0442\u044B\u0434\u043D\u043E",
  "\u0432\u0438\u043D\u0430",
  "\u0432\u0435\u0441\u0451\u043B\u044B\u0439",
  "\u0441\u0442\u0440\u0430\u0441\u0442\u044C",
  "\u0440\u0430\u0434\u043E\u0441\u0442\u043D\u044B\u0439",
  "\u043E\u0431\u044A\u044F\u0442\u0438\u0435",
  "\u0441\u043E\u0436\u0430\u043B\u0435\u043D\u0438\u0435",
  "\u043E\u0431\u0435\u0441\u043F\u043E\u043A\u043E\u0435\u043D\u043D\u044B\u0439",
  "\u0440\u0432\u0435\u043D\u043E\u0441\u0442\u044C",
  "\u0433\u043E\u0440\u0434\u043E\u0441\u0442\u044C",
  "\u0432\u043D\u0443\u0442\u0440\u0435\u043D\u043D\u0435\u0435",
  "\u043E\u0434\u043D\u043E\u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E\u0441\u0442\u044C",
  "\u0432\u043E\u0441\u0445\u0438\u0449\u0435\u043D\u0438\u0435",
  "\u043F\u043E\u0434\u043D\u043E\u0441",
  "\u043A\u0430\u0444\u0435",
  "\u043B\u0438\u0442\u044C",
  "\u043E\u0442\u043A\u0443\u043F\u043E\u0440\u0438\u0432\u0430\u0442\u044C",
  "\u0435\u0441\u0442\u044C",
  "\u0437\u0430\u043A\u0443\u0441\u043A\u0430 \u043F\u0435\u0440\u0435\u0434 \u0435\u0434\u043E\u0439",
  "\u043A\u043E\u0440\u043C\u0438\u0442\u044C",
  "\u043E\u043A\u0443\u043D\u0430\u0442\u044C",
  "\u0431\u0443\u0442\u044B\u043B\u043A\u0430",
  "\u0436\u0435\u0432\u0430\u0442\u044C",
  "\u0432\u043A\u0443\u0441\u043D\u044B\u0439",
  "\u0436\u0430\u0434\u043D\u043E \u0435\u0441\u0442\u044C",
  "\u043F\u0435\u0440\u0435\u0432\u0430\u0440\u0438\u0432\u0430\u0442\u044C",
  "MakDonalds",
  "\u043F\u0440\u0435\u0434\u043B\u043E\u0436\u0438\u0442\u044C \u0442\u043E\u0441\u0442",
  "\u0430\u043B\u043B\u0435\u0440\u0433\u0438\u044F \u043D\u0430 \u0435\u0434\u0443",
  "\u043E\u0442\u043A\u0443\u0441\u044B\u0432\u0430\u043D\u0438\u0435",
  "\u043B\u0430\u043D\u0447",
  "\u043F\u043E\u043C\u043E\u0449\u043D\u0438\u043A \u043F\u043E\u0432\u0430\u0440\u0430",
  "\u043A\u0443\u0431\u043E\u043A",
  "\u043F\u043B\u0430\u0442\u0430 \u0437\u0430 \u0432\u0445\u043E\u0434",
  "\u0440\u0435\u0437\u0435\u0440\u0432\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u0435; \u0431\u0440\u043E\u043D\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u0435",
  "\u0430\u043F\u043F\u0435\u0442\u0438\u0442",
  "\u043A\u0430\u0444\u0435\u0442\u0435\u0440\u0438\u0439",
  "\u043D\u0435\u0436\u043D\u044B\u0439, \u043C\u044F\u0433\u043A\u0438\u0439",
  "\u043F\u0438\u0440",
  "\u043F\u0440\u0438\u0435\u043C \u043F\u0438\u0449\u0438",
  "\u043E\u0431\u0435\u0434\u0430\u0442\u044C",
  "\u043A\u0443\u0441\u043E\u043A; \u0442\u043E\u043D\u043A\u0438\u043C\u0438 \u0441\u043B\u043E\u044F\u043C\u0438",
  "\u043F\u0438\u0442\u044C",
  "\u043A\u0440\u0443\u0436\u043A\u0430",
  "\u043A\u0443\u0441\u0430\u0442\u044C",
  "\u0432\u0438\u043B\u043A\u0430",
  "\u0434\u0435\u043B\u0430\u0442\u044C \u043C\u0435\u043B\u043A\u0438\u0439 \u0433\u043B\u043E\u0442\u043E\u043A",
  "\u0430\u0440\u043E\u043C\u0430\u0442\u043D\u044B\u0439",
  "\u0431\u0430\u043D\u043A\u0435\u0442",
  "\u0437\u0430\u0432\u0430\u0440\u043E\u0447\u043D\u044B\u0439 \u0447\u0430\u0439\u043D\u0438\u043A",
  "\u0433\u043B\u043E\u0442\u0430\u0442\u044C",
  "\u043A\u0443\u0432\u0448\u0438\u043D",
  "\u0440\u0435\u0441\u0442\u043E\u0440\u0430\u043D",
  "\u043F\u0435\u0440\u0435\u0432\u0430\u0440\u0438\u0432\u0430\u043D\u0438\u0435",
  "\u0433\u043B\u043E\u0442\u0430\u0442\u044C \u0436\u0430\u0434\u043D\u043E",
  "\u043E\u0444\u0438\u0446\u0438\u0430\u043D\u0442",
  "\u0437\u0430\u043A\u0430\u0437\u044B\u0432\u0430\u0442\u044C",
  "\u0436\u0435\u043D\u0441\u043A\u0438\u0439 \u0442\u0443\u0430\u043B\u0435\u0442",
  "\u043F\u043E\u0432\u0430\u0440",
  "\u043C\u0443\u0436\u0441\u043A\u043E\u0439 \u0442\u0443\u0430\u043B\u0435\u0442",
  "\u043D\u0430\u043A\u0440\u044B\u0432\u0430\u0442\u044C \u043D\u0430 \u0441\u0442\u043E\u043B",
  "\u0432\u043A\u0443\u0441",
  "\u043C\u0435\u0441\u0442\u043E \u0434\u043B\u044F \u043F\u0438\u043A\u043D\u0438\u043A\u0430",
  "\u0434\u0438\u0435\u0442\u0430",
  "\u043F\u0438\u0442\u044C\u0435\u0432\u0430\u044F \u0432\u043E\u0434\u0430",
  "\u041F\u0440\u043E\u0449\u0430\u043D\u0438\u0435",
  "\u0421 \u0434\u043D\u0435\u043C \u0440\u043E\u0436\u0434\u0435\u043D\u0438\u044F",
  "\u041F\u043E\u043A\u0430",
  "\u041F\u043E\u0437\u0432\u043E\u043D\u0438\u0442\u044C \u043D\u0430 \u0441\u0435\u0440\u0432\u0438\u0441",
  "\u041F\u0440\u0438\u0432\u0435\u0442!",
  "\u0414\u043E\u0431\u0440\u043E \u043F\u043E\u0436\u0430\u043B\u043E\u0432\u0430\u0442\u044C!",
  "\u0441\u043B\u043E\u0432\u043E",
  "\u043F\u043E\u043A\u0430 (\u0447\u0442\u043E)",
  "\u0432\u0435\u0440\u0438\u0442\u044C",
  "\u0438\u043D\u0430\u0447\u0435",
  "\u0438\u0441\u043A\u0430\u0442\u044C",
  "\u0447\u0435\u043C\u043E\u0434\u0430\u043D",
  "\u0441\u043B\u044B\u0448\u0430\u0442\u044C",
  "\u0432\u0440\u0435\u0434",
  "\u0434\u0435\u0441\u044F\u0442\u044C",
  "\u043F\u043E\u0447\u0432\u0430",
  "\u0441\u0442\u043E",
  "\u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E",
  "\u043F\u0443\u0441\u0442\u043E\u0439",
  "\u043E\u0445\u043E\u0442\u043D\u043E",
  "\u0437\u043D\u0430\u0447\u0438\u0442\u044C",
  "\u0441\u043E\u0431\u0438\u0440\u0430\u0442\u044C",
  "\u0442\u0430\u043A\u043E\u0439",
  "\u043C\u0435\u0436\u0434\u0443",
  "\u043A\u0430\u0440\u0430\u043D\u0434\u0430\u0448",
  "\u043C\u0430\u043B\u0435\u043D\u044C\u043A\u0438\u0439",
  "\u0433\u043E\u0442\u043E\u0432\u044B\u0439",
  "\u0432\u043E\u0441\u0435\u043C\u044C",
  "\u0441\u043A\u0430\u0437\u0430\u0442\u044C",
  "\u0432\u043E\u0441\u0442\u043E\u043A",
  "\u0438\u043D\u043E\u0441\u0442\u0440\u0430\u043D\u043D\u044B\u0439",
  "\u043F\u043B\u0430\u0442\u0438\u0442\u044C",
  "\u0434\u043E\u0447\u044C",
  "\u043D\u0435\u0434\u0435\u043B\u044F",
  "\u0441\u0435\u043C\u043D\u0430\u0434\u0446\u0430\u0442\u044C",
  "\u043D\u0435",
  "\u0434\u0432\u0435\u043D\u0430\u0434\u0446\u0430\u0442\u044B\u0439",
  "\u043F\u0438\u0441\u0430\u0442\u044C",
  "\u0446\u0435\u043B\u044B\u0439",
  "\u0447\u0430\u0441\u044B",
  "\u043A\u043E\u043D\u0435\u0447\u043D\u043E",
  "\u0437\u0432\u0443\u043A",
  "\u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C",
  "\u0431\u044B\u0441\u0442\u0440\u044B\u0439",
  "\u0441\u0435\u043C\u044C\u044F",
  "\u0447\u0435\u0442\u0432\u0435\u0440\u0433",
  "\u043C\u0443\u0436\u0447\u0438\u043D\u0430",
  "\u043F\u043E\u0442\u043E\u043C",
  "\u0434\u043B\u0438\u043D\u043D\u044B\u0439",
  "\u043E\u0442\u0435\u0446",
  "\u0440\u0443\u0447\u043A\u0430",
  "\u043E\u0431\u0430",
  "\u0442\u0430\u043C",
  "\u0442\u043E\u0436\u0435",
  "\u0447\u0430\u0441\u0442\u044C",
  "\u0434\u0435\u0441\u044F\u0442\u044B\u0439",
  "\u0434\u043E\u043C",
  "\u043D\u043E\u0432\u043E\u0441\u0442\u0438",
  "\u043B\u0435\u0436\u0430\u0442\u044C",
  "\u0435\u0449\u0435",
  "\u043C\u0435\u0434\u043B\u0435\u043D\u043D\u044B\u0439",
  "\u0441\u0435\u043C\u044C",
  "\u0432\u043E\u0437\u043C\u043E\u0436\u043D\u044B\u0439",
  "\u0436\u0435\u043D\u0449\u0438\u043D\u0430",
  "\u0440\u043E\u0442",
  "\u043C\u0443\u0436",
  "\u0436\u0451\u043B\u0442\u044B\u0439",
  "\u0441\u0440\u0435\u0434\u0430",
  "\u0445\u043E\u0440\u043E\u0448\u043E",
  "\u043D\u0430\u043B\u043E\u0433",
  "\u0441\u043C\u0435\u044F\u0442\u044C\u0441\u044F",
  "\u043C\u0430\u0433\u0430\u0437\u0438\u043D",
  "\u0434\u0440\u0443\u0433\u043E\u0439",
  "\u043F\u0443\u0442\u0435\u0448\u0435\u0441\u0442\u0432\u043E\u0432\u0430\u0442\u044C",
  "\u043F\u0440\u0438\u0447\u0438\u043D\u0430",
  "\u0434\u0435\u0448\u0451\u0432\u044B\u0439",
  "\u043A\u043D\u0438\u0433\u0430",
  "\u0435\u0434\u0430",
  "\u0448\u0435\u0441\u0442\u044C",
  "\u043D\u0430\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435",
  "\u0438\u0434\u0442\u0438",
  "\u043A\u043E\u043C\u043D\u0430\u0442\u0430",
  "\u0432\u0447\u0435\u0440\u0430",
  "\u043E\u0434\u0438\u043D",
  "\u0441\u0440\u043E\u0447\u043D\u044B\u0439",
  "\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439",
  "\u0434\u0432\u0435\u043D\u0430\u0434\u0446\u0430\u0442\u044C",
  "\u043D\u0438\u0437\u043A\u0438\u0439",
  "\u043F\u044F\u0442\u044B\u0439",
  "\u0432\u0435\u0437\u0434\u0435",
  "\u043C\u044B",
  "\u0434\u0432\u0430\u0434\u0446\u0430\u0442\u044C",
  "\u043D\u043E\u043B\u044C",
  "\u0434\u043E\u043B\u0436\u0435\u043D",
  "\u043F\u043E\u0447\u0435\u043C\u0443",
  "\u0434\u0435\u0432\u043E\u0447\u043A\u0430",
  "\u043C\u0438\u0440",
  "\u0431\u0443\u0434\u0443",
  "\u043F\u044F\u0442\u044C\u0434\u0435\u0441\u044F\u0442",
  "\u0441\u043C\u043E\u0442\u0440\u0435\u0442\u044C",
  "\u043C\u0435\u0441\u044F\u0446",
  "\u043A\u043E\u0440\u043E\u0442\u043A\u0438\u0439",
  "\u043D\u0435\u043E\u0431\u0445\u043E\u0434\u0438\u043C\u044B\u0439",
  "\u0441",
  "\u0435\u0441\u043B\u0438",
  "\u043F\u043E\u043B\u043D\u044B\u0439",
  "\u0432\u0430\u0436\u043D\u044B\u0439",
  "\u0431\u0435\u0437",
  "\u0447\u0435\u043B\u043E\u0432\u0435\u043A",
  "\u043D\u0435\u043C\u043D\u043E\u0433\u043E",
  "\u0437\u0430\u0432\u0442\u0440\u0430",
  "\u0431\u043E\u043B\u044C\u0448\u043E\u0439",
  "\u0432\u0441\u0435\u0433\u0434\u0430",
  "\u043C\u043E\u043B\u043E\u0434\u043E\u0439",
  "\u0432\u043D\u0438\u0437",
  "\u0441\u0442\u043E\u044F\u0442\u044C",
  "\u0441\u0435\u0441\u0442\u0440\u0430",
  "\u043D\u043E\u0447\u044C",
  "\u0431\u0438\u043B\u0435\u0442",
  "\u043F\u043B\u0430\u043A\u0430\u0442\u044C",
  "\u0438\u043C\u044F",
  "\u0438\u043B\u0438",
  "\u0441\u0432\u043E\u0431\u043E\u0434\u043D\u044B\u0439",
  "\u043C\u0430\u043B\u044C\u0447\u0438\u043A",
  "\u0433\u043E\u0432\u043E\u0440\u0438\u0442\u044C",
  "\u0443\u0442\u0440\u043E",
  "\u043B\u0435\u0442\u043E",
  "\u043F\u043E\u0433\u043E\u0434\u0430",
  "\u043F\u0443\u0442\u0435\u0448\u0435\u0441\u0442\u0432\u0438\u0435",
  "\u043E\u0431\u0443\u0447\u0430\u0442\u044C",
  "\u043F\u044F\u0442\u044C",
  "\u0441\u0443\u043C\u043A\u0430",
  "\u0440\u0435\u0431\u0451\u043D\u043E\u043A",
  "\u0441\u0435\u0432\u0435\u0440",
  "\u0447\u0430\u0441",
  "\u043E\u0447\u0435\u043D\u044C",
  "\u043C\u0435\u0441\u0442\u043E",
  "\u0432\u0441\u0435",
  "\u0443\u0436\u0430\u0441\u043D\u044B\u0439",
  "\u0434\u0435\u0440\u0436\u0430\u0442\u044C",
  "\u043E\u0434\u0435\u0436\u0434\u0430",
  "\u0442\u043E\u0447\u043D\u043E",
  "\u043E\u043F\u0430\u0441\u043D\u044B\u0439",
  "\u0441\u0435\u0434\u044C\u043C\u043E\u0439",
  "\u043C\u043D\u043E\u0433\u043E",
  "\u0432\u0442\u043E\u0440\u043E\u0439",
  "\u0440\u0430\u0437\u043B\u0438\u0447\u043D\u044B\u0439",
  "\u0442\u0440\u0438\u0434\u0446\u0430\u0442\u044C",
  "\u0442\u0440\u0443\u0434\u043D\u044B\u0439",
  "\u0434\u0432\u0430",
  "\u043B\u0443\u0447\u0448\u0438\u0439",
  "\u043E\u0434\u0438\u043D\u043D\u0430\u0434\u0446\u0430\u0442\u044B\u0439",
  "\u0434\u0435\u0432\u044F\u0442\u044B\u0439",
  "\u0431\u044B\u0441\u0442\u0440\u043E",
  "\u043B\u044E\u0434\u0438",
  "\u0447\u0443\u0432\u0441\u0442\u0432\u043E\u0432\u0430\u0442\u044C",
  "\u043F\u0438\u0441\u044C\u043C\u043E",
  "\u043C\u043E\u0447\u044C",
  "\u0434\u0440\u0443\u0433",
  "\u043D\u0430\u0437\u0430\u0434",
  "\u0448\u0435\u0441\u0442\u044C\u0434\u0435\u0441\u044F\u0442",
  "\u0443\u043B\u0438\u0446\u0430",
  "\u0443\u0436\u0435",
  "\u043F\u0440\u0430\u0432\u044B\u0439",
  "\u0441\u0435\u0440\u0434\u0446\u0435",
  "\u0434\u043E\u0440\u043E\u0433\u0430",
  "\u0432\u044B\u0441\u043E\u043A\u0438\u0439",
  "\u0441\u043B\u0443\u0448\u0430\u0442\u044C",
  "\u043A\u0440\u043E\u043C\u0435",
  "\u0446\u0435\u043D\u0430",
  "\u0432\u043E\u0441\u044C\u043C\u043E\u0439",
  "\u043D\u0430\u0440\u043E\u0434",
  "\u0442\u0432\u0435\u0440\u0434\u044B\u0439",
  "\u043C\u043D\u0435",
  "\u0442\u0435\u0431\u0435",
  "\u043C\u0435\u0440\u0442\u0432\u044B\u0439",
  "\u0442\u0432\u043E\u0439",
  "\u0441\u044B\u043D",
  "\u0434\u0435\u0432\u044F\u043D\u043E\u0441\u0442\u043E",
  "\u0445\u043B\u0435\u0431",
  "\u0447\u0435\u0442\u0432\u0435\u0440\u0442\u044B\u0439",
  "\u0441\u0435\u0433\u043E\u0434\u043D\u044F",
  "\u0431\u0440\u0430\u0442",
  "\u043D\u0430\u043A\u043E\u043D\u0435\u0446",
  "\u043F\u043E\u0441\u0442\u0435\u043F\u0435\u043D\u043D\u043E",
  "\u0440\u0443\u043A\u0430",
  "\u0432\u0435\u0441\u043D\u0430",
  "\u0445\u043E\u0440\u043E\u0448\u0438\u0439",
  "\u0442\u043E\u0442",
  "\u0448\u0443\u043C",
  "\u0432\u043E\u0434\u0430",
  "\u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0438\u0439",
  "\u0448\u0435\u0441\u0442\u043D\u0430\u0434\u0446\u0430\u0442\u044C",
  "\u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u044B\u0439",
  "\u043D\u0435\u0441\u043A\u043E\u043B\u044C\u043A\u043E",
  "\u0442\u044B\u0441\u044F\u0447\u0430",
  "\u043D\u0430\u0441",
  "\u0442\u043E\u043B\u044C\u043A\u043E",
  "\u0432\u043E\u0437\u0434\u0443\u0445",
  "\u043E\u0434\u0438\u043D\u043D\u0430\u0434\u0446\u0430\u0442\u044C",
  "\u0432\u043E\u0441\u0435\u043C\u044C\u0434\u0435\u0441\u044F\u0442",
  "\u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0439",
  "\u043A\u0430\u0440\u0442\u0438\u043D\u0430",
  "\u0433\u0430\u0437\u0435\u0442\u0430",
  "\u0441\u0442\u043E\u0440\u043E\u043D\u0430",
  "\u0441\u043F\u043E\u0441\u043E\u0431",
  "\u043F\u0435\u0440\u0435\u0432\u043E\u0434\u0438\u0442\u044C",
  "\u0436\u0434\u0430\u0442\u044C",
  "\u043E\u0441\u043E\u0431\u0435\u043D\u043D\u043E",
  "\u0434\u043E\u0432\u043E\u043B\u044C\u043D\u043E",
  "\u0431\u0443\u043C\u0430\u0433\u0430",
  "\u0432\u0435\u0440\u043E\u044F\u0442\u043D\u043E",
  "\u0448\u0435\u0441\u0442\u043E\u0439",
  "\u043E\u0431\u044B\u0447\u043D\u043E",
  "\u043F\u044F\u0442\u043D\u0438\u0446\u0430",
  "\u043F\u043E\u0434",
  "\u0442\u043E\u0442 \u0436\u0435 \u0441\u0430\u043C\u044B\u0439 (\u043E\u0434\u0438\u043D\u0430\u043A\u043E\u0432\u044B\u0439)",
  "\u043F\u043E\u0441\u044B\u043B\u0430\u0442\u044C",
  "\u0447\u0435\u0442\u044B\u0440\u043D\u0430\u0434\u0446\u0430\u0442\u044C",
  "\u0441 \u0442\u0435\u0445 \u043F\u043E\u0440 \u043A\u0430\u043A",
  "\u0432\u0435\u0449\u044C",
  "\u043F\u043E\u043D\u044F\u0442\u044C",
  "\u0434\u0435\u0432\u044F\u0442\u043D\u0430\u0434\u0446\u0430\u0442\u044C",
  "\u0447\u0438\u0442\u0430\u0442\u044C",
  "\u043D\u0435\u0432\u043E\u0437\u043C\u043E\u0436\u043D\u044B\u0439",
  "\u044E\u0433",
  "\u0434\u0435\u043B\u0430\u0442\u044C",
  "\u043F\u0435\u0440\u0435\u0434",
  "\u0432\u043E\u0437\u043C\u043E\u0436\u043D\u043E",
  "\u043F\u043E\u043D\u0435\u0434\u0435\u043B\u044C\u043D\u0438\u043A",
  "\u0436\u0438\u0437\u043D\u044C",
  "\u0433\u043E\u043B\u043E\u0441",
  "\u0433\u0440\u044F\u0437\u043D\u044B\u0439",
  "\u043E\u043F\u044F\u0442\u044C",
  "\u0447\u0438\u0441\u0442\u044B\u0439",
  "\u0442\u0440\u0438",
  "\u0432\u043E\u043F\u0440\u043E\u0441",
  "\u043D\u0438\u0447\u0435\u0433\u043E",
  "\u0433\u043E\u0440\u043E\u0434",
  "\u0442\u044B",
  "\u0447\u0430\u0441\u0442\u043E",
  "\u043F\u0440\u043E\u0442\u0438\u0432",
  "\u0438\u0445",
  "\u0432\u0435\u0447\u0435\u0440",
  "\u043E\u0448\u0438\u0431\u043A\u0430",
  "\u043F\u0440\u0438\u0431\u044B\u0432\u0430\u0442\u044C",
  "\u044F",
  "\u044D\u0442\u043E",
  "\u043E\u0441\u0435\u043D\u044C",
  "\u043D\u0430\u0448",
  "\u0448\u043A\u043E\u043B\u0430",
  "\u0432\u0442\u043E\u0440\u043D\u0438\u043A",
  "\u0437\u0434\u0435\u0441\u044C",
  "\u0432\u0435\u0441\u0435\u043B\u0438\u0442\u044C\u0441\u044F",
  "\u0433\u043B\u0430\u0437",
  "\u043A\u043B\u044E\u0447",
  "\u0441\u0437\u0430\u0434\u0438",
  "\u0441\u0442\u0430\u0440\u044B\u0439",
  "\u043F\u0435\u0440\u0432\u044B\u0439",
  "\u0434\u043E\u0440\u043E\u0433\u043E\u0439",
  "\u0441\u043E\u043B\u043D\u0446\u0435",
  "\u0447\u0442\u043E",
  "\u043A\u043E\u0433\u0434\u0430",
  "\u043C\u043E\u0439",
  "\u043F\u043B\u043E\u0445\u043E\u0439",
  "\u0447\u0435\u0442\u044B\u0440\u0435",
  "\u044F\u0437\u044B\u043A",
  "\u043B\u0435\u0432\u044B\u0439",
  "\u0442\u0440\u0435\u0442\u0438\u0439",
  "\u043B\u0443\u0447\u0448\u0435",
  "\u0432\u0438\u0434\u0435\u0442\u044C",
  "\u0441\u043A\u043E\u0440\u043E",
  "\u0434\u0435\u043D\u044C\u0433\u0438",
  "\u0436\u0435\u043D\u0430",
  "\u0441\u0432\u0435\u0440\u0445\u0443",
  "\u0445\u0443\u0434\u0448\u0438\u0439",
  "\u0441\u0443\u0431\u0431\u043E\u0442\u0430",
  "\u043D\u0438\u043A\u043E\u0433\u0434\u0430",
  "\u0432\u043E\u0441\u043A\u0440\u0435\u0441\u0435\u043D\u044C\u0435",
  "\u0433\u043E\u0434",
  "\u043D\u043E\u0432\u044B\u0439",
  "\u0437\u0438\u043C\u0430",
  "\u043D\u0438\u043A\u0442\u043E",
  "\u0432\u0440\u0435\u043C\u044F",
  "\u0440\u0430\u0431\u043E\u0442\u0430\u0442\u044C",
  "\u0432\u043E\u0441\u0435\u043C\u043D\u0430\u0434\u0446\u0430\u0442\u044C",
  "\u0438\u043D\u043E\u0433\u0434\u0430",
  "\u043E\u0434\u043D\u0430\u0436\u0434\u044B",
  "\u043A\u0442\u043E?",
  "\u0434\u043E",
  "\u043F\u044F\u0442\u043D\u0430\u0434\u0446\u0430\u0442\u044C",
  "\u043F\u043E\u0441\u043B\u0435",
  "\u0441\u0435\u043C\u044C\u0434\u0435\u0441\u044F\u0442",
  "\u043C\u0438\u043D\u0443\u0442\u0430",
  "\u041F\u043B\u043E\u0445\u043E",
  "\u0414\u0430\u0436\u0435",
  "\u0417\u0430\u0431\u0440\u0430\u0442\u044C",
  "\u041B\u0438\u0446\u043E",
  "\u041F\u0430\u043C\u044F\u0442\u044C",
  "\u041B\u043E\u043F\u0430\u0442\u0430",
  "\u0421\u043C\u0435\u0445",
  "\u0424\u0443\u0442\u0431\u043E\u043B",
  "\u0412\u044B\u0440\u0443\u0447\u0438\u0442\u044C",
  "\u0421\u043E\u043B\u044C",
  "\u0427\u0430\u0448\u043A\u0430",
  "\u041F\u043E\u0434\u0440\u043E\u0431\u043D\u043E",
  "\u041A\u043E\u0440\u043E\u043D\u0430",
  "\u0420\u0443\u0431\u043B\u044C",
  "\u041A\u0440\u0435\u0441\u0442",
  "\u0426\u0435\u043C\u0435\u043D\u0442",
  "\u0412\u044B\u0438\u0433\u0440\u044B\u0448",
  "\u0417\u043E\u043B\u043E\u0442\u043E",
  "\u0416\u0430\u0440\u0438\u0442\u044C",
  "\u041F\u044B\u043B\u0435\u0441\u043E\u0441",
  "\u041F\u043E\u0447\u043A\u0438",
  "\u0421\u0432\u0438\u0441\u0442\u043E\u043A",
  "\u0427\u0443\u0436\u043E\u0439",
  "\u0420\u0435\u043B\u0438\u0433\u0438\u044F",
  "\u0421\u0440\u0430\u0437\u0443",
  "\u041E\u0431\u043B\u0430\u0434\u0430\u0442\u044C",
  "\u0411\u043E\u0440\u043E\u0434\u0430",
  "\u0412\u0438\u0442\u0430\u043C\u0438\u043D",
  "\u0420\u0430\u0431",
  "\u043E\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C",
  "\u0438\u0437-\u0437\u0430",
  "\u0447\u0443\u0434\u0435\u0441\u043D\u044B\u0439",
  "\u0431\u043E\u044E\u0441\u044C",
  "\u0437\u0430\u043A\u043E\u043D\u0447\u0438\u0442\u044C",
  "\u0438\u043C",
  "\u044D\u0442\u0438",
  "\u0432\u0430\u0448",
  "\u043A\u043E\u0442\u043E\u0440\u044B\u0439",
  "\u043D\u0435\u043C\u0435\u0434\u043B\u0435\u043D\u043D\u043E",
  "\u043D\u043E\u0433\u0430",
  "\u0440\u0430\u043D\u043D\u0438\u0439",
  "\u0441\u043B\u0435\u0434\u043E\u0432\u0430\u043B\u043E",
  "\u043E\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C\u0441\u044F",
  "\u043F\u043E\u0437\u0434\u043D\u0438\u0439",
  "\u044D\u0442\u043E\u0442",
  "\u0437\u043D\u0430\u0447\u0438\u0442",
  "\u0432\u0435\u0440\u0445",
  "\u043E\u0434\u043E\u043B\u0436\u0438\u0442\u044C",
  "\u043F\u043E\u043B\u0443\u0447\u0438\u0442\u044C",
  "\u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C",
  "\u0437\u0430\u043C\u0443\u0436\u0435\u043C",
  "\u043D\u0443\u0436\u0434\u0430\u0442\u044C\u0441\u044F",
  "\u043E\u0442\u043A\u0440\u044B\u0442\u044C",
  "\u043F\u043E\u0434\u0440\u0443\u0433\u0430",
  "\u043E\u0441\u0442\u0430\u0442\u044C\u0441\u044F",
  "\u044F\u0441\u043D\u044B\u0439",
  "\u043C\u0438\u043D\u0438\u043C\u0443\u043C",
  "\u0442\u043E\u0433\u0434\u0430",
  "\u043D\u0430\u0434",
  "\u0435\u0439",
  "\u0431\u043B\u0438\u0437\u043A\u043E",
  "\u0441\u044E\u0440\u043F\u0440\u0438\u0437",
  "\u0438\u0437\u0443\u0447\u0438\u0442\u044C",
  "\u043F\u0440\u0435\u0434\u043B\u043E\u0436\u0438\u0442\u044C",
  "\u0442\u0435\u0440\u044F\u0442\u044C",
  "\u0442\u0435\u043F\u0435\u0440\u044C",
  "\u043F\u0440\u0435\u043A\u0440\u0430\u0441\u043D\u044B\u0439",
  "\u043E\u043A\u043E\u043B\u043E",
  "\u0447\u0442\u043E-\u043D\u0438\u0431\u0443\u0434\u044C",
  "\u0432\u0437\u044F\u0442\u044C",
  "\u043D\u0430\u043C",
  "\u0434\u0430\u0442\u044C",
  "\u043F\u043E\u043B\u043E\u0436\u0438\u0442\u044C",
  "\u043E\u0441\u0442\u0430\u0432\u0438\u0442\u044C",
  "\u0441\u043A\u043E\u043B\u044C\u043A\u043E",
  "\u0432\u0430\u0441",
  "\u0436\u0430\u0440\u043A\u0438\u0439",
  "\u0443\u0440\u043E\u043D\u0438\u0442\u044C",
  "\u0441\u043B\u0438\u0448\u043A\u043E\u043C",
  "\u0432\u044B",
  "\u043F\u043E\u0437\u0432\u043E\u043B\u0438\u0442\u044C",
  "\u043F\u0440\u0438\u0432\u0435\u0437\u0442\u0438",
  "\u043F\u0435\u0442\u044C",
  "\u0432\u0430\u043C",
  "\u043D\u0430\u0432\u0435\u0440\u0445\u0443",
  "\u043D\u0430\u0440\u0443\u0436\u0443",
  "\u0435\u0445\u0430\u0442\u044C",
  "\u0442\u0435",
  "\u043E\u0442",
  "\u043F\u0440\u0438\u0439\u0442\u0438",
  "\u0437\u0430\u043A\u0440\u044B\u0442\u044C",
  "\u0435\u0451",
  "\u0432\u0441\u0451",
  "\u0436\u0435\u043D\u0430\u0442",
  "\u0431\u044B",
  "\u043F\u043E\u043A\u0430\u0437\u0430\u0442\u044C",
  "\u0432\u0435\u0441\u044C",
  "\u0441\u043E\u0440\u043E\u043A",
  "\u0432\u043E\u0441\u0435\u043C\u044C\u0441\u043E\u0442",
  "\u043F\u044F\u0442\u044C \u0442\u044B\u0441\u044F\u0447",
  "\u0442\u0440\u0438 \u0442\u044B\u0441\u044F\u0447\u0438",
  "\u043F\u044F\u0442\u044C\u0441\u043E\u0442",
  "\u0434\u0432\u0435\u0441\u0442\u0438",
  "\u0447\u0435\u0442\u044B\u0440\u0435\u0441\u0442\u0430",
  "\u0441\u0435\u043C\u044C\u0441\u043E\u0442",
  "\u0442\u0440\u0438\u043D\u0430\u0434\u0446\u0430\u0442\u044C",
  "\u0434\u0435\u0432\u044F\u0442\u044C",
  "\u0434\u0435\u0432\u044F\u0442\u044C\u0441\u043E\u0442",
  "\u0447\u0435\u0442\u044B\u0440\u0435 \u0442\u044B\u0441\u044F\u0447\u0438",
  "\u0434\u0432\u0435 \u0442\u044B\u0441\u044F\u0447\u0438",
  "\u0442\u0440\u0438\u0441\u0442\u0430",
  "\u043C\u0438\u043B\u043B\u0438\u043E\u043D",
  "\u0432\u0440\u0435\u043C\u044F \u043E\u0442 0 \u043D\u043E\u0447\u0438 \u0434\u043E 12 \u0434\u043D\u044F",
  "\u0432\u0441\u043F\u043E\u043C\u043D\u0438\u0442\u044C",
  "\u0431\u043E\u044F\u0442\u044C\u0441\u044F",
  "\u043C\u044B\u0442\u044C",
  "\u0441\u0432\u0435\u0442",
  "\u043D\u0430\u0439\u0442\u0438",
  "\u043E\u0431\u0435\u0441\u043F\u043E\u043A\u043E\u0435\u043D",
  "\u0437\u0430\u043F\u0430\u0434",
  "\u0441\u0435\u0440\u0434\u0438\u0442\u044B\u0439",
  "\u0436\u0438\u0442\u044C",
  "\u0448\u0443\u0442\u0438\u0442\u044C",
  "\u0434\u0443\u043C\u0430\u0442\u044C",
  "\u0432\u0435\u043B\u0438\u043A\u0438\u0439",
  "\u0441\u0443\u0445\u043E\u0439",
  "\u0441\u043F\u0440\u043E\u0441\u0438\u0442\u044C",
  "\u0441\u043F\u0430\u0442\u044C",
  "\u0441\u043D\u0430\u0447\u0430\u043B\u0430",
  "\u0445\u043E\u0442\u0435\u0442\u044C",
  "\u0437\u043D\u0430\u0442\u044C",
  "\u0446\u0432\u0435\u0442\u0430",
  "\u043F\u0440\u043E\u0434\u043E\u043B\u0436\u0438\u0442\u044C",
  "\u0445\u043E\u043B\u043E\u0434\u043D\u044B\u0439",
  "\u0434\u0430",
  "\u043C\u0430\u0442\u044C",
  "\u0434\u043E\u0432\u043E\u043B\u0435\u043D",
  "\u043B\u0435\u0433\u043A\u0438\u0439",
  "\u043F\u0440\u0438\u0432\u044B\u043A",
  "\u0431\u044B\u0442\u044C",
  "\u0443\u0434\u0438\u0432\u043B\u0451\u043D",
  "\u0432\u043D\u0438\u0437\u0443",
  "\u0440\u0430\u0434",
  "\u0431\u043E\u043B\u0438\u0442",
  "\u0441\u043E\u0433\u043B\u0430\u0441\u043D\u043E",
  "\u043A\u0443\u043F\u0438\u0442\u044C",
  "\u0438\u0433\u0440\u0430\u0442\u044C",
  "\u0438\u0437\u043C\u0435\u043D\u0438\u0442\u044C",
  "\u043E\u0442\u0432\u0435\u0442\u0438\u0442\u044C",
  "\u043D\u0430\u0447\u0430\u0442\u044C",
  "\u0441\u043A\u0432\u043E\u0437\u044C",
  "\u0431\u043E\u043B\u044C\u0448\u0435",
  "\u0443\u043F\u0430\u0441\u0442\u044C",
  "\u0432\u0432\u0435\u0440\u0445",
  "\u043F\u0440\u0438\u044F\u0442\u043D\u044B\u0439",
  "\u0442\u0451\u043F\u043B\u044B\u0439",
  "\u0443\u0432\u0435\u0440\u0435\u043D",
  "\u043B\u0435\u0447\u044C",
  "\u0437\u0430\u0431\u044B\u0442\u044C",
  "\u043C\u0435\u043D\u044F",
  "\u043F\u0440\u0438\u043D\u0435\u0441\u0442\u0438",
  "\u0442\u0435\u0431\u044F",
  "\u0432\u0441\u0442\u0440\u0435\u0442\u0438\u0442\u044C",
  "\u0442\u044F\u0436\u0451\u043B\u044B\u0439",
  "\u043E\u0431\u0435\u0449\u0430\u0442\u044C",
  "\u0434\u0435\u043D\u044C",
  "\u043A\u0443\u0441\u043E\u043A",
  "\u043F\u043E\u043C\u043E\u0447\u044C",
  "\u043F\u0440\u043E\u0434\u0430\u0442\u044C",
  "\u0438\u043C\u0435\u0442\u044C",
  "\u043D\u0430\u0437\u043D\u0430\u0447\u0435\u043D\u043D\u043E\u0435 \u0432\u0440\u0435\u043C\u044F",
  "\u043E\u043A\u0442\u044F\u0431\u0440\u044C",
  "\u0440\u0435\u0434\u043A\u043E",
  "\u043F\u043E\u0441\u0442\u043E\u044F\u043D\u043D\u044B\u0439",
  "\u0437\u0430\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0442\u044C",
  "\u043A\u0430\u043D\u0443\u043D",
  "\u0437\u0430\u0442\u0435\u043C; \u043F\u043E\u0442\u043E\u043C",
  "\u043E\u0436\u0438\u0434\u0430\u044E\u0449\u0438\u0439",
  "\u0437\u0430\u043F\u043E\u0437\u0434\u0430\u043B\u044B\u0439",
  "6 \u0447\u0430\u0441\u043E\u0432",
  "\u043F\u043E\u0437\u0434\u043D\u043E",
  "\u043D\u0435\u0434\u0430\u0432\u043D\u0438\u0439",
  "\u0432 \u0441\u043F\u0435\u0448\u043A\u0435",
  "\u0440\u0430\u0441\u043F\u0440\u0435\u0434\u0435\u043B\u044F\u0442\u044C",
  "\u043F\u0440\u043E\u0434\u043B\u0435\u0432\u0430\u0442\u044C",
  "\u0440\u0430\u0441\u043F\u0438\u0441\u0430\u043D\u0438\u0435",
  "\u043E\u0442\u043A\u043B\u0430\u0434\u044B\u0432\u0430\u0442\u044C",
  "\u043D\u0435\u043C\u0435\u0434\u043B\u0435\u043D\u043D\u044B\u0439",
  "\u0432\u0440\u0435\u043C\u044F \u043F\u043E \u0413\u0440\u0438\u043D\u0432\u0438\u0447\u0443",
  "\u0434\u0435\u043D\u044C \u0438 \u043D\u043E\u0447\u044C",
  "\u043C\u0435\u0436\u0434\u0443 \u0442\u0435\u043C",
  "\u043D\u043E\u044F\u0431\u0440\u044C",
  "\u0440\u0430\u043D\u0435\u0435",
  "\u043F\u0440\u043E\u0434\u043E\u043B\u0436\u0438\u0442\u0435\u043B\u044C\u043D\u043E\u0441\u0442\u044C",
  "\u0435\u0436\u0435\u0434\u043D\u0435\u0432\u043D\u044B\u0439",
  "\u0431\u0443\u0434\u0443\u0449\u0435\u0435",
  "\u0434\u043D\u0435\u043C",
  "\u043F\u043E \u0447\u0430\u0441\u0430\u043C",
  "\u0434\u0432\u0435 \u043D\u0435\u0434\u0435\u043B\u0438",
  "\u043D\u0430\u0447\u0438\u043D\u0430\u0442\u044C",
  "\u0432\u0435\u0447\u043D\u044B\u0439",
  "\u0437\u0430\u0442\u044F\u0433\u0438\u0432\u0430\u0442\u044C",
  "\u0432\u044B\u0445\u043E\u0434\u043D\u044B\u0435",
  "\u0431\u044B\u0432\u0448\u0438\u0439",
  "\u043D\u0430\u043A\u043E\u043D\u0435\u0446-\u0442\u043E",
  "\u0432\u0440\u0435\u043C\u0435\u043D\u043D\u044B\u0439",
  "\u0432\u043E\u0441\u0445\u043E\u0434 \u0441\u043E\u043B\u043D\u0446\u0430",
  "\u0432\u0440\u0435\u043C\u044F \u0434\u043B\u044F \u0438\u0437\u043C\u0435\u0440\u0435\u043D\u0438\u0439",
  "\u0432 \u043D\u0430\u0441\u0442\u043E\u044F\u0449\u0435\u0435 \u0432\u0440\u0435\u043C\u044F",
  "\u0432 \u044D\u0442\u043E\u043C \u0433\u043E\u0434\u0443",
  "\u043A\u0440\u0430\u0442\u043A\u0438\u0439",
  "\u0434\u0435\u043A\u0430\u0431\u0440\u044C",
  "\u043A\u0430\u043B\u0435\u043D\u0434\u0430\u0440\u044C",
  "7:45",
  "\u0435\u0449\u0435 \u043D\u0435\u0442",
  "\u0440\u0430\u043D\u043E",
  "\u0430\u0432\u0433\u0443\u0441\u0442",
  "\u0432 \u043F\u0440\u043E\u0448\u043B\u043E\u043C \u0433\u043E\u0434\u0443",
  "\u043E\u0442\u043B\u043E\u0436\u0438\u0442\u044C",
  "2 \u0447\u0430\u0441\u0430",
  "\u0432\u0435\u0447\u043D\u043E\u0441\u0442\u044C",
  "\u0434\u0432\u0430\u0436\u0434\u044B",
  "\u0437\u0430\u043D\u044F\u0442\u044B\u0439",
  "\u043D\u0430\u0447\u0430\u043B\u043E",
  "\u043E\u0442\u043B\u043E\u0436\u0435\u043D\u043D\u044B\u0439",
  "\u043C\u0433\u043D\u043E\u0432\u0435\u043D\u0438\u0435",
  "\u043D\u0435\u043E\u0436\u0438\u0434\u0430\u043D\u043D\u044B\u0439",
  "\u043F\u0440\u0435\u0434\u044B\u0434\u0443\u0449\u0438\u0439",
  "\u0432 \u0432\u043E\u0441\u0435\u043C\u044C \u043F\u044F\u0442\u043D\u0430\u0434\u0446\u0430\u0442\u044C",
  "\u043F\u0440\u043E\u0434\u043B\u0435\u043D\u0438\u0435",
  "\u0431\u0430\u0448\u0435\u043D\u043D\u044B\u0435 \u0447\u0430\u0441\u044B",
  "\u0432 \u0442\u043E \u0432\u0440\u0435\u043C\u044F \u043A\u0430\u043A",
  "\u0432\u0440\u0435\u043C\u044F 11 \u0447\u0430\u0441\u043E\u0432",
  "\u043D\u0430\u0432\u0441\u0435\u0433\u0434\u0430",
  "---"
];

// public/models/bdsl401-videomae/labels.json
var labels_default3 = [
  "Father",
  "Relatives",
  "Brother",
  "Sister",
  "Wife",
  "Paternal Uncle",
  "Wife of Paternal Uncle",
  "Grandfather/Maternal grandfather",
  "Grandmother/Maternal Grandmother",
  "Responsibility",
  "Husband\u2019s Younger Brother (Brother-in-Law)",
  "Sister\u2019s Husband",
  "Wife",
  "Husband of Paternal Aunt",
  "Paternal Aunt",
  "Husband",
  "Maternal Aunt",
  "Husband of Maternal Aunt",
  "Daughter",
  "Mother",
  "Mother\u2019s Brother",
  "Mother\u2019s Brother\u2019s Wife",
  "Husband\u2019s Sister",
  "Family",
  "Son",
  "Mother-in-Law",
  "Father-in-Law",
  "Women who have the same husband",
  "Brother\u2019s Wife",
  "Nephew (related to sister)",
  "Niece (related to sister)",
  "Wife\u2019s Sister\u2019s Husband",
  "Good",
  "Nephew (related to brother)",
  "Niece (related to brother)",
  "Husband\u2019s Elder Brother (Brother-in-Law)",
  "Mango",
  "Potato",
  "Pineapple",
  "Grape",
  "Apple",
  "Biscuit",
  "Jujube/Chinese Date",
  "Cake",
  "Tea",
  "Rice",
  "Sugar",
  "Chips",
  "Chocolate",
  "Lentil",
  "Egg",
  "Milk",
  "Feeder",
  "Fruit",
  "Juice",
  "Carrot",
  "Unrefined Solid Brown Sugar",
  "Ice Cream",
  "Hot in Taste or Spicy",
  "A unique Bangladeshi Sweet",
  "Food",
  "Date",
  "Banana",
  "Orange",
  "Lemon",
  "Lichi",
  "Salt",
  "Fish",
  "Meat",
  "Sweet Taste",
  "Chilli Pepper",
  "Betel Leaf",
  "Guava",
  "Rice cooked with oil",
  "Flatbread",
  "Vegetable",
  "Betel Nut",
  "Palmyra",
  "Tamarind",
  "Melon",
  "Cooked Rice",
  "Alah or Mahavar",
  "Ring",
  "A type of Perfume",
  "Landlord",
  "Belt",
  "Bleed",
  "Woman\u2019s Upper Garment",
  "Friend",
  "A Loose Garment Covering the Entire Body",
  "Button",
  "Cap",
  "Shawl",
  "Comb",
  "Spectacles",
  "Bangle",
  "Clip",
  "Cream",
  "Data",
  "Indebted",
  "Adopted Son/Daughter",
  "Ribbon",
  "A type of Men\u2019s Upper Garment",
  "T-shirt",
  "Watch",
  "Gloves",
  "Necklace",
  "Recipient",
  "A Religious Leader or Teacher",
  "Halfpant",
  "Twin baby",
  "Shoe",
  "Kohl",
  "Ear Ring",
  "Lipstick",
  "A long piece of cloth worn as a loincloth",
  "Makeup",
  "Owner",
  "Henna",
  "Guest",
  "Socks",
  "Nailpolish",
  "Scarf",
  "Guardian",
  "Loose Fitting Trouser",
  "A Loose Fitting Men\u2019s Upper Garment",
  "Pant",
  "Creditor",
  "Skirt of slip worn under a dress",
  "Perfume",
  "Pocket",
  "Powder",
  "Lover (man)",
  "Lover (woman)",
  "Neighbor",
  "Silver",
  "Slipper",
  "Shampoo",
  "Vedic Women\u2019s Dress",
  "Shave",
  "Shirt",
  "A Knee Length Coat Buttoning to the Neck",
  "Disciple",
  "Well-wisher",
  "Colleague",
  "Students who Study in the Same Class",
  "Of the Same Age",
  "Relation",
  "Gold",
  "Enemy",
  "Sweater",
  "Tie",
  "Tip",
  "Tenant",
  "Extension to a Garment, specially Shari",
  "Dress Hanger",
  "Light",
  "Bag",
  "Pillow",
  "Flute",
  "Bathroom",
  "Bowl",
  "A type of Ornament",
  "Bed",
  "Box",
  "Bracelet",
  "Bulb",
  "Chair",
  "Spoon",
  "Umbrella",
  "Hair Band",
  "Coat",
  "Cup",
  "A Loincloth",
  "Door",
  "Fan",
  "Huk",
  "Jacket",
  "Window",
  "Men\u2019s Undergarment",
  "Jeans",
  "Jersey",
  "Basket",
  "Scissors",
  "A Long Tunic Worn in the Indian Subcontinent",
  "Fork",
  "Braid",
  "Hairpin",
  "A type of Slipper",
  "Locket",
  "Neck Scarf",
  "Stool",
  "Mosquito Net",
  "Nose-pin",
  "Nighty",
  "Nose Ring",
  "Anklet",
  "Turban",
  "Plate",
  "Raincoat",
  "Women\u2019s Trouser",
  "Scarf",
  "Women\u2019s Undergarment",
  "Sunglasses",
  "Thread",
  "Table",
  "Telephone",
  "Tiepin",
  "An ornament worn in the forehead",
  "Toothbrush",
  "Toothpaste",
  "T-shirt",
  "Tube Light",
  "TV",
  "AC",
  "Apartment",
  "Audio Cassette",
  "Looking Mirror",
  "Water Bucket",
  "Sand",
  "A type of Hut",
  "Basin",
  "Bed Sheet",
  "Toilet Wash Jug",
  "Bookshelf",
  "Briefcase",
  "Calling Bell",
  "Cassette Player",
  "Moon",
  "Strainer",
  "Cooker/Stove",
  "Building",
  "Wall",
  "Brick",
  "Haphazard",
  "Fridge",
  "Fry Pan",
  "Flower Vase",
  "Rug/Carpet",
  "Towel",
  "Iron",
  "Broom",
  "Jug",
  "Decorated Bed Sheet",
  "Kettle",
  "Room",
  "Well",
  "Hut",
  "A type of Blanket",
  "Lift",
  "House Made of Mud",
  "Floor",
  "Wax Candle",
  "Mug",
  "Tube Well",
  "Water Tap",
  "Curtain",
  "Pressure Cooker",
  "Pond",
  "Radio",
  "Handkerchief",
  "Soap",
  "Arrange/Furnish/Organize",
  "Cement",
  "Stairs",
  "Sofa",
  "Suitcase",
  "Switch",
  "Table Lamp",
  "House with Roof of Iron Sheets",
  "Torchlight",
  "Ingredients",
  "Veranda",
  "Washing Machine",
  "Ashtray",
  "Blender Machine",
  "A Long Curved Blade",
  "Knife",
  "Chimney",
  "Tower Bolt for Door",
  "Long Cutting Blade",
  "Match Stick",
  "Detergent Powder",
  "Rope",
  "Grill",
  "Hanger",
  "Oil Lantern",
  "Blanket",
  "Commode",
  "Saw",
  "Microwave Oven",
  "Door Mat",
  "Nail",
  "A type of Long blade",
  "Screw",
  "Tank",
  "Wire",
  "Flower Tub",
  "Toilet Tissue",
  "Lawn",
  "Tar",
  "Bamboo",
  "Roti Roller",
  "Bottle",
  "Jar",
  "Shed",
  "Walking Stick",
  "Lime",
  "A Cover",
  "Cradle",
  "Drum",
  "Drawer",
  "File",
  "Flask",
  "Foam",
  "Folder",
  "Big Bowl",
  "Pillar",
  "Sitting place",
  "Cattle House",
  "Pounder/Mortar",
  "Cooking Pan",
  "Hammer",
  "Broom Stick",
  "Shoe Rack",
  "Sickle",
  "Straw",
  "Cooking Spud",
  "Koyel",
  "Kushon/Cushion",
  "Lighter",
  "Mat",
  "Ladder",
  "Weeder",
  "Hand Fan",
  "Pan",
  "Punching Machine",
  "Pin",
  "Plastic",
  "Plug",
  "Castle",
  "Lamp",
  "Watering",
  "Sewing Machine",
  "Shower",
  "Stapler",
  "Needle",
  "Tent",
  "Rack",
  "Tiffin Carrier",
  "AIDS",
  "Arthritis",
  "Bandage",
  "Capsule",
  "Treatment",
  "Conjunctivitis",
  "Dengue",
  "Doctor",
  "Bite",
  "Weak",
  "Skin Infection or Abscess",
  "Heat Rash",
  "Goitre",
  "Homeopathy",
  "Hospital",
  "Cardiac Disease",
  "Injection",
  "Germ",
  "Tuberculosis",
  "Jaundice",
  "Fever",
  "Cough",
  "Injury",
  "Worm",
  "Mask",
  "Headache",
  "Malaria",
  "Ointment",
  "Heal",
  "Nurse",
  "Paralyzed",
  "Senseless",
  "Insomnia",
  "Poor Nutrition",
  "Lack of Appetite",
  "Uncomfortable",
  "Sick",
  "Surgery",
  "Medicine",
  "Savlon",
  "Healthy",
  "Contagious",
  "Cold",
  "Stethoscope",
  "Tablet",
  "Thermometer",
  "Cotton",
  "Mad",
  "Virus",
  "Vitamin",
  "X-Ray"
];

// public/models/psl776-hfad/labels.json
var labels_default4 = ["1", "10", "100", "1000", "10000", "100000", "10000000", "4", "5", "500", "6", "7", "8", "9", "A(DOUBLE-HANDED-LETTER)", "A(SINGLE-HANDED-LETTER)", "ACCOUNTING", "ACHE", "ACHIEVEMENT", "ACT UPON", "ADAM(FIRST-MAN)", "ADDRESS(NOUN)", "ADMIRE", "ADVERTISEMENT", "AFGHANISTAN", "AGAIN", "AGE", "AIR", "AIRPLANE", "AIRPORT", "ALARM(CLOCK)", "ALAYHE ASSALLAM", "ALHAMRA", "ALL", "ALLAH", "ALLAMA IQBAL", "ALWAYS", "AM", "AMBULANCE", "AMERICA(COUNTRY)", "ANARKALI", "AND", "ANGEL", "ANGER", "ANGRY(DISPLEASED)", "ANTONYM", "ANXIOUS", "APOSTLE", "APPLE", "APPLICATION(REQUEST)", "APPROVAL", "APRICOT", "APRIL(MONTH)", "ARE", "ARROGANCE", "ART", "ASR", "ASSEMBLY(CONGREGATION)", "AUGUST(MONTH)", "AUNT(FATHER'S-SISTER-\u067E\u06BE\u0648\u067E\u06BE\u06CC)", "AUNT(FATHER'S-YOUNGER-BROTHER'S-WIFE-\u0686\u0686\u06CC)", "AUNT(MOTHER'S-BROTHER'S-WIFE-\u0645\u0645\u0627\u0646\u06CC)", "AUNT(MOTHER'S-SISTER-\u062E\u0627\u0644\u06C1)", "AUSTRALIA", "AUTUMN", "B(DOUBLE-HANDED-LETTER)", "B(SINGLE-HANDED-LETTER)", "BACKBITING", "BADSHAHI MOSQUE", "BAG(NOUN)", "BALL POINT", "BALOCHISTAN", "BANANA", "BANGLADESH", "BANK(INSTITUTION)", "BEAUTIFUL", "BEFORE", "BEG", "BEGGAR", "BELL", "BENEFICIAL", "BEVERAGE", "BIRTHDAY", "BISCUIT", "BLACK", "BLESSING", "BLUE", "BOOK", "BOOKSTORE", "BOTTLE(NOUN)", "BOY", "BREAD", "BREAK(PAUSE)", "BRIBERY", "BROTHER", "BROTHER'S DAUGHTER", "BROTHER'S SON", "BROTHER'S WIFE", "BROWN", "BUNNY", "BURGER", "BUS", "BUS STOP", "BUSY", "BUTTER", "BY(ACTIVE-VOICE-\u0646\u06D2)", "C(DOUBLE-HANDED-LETTER)", "C(SINGLE-HANDED-LETTER)", "CAKE", "CALCULATOR", "CALENDAR", "CALM", "CAME(\u0622\u0626\u06CC)", "CAME(\u0622\u0626\u06D2)", "CAME(\u0622\u06CC\u0627)", "CAMEL", "CAMERA", "CANAL", "CAR", "CARROT", "CARTOON", "CASTLE", "CAT", "CAULIFLOWER", "CELEBRATION", "CHAIR", "CHAIRMAN", "CHAKWAL", "CHANA CHAAT", "CHAUBURJI", "CHAUDHARY", "CHEIF", "CHICKEN", "CHICKEN MEAT", "CHINA", "CHINA CLAY", "CHIPS(FRIES)", "CHRISTIAN", "CITY", "CLASSROOM", "CLAY", "CLOSE(SHUT)", "CLOSET", "COAL", "COCONUT", "COFFEE", "COLD", "COLLECTION", "COLLEGE", "COLOR", "COME AND GO", "COME(\u0622\u0624)", "COME(\u0622\u0624\u06BA)", "COME(\u0622\u0626\u06CC\u06BA)", "COMPANY(CORPORATION)", "COMPETITION", "COMPLAINT", "COMPLETE", "CONCENTRATE(FOCUS)", "CONTINENT", "CONVERSATION", "CORIANDER", "COUNTRY(HOMELAND)", "COW", "COW MEAT", "CROCODILE", "CROW", "CROWD", "CRUELTY", "CUCUMBER", "CUNNING", "D(DOUBLE-HANDED-LETTER)", "D(SINGLE-HANDED-LETTER)", "DACOIT", "DAHI BHALLY", "DAMAGE", "DATE(CALENDAR)", "DAUGHTER", "DAY", "DAY AFTER TOMORROW", "DECEMBER", "DECENT", "DECORATED", "DEFAMATION", "DESERTED", "DESIRE", "DIARY", "DIFFICULT", "DISCIPLINE", "DO(\u06A9\u0631\u062A\u06D2)", "DO(\u06A9\u0631\u0648)", "DO(\u06A9\u0631\u0648\u06BA)", "DO(\u06A9\u0631\u06CC\u06BA)", "DO(\u06A9\u0631\u06D2)", "DOCTOR(PHYSICIAN)", "DOES(FEMININE-\u06A9\u0631\u062A\u06CC)", "DOES(MASCULINE-\u06A9\u0631\u062A\u0627)", "DOG", "DONKEY", "DONKEY CART", "DRAMA", "DREAM", "DUBAI", "DUCK", "DUPLICATE", "E(DOUBLE-HANDED-LETTER)", "E(SINGLE-HANDED-LETTER)", "EASY", "EGG", "EGGPLANT", "ELECTION", "ELEPHANT", "EMBARRASSED", "EMERGENCY", "ENEMY", "ENGLAND", "ENGLISH(LANGUAGE)", "ERASER", "ETHNICITY", "EVE(FIRST-WOMAN)", "EVENING", "EXAMINATION", "EXCUSE(JUSTIFICATION)", "EXERCISE", "EXHIBITION", "EXTRAVAGANT", "F(DOUBLE-HANDED-LETTER)", "F(SINGLE-HANDED-LETTER)", "FACTORY", "FAIL", "FAISAL MOSQUE", "FAISALABAD", "FAITH", "FAJR", "FAMILY", "FAMOUS", "FAR", "FARMER", "FASHION", "FASHIONABLE", "FASTING", "FATE", "FEARSOME", "FEAST", "FEBRUARY", "FEMININE", "FEW", "FIGHTER JET", "FIND", "FIRST", "FISH", "FIT", "FLOUR", "FLOWER", "FOOL", "FOR(\u0644\u0626\u06D2)", "FORGIVE", "FOUNDATION", "FOUNDER", "FRAUD", "FREE(AT-LIBERTY)", "FREEDOM", "FRIDAY", "FRIEND", "FROCK", "FROG", "FROM", "FRUIT", "FUN", "G(DOUBLE-HANDED-LETTER)", "G(SINGLE-HANDED-LETTER)", "GANGSTER", "GARDEN", "GARLIC", "GATE(NOUN)", "GINGER", "GIRAFFE", "GIRL", "GIVE", "GO(\u062C\u0627\u0624)", "GO(\u062C\u0627\u0624\u06BA)", "GO(\u062C\u0627\u0626\u06CC\u06BA)", "GO(\u062C\u0627\u0626\u06D2)", "GOAT", "GOAT MEAT", "GOLD", "GOOD", "GOVERNMENT", "GRANDFATHER(PATERNAL)", "GRANDMOTHER(PATERNAL)", "GRAPE", "GRAVE(BURIAL)", "GRAVEYARD", "GREED", "GREEN CHILLI", "GREY", "GROUND(LAND)", "GUARDIANSHIP", "GUAVA", "GUJARAT", "GUJRANWALA", "H(DOUBLE-HANDED-LETTER)", "H(SINGLE-HANDED-LETTER)", "HABIT", "HADITH", "HAILSTORM", "HAJJ", "HALF AN HOUR", "HAPPINESS", "HAPPY TALK", "HARD WORK", "HAS(FEMININE-\u0686\u06A9\u06CC)", "HAS(MASCULINE-\u0686\u06A9\u0627)", "HATE", "HAVE(\u0686\u06A9\u06D2)", "HAZRAT ABU BAKR", "HAZRAT ALI", "HAZRAT MOHAMMAD", "HAZRAT OMAR", "HAZRAT OSMAN", "HEART BROKEN", "HEAT(NOUN)", "HEAVEN", "HELL", "HELP", "HERE", "HINDU", "HOLIDAY", "HORSE", "HOSPITAL", "HOSTEL", "HOT", "HOTEL", "HOUSE", "HOW(FEMININE-\u06A9\u06CC\u0633\u06CC)", "HOW(MASCULINE-\u06A9\u06CC\u0633\u0627)", "HOW(\u06A9\u06CC\u0633\u06D2)", "HURRY", "HUSBAND", "I(DOUBLE-HANDED-LETTER)", "I(ME)", "I(SINGLE-HANDED-LETTER)", "ICECREAM", "IDENTITY CARD", "IGNORE", "ILL", "ILLITERACY", "IMAM", "IN", "INCLUDE", "INDEED", "INDIA", "INFIDEL", "INFLATION(ECONOMIC)", "INFORMATION", "ING(\u0631\u06C1\u0627)", "ING(\u0631\u06C1\u0648)", "ING(\u0631\u06C1\u06CC)", "ING(\u0631\u06C1\u06CC\u06BA)", "ING(\u0631\u06C1\u06D2)", "INK", "INTERESTING", "IRAN", "IRAQ", "IRON(METAL)", "IRRIGATION", "IS", "ISHA", "ISLAMABAD", "ISLAMIAT", "IT", "J(DOUBLE-HANDED-LETTER)", "J(SINGLE-HANDED-LETTER)", "JAMUN", "JANUARY", "JAPAN", "JEANS PANTS", "JHELUM", "JIHAD", "JOB", "JOKE", "JUDGE(NOUN)", "JUICE", "JULY", "JUNE", "JUNGLE", "K(DOUBLE-HANDED-LETTER)", "K(SINGLE-HANDED-LETTER)", "KALMA CHOWK", "KALMAH", "KAMEEZ", "KEBAB", "KHYBER PAKHTUNKHWA", "KUWAIT", "L(SINGLE-HANDED-LETTER)", "LABORER", "LAHORE", "LAST(FINAL)", "LAW", "LAWYER", "LAZY", "LEMON", "LENTIL", "LIBERTY(PLACE)", "LIBRARY", "LIE(UNTRUTH)", "LIMESTONE", "LION", "LOAN", "M(DOUBLE-HANDED-LETTER)", "M(SINGLE-HANDED-LETTER)", "MAGHRIB", "MAKE", "MAN(NOUN)", "MANGO", "MARCH(MONTH)", "MARKET", "MASCULINE", "MATERNAL GRANDFATHER", "MATERNAL GRANDMOTHER", "MAY(MONTH)", "ME", "MEDICINE(DRUG)", "MEETING(NOUN)", "MELON", "MERCY", "MIDDLE", "MILK", "MINAR E PAKISTAN", "MINE(FEMININE-\u0645\u06CC\u0631\u06CC)", "MINE(MASCULINE-\u0645\u06CC\u0631\u0627)", "MINE(\u0645\u06CC\u0631\u06D2)", "MINUTE(UNIT-OF-TIME)", "MISER", "MONITOR(PREFECT)", "MONKEY", "MONOTHEISM", "MONTH", "MOON", "MORNING", "MOSQUE", "MOTHER", "MOTORCYCLE", "MOUNTAIN", "MOVIE", "MULTAN", "MURREE", "MUSEUM", "MUSLIM", "N(DOUBLE-HANDED-LETTER)", "N(SINGLE-HANDED-LETTER)", "NAAN", "NAME", "NAWAB", "NEAR", "NECESSARY", "NEIGHBORS", "NEW", "NEWSPAPER", "NEXT", "NIGHT", "NO", "NOISE", "NONSENSE", "NOODLES", "NOON", "NOTEBOOK", "NOW(\u0627\u0628)", "O(SINGLE-HANDED-LETTER)", "OBEDIENCE", "OF(FEMININE-\u06A9\u06CC)", "OF(MASCULINE-\u06A9\u0627)", "OF(\u06A9\u06D2)", "OFFICE", "OKRA", "OLD MAN", "OLD WOMAN", "ON(AT)", "ONION", "ORANGE(COLOR)", "ORANGE(FRUIT)", "OUR(FEMININE-\u06C1\u0645\u0627\u0631\u06CC)", "OUR(MASCULINE-\u06C1\u0645\u0627\u0631\u0627)", "OUR(\u06C1\u0645\u0627\u0631\u06D2)", "OWL", "OWN(ADJECTIVE-\u0627\u067E\u0646\u0627)", "OWN(ADJECTIVE-\u0627\u067E\u0646\u06CC)", "OWN(ADJECTIVE-\u0627\u067E\u0646\u06D2)", "OWNER", "P(DOUBLE-HANDED-LETTER)", "P(SINGLE-HANDED-LETTER)", "PAK STUDY", "PANTS(TROUSERS)", "PAPA", "PARROT", "PASS(SUCCEED)", "PATIENT(SICK)", "PEACOCK", "PEN", "PENALTY", "PENCIL", "PEOPLE", "PERHAPS", "PESHAWAR", "PHOTO", "PIGEON", "PINEAPPLE", "PINK", "PLACE", "PLANTS", "PLAY(SPORTS)", "PLEASANT", "PLURAL", "POET", "POLICE MAN", "POMEGRANATE", "POPULATION", "POST OFFICE", "POTATO", "POVERTY", "PREACH", "PRIDE", "PRIME MINISTER", "PRINCIPAL", "PRINCIPLE", "PROCESSION", "PROGRAMME", "PROMISE", "PROPHET", "PROVINCE", "PUNCTUALITY", "PUNISH", "PUNJAB", "PURPLE", "PURPOSE", "Q(DOUBLE-HANDED-LETTER)", "Q(SINGLE-HANDED-LETTER)", "QUAID-E-AZAM", "QUICK", "QURAN", "R(DOUBLE-HANDED-LETTER)", "R(SINGLE-HANDED-LETTER)", "RADISH", "RAILWAY STATION", "RAIN", "RAINBOW", "RAT", "RAWALPINDI", "REBELLION", "RECONCILE", "RED", "RED CHILLI", "RELATIVE(FAMILY)", "RELAX", "RESPECT", "RESPONSIBLE", "RESTAURANT", "RESULT", "REWARD(SPIRITUAL)", "RICE", "RICKSHAW", "RIGHT NOW(\u0627\u0628\u06BE\u06CC)", "RIGHT(ENTITLEMENT)", "RIVER", "ROAD", "ROTI", "RUMOR", "S(DOUBLE-HANDED-LETTER)", "S(SINGLE-HANDED-LETTER)", "SAFE", "SAHIWAL", "SALAT", "SALT", "SAMOSA", "SARGODHA", "SATAN", "SATURDAY", "SAUDI ARABIA", "SCALE(RULER)", "SCARF", "SCHOOL", "SCHOOL CANTEEN", "SCIENCE", "SEA", "SEARCH", "SECOND(UNIT-OF-TIME)", "SECURITY GUARD", "SEE(\u062F\u06CC\u06A9\u06BE\u0648)", "SEE(\u062F\u06CC\u06A9\u06BE\u0648\u06BA)", "SEE(\u062F\u06CC\u06A9\u06BE\u06CC\u06BA)", "SEE(\u062F\u06CC\u06A9\u06BE\u06D2)", "SEEN(\u062F\u06CC\u06A9\u06BE\u0627)", "SEEN(\u062F\u06CC\u06A9\u06BE\u06CC)", "SELFISHNESS", "SERVANT", "SHADOW", "SHAME", "SHARPENER", "SHEIKHUPURA", "SHIP(BOAT)", "SHIRT", "SHOP", "SIALKOT", "SILVER", "SIN", "SINDH", "SINGULAR", "SISTER", "SISTER'S DAUGHTER", "SISTER'S SON", "SKY", "SLIPPERS", "SNATCH", "SOCIETY", "SOLIDER", "SON", "SOUP", "SPARROW", "SPECTACLE", "SPINACH", "SPOILED", "SPORTS", "SPRING(SEASON)", "SPRING(WATER-BASIN)", "SPY", "STADIUM", "STAFFROOM", "STAPLER", "STARS", "START", "STORM", "STORY", "STRAWBERRY", "STREETS", "STROLL", "STUBBORNNESS", "STUDENT", "SUDDEN", "SUGAR", "SUGARCANE", "SUGGESTION", "SUN", "SUNDAY", "SWEETS", "SYSTEM", "T(DOUBLE-HANDED-LETTER)", "T(SINGLE-HANDED-LETTER)", "TABLE(FURNITURE)", "TAX", "TEA", "TEACHER", "TELEVISION", "THAT", "THERE", "THIEF", "THIRST", "THURSDAY", "TILL(LIMIT)", "TIME", "TIMETABLE", "TO", "TODAY", "TOFFEE", "TOMATO", "TOMB", "TOMORROW", "TOOLS", "TORTOISE", "TRACTOR", "TRAIN(VEHICLE)", "TRANSFORM", "TREE", "TROUBLE", "TRUE", "TRY", "TURKEY(COUNTRY)", "U(DOUBLE-HANDED-LETTER)", "U(SINGLE-HANDED-LETTER)", "UNCLE(FATHER'S-SISTER'S-HUSBAND-\u067E\u06BE\u0648\u067E\u06BE\u0627)", "UNCLE(FATHER'S-YOUNGER-BROTHER-\u0686\u0686\u0627)", "UNCLE(MOTHER'S-BROTHER-\u0645\u0627\u0645\u0648\u06BA)", "UNCLE(MOTHER'S-SISTER'S-HUSBAND-\u062E\u0627\u0644\u0648)", "UNHAPPY", "UNIFORM(COSTUME)", "UNIVERSITY", "UNNECESSARY", "UNOCCUPIED", "UNWELL", "UPSET", "URDU", "US(WE)", "USE", "V(DOUBLE-HANDED-LETTER)", "V(SINGLE-HANDED-LETTER)", "VAN", "VARIOUS", "VEGETABLES", "VERSE(QURAN)", "VERY", "VILLAGE", "VOLCANO", "W(DOUBLE-HANDED-LETTER)", "W(SINGLE-HANDED-LETTER)", "WAIT", "WAKE", "WALK", "WAS(FEMININE-\u062A\u06BE\u06CC)", "WAS(MASCULINE-\u062A\u06BE\u0627)", "WASHROOM", "WATERMELON", "WE", "WEAK", "WEALTH", "WEATHER", "WEDDING", "WEEK", "WELCOME(RECEPTION)", "WENT(FEMININE-\u06AF\u064A\u0654\u06CC)", "WENT(MASCULINE-\u06AF\u06CC\u0627)", "WENT(\u06AF\u064A\u0654\u06D2)", "WERE(\u062A\u06BE\u06D2)", "WHAT", "WHEN", "WHITE", "WHO", "WHOM", "WIFE", "WILL(FEMININE-\u06AF\u06CC)", "WILL(MASCULINE-\u06AF\u0627)", "WILL(\u06AF\u06D2)", "WISE", "WITH", "WOMAN", "WORD", "WORK", "WORKSHY", "WORLD", "WORRY", "WRONG", "X(DOUBLE-HANDED-LETTER)", "X(SINGLE-HANDED-LETTER)", "Y(DOUBLE-HANDED-LETTER)", "Y(SINGLE-HANDED-LETTER)", "YEAR", "YELLOW", "YOGURT", "YOU(FORMAL-\u0622\u067E)", "YOU(\u062A\u0645)", "YOU(\u062A\u0645\u06C1\u06CC\u06BA)", "YOUR(\u062A\u0645\u06C1\u0627\u0631\u0627)", "YOUR(\u062A\u0645\u06C1\u0627\u0631\u06CC)", "YOUR(\u062A\u0645\u06C1\u0627\u0631\u06D2)", "Z(DOUBLE-HANDED-LETTER)", "Z(SINGLE-HANDED-LETTER)", "ZAKAT", "ZOO", "ZUHR", "\u0622", "\u062A", "\u062C", "\u0686", "\u062E", "\u0630", "\u0691", "\u0698", "\u0634", "\u0635", "\u0636", "\u0637", "\u0638", "\u0639", "\u063A", "\u06BA", "\u06BE", "\u06C1"];

// lib/model-adapters.ts
var LANGUAGE_IDS = [
  "asl",
  "bsl",
  "isl",
  "lse",
  "auslan",
  "csl",
  "lsf",
  "dgs",
  "libras",
  "lsa",
  "nzsl",
  "jsl",
  "ksl",
  "tid",
  "uaesl",
  "ssl",
  "egysl",
  "lis",
  "lgp",
  "ngt",
  "vgt",
  "dsgs",
  "irsl",
  "pjm",
  "usl",
  "rsl",
  "lsm",
  "lsc",
  "lsch",
  "lsp",
  "sasl",
  "ksl_ke",
  "bisindo",
  "bim",
  "sgsl",
  "tsl",
  "fsl",
  "psl",
  "bdsl",
  "vsl"
];
var WLASL2000_GLOSSES = labels_default;
var title2 = (value) => value.toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
var ASL_BUILT_IN_VOCABULARY = WLASL2000_GLOSSES.map((gloss) => ({
  gloss,
  text: title2(gloss),
  category: "learning",
  recognition: "built-in"
}));
var ASL_VOCABULARY = ASL_BUILT_IN_VOCABULARY;
var PERSONAL_STARTER_GLOSSES = [
  ["HELLO", "GOODBYE", "PLEASE", "THANK YOU", "SORRY", "EXCUSE ME", "YES", "NO", "MAYBE", "OKAY", "HELP", "STOP", "WAIT", "AGAIN", "UNDERSTAND", "DON'T UNDERSTAND", "NICE", "WELCOME", "READY", "FINISH"],
  ["PERSON", "MAN", "WOMAN", "CHILD", "BABY", "FRIEND", "NEIGHBOUR", "TEACHER", "STUDENT", "DOCTOR", "NURSE", "DRIVER", "CUSTOMER", "VISITOR", "MOTHER", "FATHER", "SISTER", "BROTHER", "GRANDMOTHER", "GRANDFATHER"],
  ["FAMILY", "PARENT", "SON", "DAUGHTER", "HUSBAND", "WIFE", "PARTNER", "AUNT", "UNCLE", "COUSIN", "RELATIVE", "MARRIED", "SINGLE", "LOVE", "MISS", "MEET", "CALL", "INVITE", "CELEBRATE", "TOGETHER"],
  ["GO", "COME", "LEAVE", "ARRIVE", "WALK", "RUN", "SIT", "STAND", "OPEN", "CLOSE", "GIVE", "TAKE", "PUT", "FIND", "LOSE", "BUY", "SELL", "PAY", "CHOOSE", "CHANGE"],
  ["WAKE UP", "SLEEP", "SHOWER", "WASH", "DRESS", "COOK", "CLEAN", "EAT", "DRINK", "REST", "PLAY", "WATCH", "LISTEN", "READ", "WRITE", "SIGN", "TALK", "THINK", "REMEMBER", "FORGET"],
  ["FOOD", "BREAD", "RICE", "NOODLES", "PASTA", "SOUP", "SALAD", "CHICKEN", "FISH", "MEAT", "EGG", "CHEESE", "FRUIT", "APPLE", "BANANA", "ORANGE", "VEGETABLE", "PIZZA", "CAKE", "SWEET"],
  ["WATER", "TEA", "COFFEE", "JUICE", "MILK", "HOT", "COLD", "HUNGRY", "THIRSTY", "BREAKFAST", "LUNCH", "DINNER", "SNACK", "RESTAURANT", "MENU", "BILL", "DELICIOUS", "SPICY", "SUGAR", "SALT"],
  ["HAPPY", "SAD", "ANGRY", "WORRIED", "SCARED", "TIRED", "EXCITED", "SURPRISED", "BORED", "CONFUSED", "PROUD", "SHY", "CALM", "STRESSED", "SICK", "BETTER", "WORSE", "BUSY", "FREE", "LUCKY"],
  ["HOME", "SCHOOL", "UNIVERSITY", "OFFICE", "SHOP", "MARKET", "HOSPITAL", "PHARMACY", "BANK", "HOTEL", "AIRPORT", "STATION", "PARK", "BEACH", "MOSQUE", "CHURCH", "TOILET", "KITCHEN", "BEDROOM", "BATHROOM"],
  ["TODAY", "TOMORROW", "YESTERDAY", "NOW", "LATER", "EARLY", "LATE", "MORNING", "AFTERNOON", "EVENING", "NIGHT", "WEEK", "MONTH", "YEAR", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "WEEKEND"],
  ["ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE", "TEN", "ELEVEN", "TWELVE", "TWENTY", "FIFTY", "HUNDRED", "THOUSAND", "FIRST", "LAST", "MORE", "LESS"],
  ["BLACK", "WHITE", "RED", "BLUE", "GREEN", "YELLOW", "ORANGE COLOUR", "PURPLE", "PINK", "BROWN", "GREY", "GOLD", "SILVER", "LIGHT", "DARK", "BRIGHT", "COLOUR", "SAME", "DIFFERENT", "BEAUTIFUL"],
  ["SUN", "RAIN", "WIND", "CLOUD", "STORM", "HOT WEATHER", "COLD WEATHER", "WEATHER", "UMBRELLA", "SUMMER", "WINTER", "SPRING", "AUTUMN", "DAY", "TEMPERATURE", "WET", "DRY", "DUST", "FLOOD", "SUNNY"],
  ["LEARN", "STUDY", "CLASS", "COURSE", "BOOK", "PAPER", "PEN", "COMPUTER", "EXAM", "QUESTION", "ANSWER", "EXPLAIN", "PRACTICE", "CORRECT", "WRONG", "EASY", "DIFFICULT", "IDEA", "PROJECT", "HOMEWORK"],
  ["PHONE", "MOBILE", "INTERNET", "EMAIL", "MESSAGE", "VIDEO", "PHOTO", "CAMERA", "CHARGER", "BATTERY", "SCREEN", "KEYBOARD", "PASSWORD", "WEBSITE", "DOWNLOAD", "UPLOAD", "ONLINE", "OFFLINE", "MACHINE", "ROBOT"],
  ["PAIN", "HEADACHE", "MEDICINE", "APPOINTMENT", "EMERGENCY", "ALLERGY", "INJURY", "BLOOD", "HEART", "BREATHE", "DIZZY", "FEVER", "COUGH", "MASK", "HEALTHY", "EXERCISE", "GYM", "SWIM", "SLEEPY", "RECOVER"],
  ["DANGER", "SAFE", "POLICE", "FIRE", "ACCIDENT", "LOST", "ADDRESS", "NAME", "PHONE NUMBER", "CONTACT", "NEED ASSISTANCE", "CALL POLICE", "CALL AMBULANCE", "EXIT", "ENTRANCE", "LOCK", "UNLOCK", "CAREFUL", "WARNING", "PROBLEM"],
  ["CAR", "BUS", "TAXI", "TRAIN", "METRO", "PLANE", "BOAT", "BICYCLE", "ROAD", "TRAFFIC", "TICKET", "MAP", "DIRECTION", "LEFT", "RIGHT", "STRAIGHT", "NEAR", "FAR", "FAST", "SLOW"],
  ["DOOR", "WINDOW", "TABLE", "CHAIR", "BED", "SOFA", "LIGHT SWITCH", "FAN", "AIR CONDITIONING", "FRIDGE", "OVEN", "CUP", "PLATE", "BOWL", "SPOON", "FORK", "KNIFE", "KEY", "BAG", "CLOTHES"],
  ["WORK", "JOB", "MEETING", "MANAGER", "TEAM", "CLIENT", "MONEY", "PRICE", "CHEAP", "EXPENSIVE", "RECEIPT", "CASH", "CARD", "DELIVERY", "ORDER", "RETURN", "DISCOUNT", "OPEN NOW", "CLOSED", "AVAILABLE"],
  ["WHO", "WHAT", "WHERE", "WHEN", "WHY", "HOW", "WHICH", "HOW MANY", "HOW MUCH", "CAN", "CAN'T", "WANT", "NEED", "LIKE", "DON'T LIKE", "KNOW", "NOT KNOW", "HAVE", "DON'T HAVE", "SHOULD"],
  ["GOOD", "BAD", "BIG", "SMALL", "LONG", "SHORT", "NEW", "OLD", "YOUNG", "FULL", "EMPTY", "POLITE", "DIRTY", "STRONG", "WEAK", "QUIET", "LOUD", "TRUE", "FALSE", "IMPORTANT"]
];
var PERSONAL_STARTER_CONCEPTS = Array.from(/* @__PURE__ */ new Set([
  ...WLASL2000_GLOSSES,
  ...PERSONAL_STARTER_GLOSSES.flat()
]));
var PERSONAL_STARTER_VOCABULARY = PERSONAL_STARTER_CONCEPTS.map((gloss) => ({ gloss, text: title2(gloss), category: "learning", recognition: "personal-calibration" }));
function personalLanguage({ id: id2, shortName, language, speechLocale }) {
  return {
    id: id2,
    shortName,
    language,
    status: "personal",
    modelFile: "On-device signer-taught landmark recognizer",
    automaticVocabularyCount: 0,
    vocabulary: PERSONAL_STARTER_CONCEPTS,
    inputFormat: "24 normalised hand, face and upper-body landmark samples per recorded example",
    sequenceLength: 24,
    confidenceThreshold: 0.76,
    decoder: "Language-scoped, signer-specific dynamic-time-warping templates stored only on this device",
    postProcessing: "Confidence gate, competing-sign margin, temporal consensus and duplicate suppression",
    version: "personal-dtw-v2",
    dataset: "No third-party training dataset is bundled; recognition uses only landmark examples recorded by the signer.",
    speechLocale,
    summary: `${PERSONAL_STARTER_CONCEPTS.length.toLocaleString()} concept prompts and unlimited custom signs, ready to teach privately on this device.`
  };
}
var MODEL_ADAPTERS = {
  asl: {
    id: "asl",
    shortName: "ASL",
    language: "American Sign Language",
    status: "experimental",
    modelFile: "Official WLASL2000 Pose-TGCN + MediaPipe vision + personal-DTW-v1",
    automaticVocabularyCount: 2e3,
    vocabulary: ASL_VOCABULARY.map((entry) => entry.gloss),
    inputFormat: "50 samples \xD7 55 two-dimensional upper-body and hand landmarks",
    sequenceLength: 50,
    confidenceThreshold: 0.62,
    decoder: "Quantised on-device WLASL2000 Pose-TGCN; personal templates and seven common-sign rules take priority",
    postProcessing: "Cooldown, consensus smoothing and duplicate suppression",
    version: "0.6.0-wlasl2000-pose-tgcn",
    dataset: "Official WLASL2000 OpenPose sequences and Pose-TGCN checkpoint; WLASL data are academic/computational and non-commercial only",
    speechLocale: "en-US",
    summary: "A genuine local 2,000-sign ASL isolated-sign model. The live MediaPipe adapter remains experimental and is not unrestricted ASL translation."
  },
  lse: {
    id: "lse",
    shortName: "LSE",
    language: "Spanish Sign Language",
    status: "experimental",
    modelFile: "SWL-LSE temporal landmark model + on-device personal recognizer",
    automaticVocabularyCount: 300,
    vocabulary: PERSONAL_STARTER_CONCEPTS,
    inputFormat: "64 body-and-hand landmark frames (19 pose points + two 21-point hands, x/y/z)",
    sequenceLength: 64,
    confidenceThreshold: 0.76,
    decoder: "Locally trained SWL-LSE temporal landmark classifier; personal templates take priority",
    postProcessing: "Confidence and margin gating plus temporal consensus",
    version: "swl-lse300-temporal-landmark-v1",
    dataset: "SWL-LSE (SignaMed), 8,000 real signer sequences across 300 Spanish Sign Language health-domain signs; open Zenodo release.",
    speechLocale: "es-ES",
    summary: "A local 300-sign Spanish health-domain research model. Held-out dataset results are recorded with the model; live-camera accuracy remains unmeasured."
  },
  auslan: {
    id: "auslan",
    shortName: "AUSLAN",
    language: "Australian Sign Language",
    status: "preparing",
    modelFile: null,
    automaticVocabularyCount: 0,
    vocabulary: PERSONAL_STARTER_CONCEPTS,
    inputFormat: "Planned: video/pose sequence model using the official MM-WLAuslan data contract",
    sequenceLength: 0,
    confidenceThreshold: 0,
    decoder: "No browser checkpoint is installed yet",
    postProcessing: "No automatic output until an evaluated Auslan model is installed",
    version: "mm-wlauslan-model-pending",
    dataset: "MM-WLAuslan: 282,000+ videos, 3,215 Auslan glosses and 73 signers (CC BY-NC-SA 4.0).",
    speechLocale: "en-AU",
    summary: "Official MM-WLAuslan data is mapped for a future 3,215-gloss model. No automatic Auslan translation is claimed until that model exists."
  },
  bsl: {
    id: "bsl",
    shortName: "BSL",
    language: "British Sign Language",
    status: "experimental",
    modelFile: "Official BSL-1K Pose2Sign body-and-hands model + on-device personal recognizer",
    automaticVocabularyCount: 1064,
    vocabulary: PERSONAL_STARTER_CONCEPTS,
    inputFormat: "16 body-and-hand pose frames (OpenPose COCO-18 + two 21-point hands); private examples use 24 samples",
    sequenceLength: 16,
    confidenceThreshold: 0.82,
    decoder: "Official BSL-1K Pose2Sign browser model with WebGPU/WASM inference; personal templates take priority",
    postProcessing: "Confidence gate, temporal consensus and duplicate suppression",
    version: "bsl1k-pose2sign-bodyhands-v1 + personal-dtw-v2",
    dataset: "Official BSL-1K body-and-hands Pose2Sign checkpoint. The live MediaPipe-to-OpenPose adapter is experimental.",
    speechLocale: "en-GB",
    summary: "A genuine local 1,064-sign BSL isolated-sign model, plus a separate private vocabulary you can teach."
  },
  isl: {
    id: "isl",
    shortName: "ISL",
    language: "Indian Sign Language",
    status: "experimental",
    modelFile: "Official AI4Bharat INCLUDE-263 landmark transformer + on-device personal recognizer",
    automaticVocabularyCount: 263,
    vocabulary: PERSONAL_STARTER_CONCEPTS,
    inputFormat: "Up to 200 MediaPipe body and hand frames (134 x/y landmark features); private examples use 24 samples",
    sequenceLength: 200,
    confidenceThreshold: 0.78,
    decoder: "Official INCLUDE-263 browser transformer with WebGPU/WASM inference; personal templates take priority",
    postProcessing: "Confidence gate, temporal consensus and duplicate suppression",
    version: "include263-small-transformer-v1 + personal-dtw-v2",
    dataset: "Official AI4Bharat INCLUDE-263 landmark model (CC-BY-4.0); the live MediaPipe adapter is experimental. Personal examples require no uploaded video.",
    speechLocale: "en-IN",
    summary: "A genuine local 263-sign ISL isolated-sign model, plus a separate private vocabulary you can teach."
  },
  csl: {
    id: "csl",
    shortName: "CSL",
    language: "Chinese Sign Language",
    status: "personal",
    modelFile: "On-device personal landmark recognizer",
    automaticVocabularyCount: 0,
    vocabulary: PERSONAL_STARTER_CONCEPTS,
    inputFormat: "24 normalised hand, face and upper-body landmark samples per recorded example",
    sequenceLength: 24,
    confidenceThreshold: 0.76,
    decoder: "Signer-specific dynamic-time-warping templates, stored only on this device",
    postProcessing: "Confidence gate, temporal consensus and duplicate suppression",
    version: "personal-dtw-v2",
    dataset: "SLR500 and CSL-Daily remain future shared-model sources; personal examples do not use or redistribute those datasets.",
    speechLocale: "zh-CN",
    summary: "2,000+ built-in CSL starter concepts, ready to teach privately on this device."
  },
  lsf: personalLanguage({ id: "lsf", shortName: "LSF", language: "French Sign Language", speechLocale: "fr-FR" }),
  dgs: personalLanguage({ id: "dgs", shortName: "DGS", language: "German Sign Language", speechLocale: "de-DE" }),
  libras: personalLanguage({ id: "libras", shortName: "LIBRAS", language: "Brazilian Sign Language", speechLocale: "pt-BR" }),
  lsa: personalLanguage({ id: "lsa", shortName: "LSA", language: "Argentine Sign Language", speechLocale: "es-AR" }),
  nzsl: personalLanguage({ id: "nzsl", shortName: "NZSL", language: "New Zealand Sign Language", speechLocale: "en-NZ" }),
  jsl: personalLanguage({ id: "jsl", shortName: "JSL", language: "Japanese Sign Language", speechLocale: "ja-JP" }),
  ksl: personalLanguage({ id: "ksl", shortName: "KSL", language: "Korean Sign Language", speechLocale: "ko-KR" }),
  tid: personalLanguage({ id: "tid", shortName: "T\u0130D", language: "Turkish Sign Language", speechLocale: "tr-TR" }),
  uaesl: personalLanguage({ id: "uaesl", shortName: "UAE SL", language: "Emirati Sign Language", speechLocale: "ar-AE" }),
  ssl: personalLanguage({ id: "ssl", shortName: "Saudi SL", language: "Saudi Sign Language", speechLocale: "ar-SA" }),
  egysl: personalLanguage({ id: "egysl", shortName: "Egyptian SL", language: "Egyptian Sign Language", speechLocale: "ar-EG" }),
  lis: personalLanguage({ id: "lis", shortName: "LIS", language: "Italian Sign Language", speechLocale: "it-IT" }),
  lgp: personalLanguage({ id: "lgp", shortName: "LGP", language: "Portuguese Sign Language", speechLocale: "pt-PT" }),
  ngt: personalLanguage({ id: "ngt", shortName: "NGT", language: "Sign Language of the Netherlands", speechLocale: "nl-NL" }),
  vgt: personalLanguage({ id: "vgt", shortName: "VGT", language: "Flemish Sign Language", speechLocale: "nl-BE" }),
  dsgs: personalLanguage({ id: "dsgs", shortName: "DSGS", language: "Swiss German Sign Language", speechLocale: "de-CH" }),
  irsl: personalLanguage({ id: "irsl", shortName: "Irish SL", language: "Irish Sign Language", speechLocale: "en-IE" }),
  pjm: personalLanguage({ id: "pjm", shortName: "PJM", language: "Polish Sign Language", speechLocale: "pl-PL" }),
  usl: personalLanguage({ id: "usl", shortName: "USL", language: "Ukrainian Sign Language", speechLocale: "uk-UA" }),
  rsl: {
    id: "rsl",
    shortName: "RSL",
    language: "Russian Sign Language",
    speechLocale: "ru-RU",
    status: "experimental",
    modelFile: "Official Slovo MViTv2-small-32-2 ONNX",
    automaticVocabularyCount: 1e3,
    vocabulary: labels_default2.slice(0, 1e3),
    inputFormat: "32 unmirrored RGB frames, letterboxed to 224\xD7224, sampled at about 15 fps",
    sequenceLength: 32,
    confidenceThreshold: 0.85,
    decoder: "Pretrained probabilities; background rejection and competing-class margin",
    postProcessing: "Manual clip capture, idle guard; no automatic speech or transcript insertion",
    version: "slovo-mvit32-2-v1",
    dataset: "Official Slovo checkpoint and label order. Custom attribution/share-alike public licence; see the model attribution. Live-camera accuracy unmeasured.",
    summary: "967 pretrained word/phrase classes + 33 letters. No teaching required. Slow single-sign camera mode; 141 MB first load, not real-time translation."
  },
  lsm: personalLanguage({ id: "lsm", shortName: "LSM", language: "Mexican Sign Language", speechLocale: "es-MX" }),
  lsc: personalLanguage({ id: "lsc", shortName: "LSC", language: "Colombian Sign Language", speechLocale: "es-CO" }),
  lsch: personalLanguage({ id: "lsch", shortName: "LSCh", language: "Chilean Sign Language", speechLocale: "es-CL" }),
  lsp: personalLanguage({ id: "lsp", shortName: "LSP", language: "Peruvian Sign Language", speechLocale: "es-PE" }),
  sasl: personalLanguage({ id: "sasl", shortName: "SASL", language: "South African Sign Language", speechLocale: "en-ZA" }),
  ksl_ke: personalLanguage({ id: "ksl_ke", shortName: "KSL \xB7 Kenya", language: "Kenyan Sign Language", speechLocale: "en-KE" }),
  bisindo: personalLanguage({ id: "bisindo", shortName: "BISINDO", language: "Indonesian Sign Language", speechLocale: "id-ID" }),
  bim: personalLanguage({ id: "bim", shortName: "BIM", language: "Malaysian Sign Language", speechLocale: "ms-MY" }),
  sgsl: personalLanguage({ id: "sgsl", shortName: "SgSL", language: "Singapore Sign Language", speechLocale: "en-SG" }),
  tsl: personalLanguage({ id: "tsl", shortName: "TSL", language: "Thai Sign Language", speechLocale: "th-TH" }),
  fsl: personalLanguage({ id: "fsl", shortName: "FSL", language: "Filipino Sign Language", speechLocale: "en-PH" }),
  psl: {
    id: "psl",
    shortName: "PSL",
    language: "Pakistan Sign Language",
    speechLocale: "ur-PK",
    status: "experimental",
    modelFile: "775 official HFAD dictionary reference signs + on-device DTW matching",
    automaticVocabularyCount: 775,
    vocabulary: labels_default4,
    inputFormat: "24 normalised hand and upper-body landmark samples, matched by dynamic time warping",
    sequenceLength: 24,
    confidenceThreshold: 0.62,
    decoder: "One-shot nearest-neighbour match against the official HFAD dictionary reference performance for each sign; personal templates take priority",
    postProcessing: "Confidence gate, competing-sign margin, temporal consensus and duplicate suppression",
    version: "psl776-hfad-dtw-v1",
    dataset: "Hamza Foundation Academy for the Deaf (HFAD), Lahore, Pakistan, via the sign-language-translator project's dictionary release (CC BY 4.0). One official performance per sign; no accuracy evaluation exists yet.",
    summary: "775 official Pakistan Sign Language dictionary signs matched by one-shot DTW comparison, not a trained classifier. No live-camera or held-out accuracy evaluation exists yet."
  },
  bdsl: {
    id: "bdsl",
    shortName: "BdSL",
    language: "Bangla Sign Language",
    speechLocale: "en-GB",
    status: "experimental",
    modelFile: "BdSLW401 VideoMAE, verified weight-only int8 storage",
    automaticVocabularyCount: 401,
    vocabulary: labels_default3,
    inputFormat: "16 unmirrored RGB frames, full-frame bilinear antialias resize to 224\xD7224",
    sequenceLength: 16,
    confidenceThreshold: 0.85,
    decoder: "401 original class IDs with 398 distinct source English glosses",
    postProcessing: "Manual clip capture, static-scene and score rejection; no automatic speech or transcript insertion",
    version: "bdsl401-videomae-weight-only-v1",
    dataset: "BdSLW401. Model weights: CC-BY-NC-4.0. Original dataset terms: CC-BY-NC-ND-4.0. See attribution.",
    summary: "401 trained sign classes / 398 English glosses. Experimental single-sign camera mode; 97 MB initial model load and slow inference."
  },
  vsl: personalLanguage({ id: "vsl", shortName: "VSL", language: "Vietnamese Sign Language", speechLocale: "vi-VN" })
};
var LANGUAGE_LIST = LANGUAGE_IDS.map((id2) => MODEL_ADAPTERS[id2]);

// engine-v3/web/preprocess.mjs
var N_POINTS = 86;
var TMAX = 48;
var PAD = 2;
var FPS = 15;
var finite3 = (f, i) => Number.isFinite(f[i * 3]) && Number.isFinite(f[i * 3 + 1]) && Number.isFinite(f[i * 3 + 2]);
var hasHand = (f) => {
  for (let i = 0; i < 42; i++) if (Number.isFinite(f[i * 3])) return true;
  return false;
};
function prepareClip(frames2, tmax = TMAX) {
  let first = -1, last = -1;
  frames2.forEach((f, i) => {
    if (hasHand(f)) {
      if (first < 0) first = i;
      last = i;
    }
  });
  if (first < 0) return null;
  const a = Math.max(0, first - PAD), b = Math.min(frames2.length - 1, last + PAD);
  let seg = frames2.slice(a, b + 1);
  if (seg.length > tmax) {
    const n = seg.length;
    seg = Array.from({ length: tmax }, (_, k) => seg[Math.floor(k * (n - 1) / Math.max(tmax - 1, 1) + 0.5)]);
  }
  const x2 = new Float32Array(tmax * N_POINTS * 3), valid = new Float32Array(tmax * N_POINTS), fmask = new Float32Array(tmax);
  seg.forEach((f, t) => {
    fmask[t] = 1;
    for (let i = 0; i < N_POINTS; i++) {
      if (!finite3(f, i)) continue;
      valid[t * N_POINTS + i] = 1;
      const o = (t * N_POINTS + i) * 3;
      x2[o] = f[i * 3];
      x2[o + 1] = f[i * 3 + 1];
      x2[o + 2] = f[i * 3 + 2];
    }
  });
  return { x: x2, valid, fmask, span: [a, b], frames: seg.length };
}
function resampleTo15Hz(samples, t0 = samples[0]?.t, t1 = samples.at(-1)?.t) {
  if (!samples.length) return [];
  const out = [], step = 1e3 / FPS;
  let j2 = 0;
  for (let t = t0; t <= t1 + 1e-6; t += step) {
    while (j2 + 1 < samples.length && samples[j2 + 1].t <= t) j2++;
    const A = samples[j2], B = samples[Math.min(j2 + 1, samples.length - 1)];
    const f = new Float32Array(N_POINTS * 3).fill(NaN);
    const w = B.t > A.t ? Math.min(1, Math.max(0, (t - A.t) / (B.t - A.t))) : 0;
    for (let i = 0; i < N_POINTS; i++) {
      const ha2 = finite3(A.f, i), hb = finite3(B.f, i);
      for (let c = 0; c < 3; c++) {
        const k = i * 3 + c;
        if (ha2 && hb) f[k] = A.f[k] * (1 - w) + B.f[k] * w;
        else if (ha2 && w <= 0.5) f[k] = A.f[k];
        else if (hb && w > 0.5) f[k] = B.f[k];
      }
    }
    out.push(f);
  }
  return out;
}
function signingEvidence(f) {
  const ls2 = 42 + 7, rs3 = 42 + 8;
  const haveSh = Number.isFinite(f[ls2 * 3 + 1]) && Number.isFinite(f[rs3 * 3 + 1]);
  let limit = Infinity;
  if (haveSh) {
    const sw = Math.hypot(f[ls2 * 3] - f[rs3 * 3], f[ls2 * 3 + 1] - f[rs3 * 3 + 1]);
    limit = (f[ls2 * 3 + 1] + f[rs3 * 3 + 1]) / 2 + 1.3 * sw;
  }
  for (const w of [0, 21]) if (Number.isFinite(f[w * 3 + 1]) && f[w * 3 + 1] < limit) return true;
  return false;
}

// lib/asl-v31-segmenter.ts
var HAND_GAP_MS = 500;
var MAX_SEGMENT_MS = 4e3;
var MARGIN_MS = 600;
var MIN_OBSERVED_HAND_FRAMES = 3;
var MAX_SAMPLES = 192;
var AslV31Segmenter = class {
  constructor(options = {}) {
    this.samples = [];
    this.active = null;
    this.waitingForRestSince = null;
    /** Session counters for developer diagnostics; reset() keeps them, resetStats() clears them. */
    this.stats = { opened: 0, completed: 0, capped: 0, tooFewHands: 0 };
    this.options = options;
    this.restAware = options.restAware ?? true;
  }
  resetStats() {
    Object.assign(this.stats, { opened: 0, completed: 0, capped: 0, tooFewHands: 0 });
  }
  reset() {
    this.samples = [];
    this.active = null;
    this.waitingForRestSince = null;
  }
  suppressCurrentSegment() {
    const last = this.samples.at(-1);
    const stillVisible = last && hasHand(last.f);
    this.reset();
    if (stillVisible) this.waitingForRestSince = last.t;
  }
  observe(timestamp, features) {
    if (!Number.isFinite(timestamp) || features?.length !== N_POINTS * 3) {
      this.reset();
      return { reason: "hands" };
    }
    const previous = this.samples.at(-1);
    if (previous && timestamp <= previous.t) this.reset();
    const anyHand = hasHand(features);
    const signing = this.restAware ? signingEvidence(features) : anyHand;
    if (this.waitingForRestSince !== null) {
      if (signing) this.waitingForRestSince = timestamp;
      if (timestamp - this.waitingForRestSince <= HAND_GAP_MS) return { reason: anyHand ? "idle" : "hands" };
      this.waitingForRestSince = null;
    }
    this.samples.push({ t: timestamp, f: features });
    while (this.samples.length > MAX_SAMPLES || this.samples[0].t < timestamp - MAX_SEGMENT_MS - MARGIN_MS * 2) {
      this.samples.shift();
    }
    if (!this.active && signingEvidence(features)) {
      this.active = { start: timestamp, lastHand: timestamp };
      this.stats.opened++;
    }
    if (!this.active) return { reason: anyHand ? "idle" : "hands" };
    if (signing) this.active.lastHand = timestamp;
    const { start, lastHand } = this.active;
    let gap = this.options.closeMs ?? HAND_GAP_MS;
    if (this.options.adaptive && !signing && timestamp - lastHand > 350) {
      const rest = this.samples.filter((s) => s.t > lastHand);
      if (rest.length >= 3 && stableRest(rest.slice(-3))) gap = 350;
    }
    const ended = !signing && timestamp - lastHand > gap;
    const reachedLimit = timestamp - start > (this.options.capMs ?? MAX_SEGMENT_MS);
    if (!ended && !reachedLimit) return { reason: "moving" };
    this.active = null;
    if (!ended) {
      this.waitingForRestSince = lastHand;
      this.stats.capped++;
    }
    const end = Math.min(timestamp, lastHand + MARGIN_MS);
    const segment = this.samples.filter((sample) => sample.t >= start - MARGIN_MS && sample.t <= end);
    this.samples = this.samples.filter((sample) => sample.t > lastHand);
    const observedHands = segment.filter((sample) => hasHand(sample.f)).length;
    if (observedHands < MIN_OBSERVED_HAND_FRAMES) {
      this.stats.tooFewHands++;
      return { reason: "hands" };
    }
    this.stats.completed++;
    return {
      reason: "ready",
      clip: resampleTo15Hz(segment),
      observedHands,
      observed: this.options.includeObservations ? segment.map((s) => s.f) : void 0
    };
  }
};
function stableRest(samples) {
  if (samples.every((s) => !hasHand(s.f))) return true;
  for (const point3 of [0, 4, 8, 12, 16, 20, 21, 25, 29, 33, 37, 41]) {
    const i = point3 * 3;
    if (samples.every((s) => !Number.isFinite(s.f[i]))) continue;
    const speed = (a, b) => Math.hypot(b.f[i] - a.f[i], b.f[i + 1] - a.f[i + 1]) * 1e3 / (b.t - a.t);
    const v1 = speed(samples[0], samples[1]), v2 = speed(samples[1], samples[2]);
    if (!(Math.max(v1, v2) < 0.18 && Math.abs(v2 - v1) < 0.08)) return false;
  }
  return true;
}

// node_modules/onnxruntime-web/dist/ort.wasm.bundle.min.mjs
var Ft2 = Object.defineProperty;
var zo2 = Object.getOwnPropertyDescriptor;
var Ho = Object.getOwnPropertyNames;
var Vo = Object.prototype.hasOwnProperty;
var Nt = ((t) => typeof __require < "u" ? __require : typeof Proxy < "u" ? new Proxy(t, { get: (r, s) => (typeof __require < "u" ? __require : r)[s] }) : t)(function(t) {
  if (typeof __require < "u") return __require.apply(this, arguments);
  throw Error('Dynamic require of "' + t + '" is not supported');
});
var L2 = (t, r) => () => (t && (r = t(t = 0)), r);
var Xe = (t, r) => {
  for (var s in r) Ft2(t, s, { get: r[s], enumerable: true });
};
var jo = (t, r, s, n) => {
  if (r && typeof r == "object" || typeof r == "function") for (let a of Ho(r)) !Vo.call(t, a) && a !== s && Ft2(t, a, { get: () => r[a], enumerable: !(n = zo2(r, a)) || n.enumerable });
  return t;
};
var kt2 = (t) => jo(Ft2({}, "__esModule", { value: true }), t);
var Qe2;
var we2;
var Ge;
var Yo;
var Qr2;
var Wt2 = L2(() => {
  "use strict";
  Qe2 = /* @__PURE__ */ new Map(), we2 = [], Ge = (t, r, s) => {
    if (r && typeof r.init == "function" && typeof r.createInferenceSessionHandler == "function") {
      let n = Qe2.get(t);
      if (n === void 0) Qe2.set(t, { backend: r, priority: s });
      else {
        if (n.priority > s) return;
        if (n.priority === s && n.backend !== r) throw new Error(`cannot register backend "${t}" using priority ${s}`);
      }
      if (s >= 0) {
        let a = we2.indexOf(t);
        a !== -1 && we2.splice(a, 1);
        for (let c = 0; c < we2.length; c++) if (Qe2.get(we2[c]).priority <= s) {
          we2.splice(c, 0, t);
          return;
        }
        we2.push(t);
      }
      return;
    }
    throw new TypeError("not a valid backend");
  }, Yo = async (t) => {
    let r = Qe2.get(t);
    if (!r) return "backend not found.";
    if (r.initialized) return r.backend;
    if (r.aborted) return r.error;
    {
      let s = !!r.initPromise;
      try {
        return s || (r.initPromise = r.backend.init(t)), await r.initPromise, r.initialized = true, r.backend;
      } catch (n) {
        return s || (r.error = `${n}`, r.aborted = true), r.error;
      } finally {
        delete r.initPromise;
      }
    }
  }, Qr2 = async (t) => {
    let r = t.executionProviders || [], s = r.map((d) => typeof d == "string" ? d : d.name), n = s.length === 0 ? we2 : s, a, c = [], f = /* @__PURE__ */ new Set();
    for (let d of n) {
      let m = await Yo(d);
      typeof m == "string" ? c.push({ name: d, err: m }) : (a || (a = m), a === m && f.add(d));
    }
    if (!a) throw new Error(`no available backend found. ERR: ${c.map((d) => `[${d.name}] ${d.err}`).join(", ")}`);
    for (let { name: d, err: m } of c) s.includes(d) && console.warn(`removing requested execution provider "${d}" from session options because it is not available: ${m}`);
    let i = r.filter((d) => f.has(typeof d == "string" ? d : d.name));
    return [a, new Proxy(t, { get: (d, m) => m === "executionProviders" ? i : Reflect.get(d, m) })];
  };
});
var Zr2 = L2(() => {
  "use strict";
  Wt2();
});
var Kr2;
var en2 = L2(() => {
  "use strict";
  Kr2 = "1.23.2";
});
var tn2;
var z;
var Gt2 = L2(() => {
  "use strict";
  en2();
  tn2 = "warning", z = { wasm: {}, webgl: {}, webgpu: {}, versions: { common: Kr2 }, set logLevel(t) {
    if (t !== void 0) {
      if (typeof t != "string" || ["verbose", "info", "warning", "error", "fatal"].indexOf(t) === -1) throw new Error(`Unsupported logging level: ${t}`);
      tn2 = t;
    }
  }, get logLevel() {
    return tn2;
  } };
  Object.defineProperty(z, "logLevel", { enumerable: true });
});
var F;
var rn2 = L2(() => {
  "use strict";
  Gt2();
  F = z;
});
var nn2;
var on2;
var sn2 = L2(() => {
  "use strict";
  nn2 = (t, r) => {
    let s = typeof document < "u" ? document.createElement("canvas") : new OffscreenCanvas(1, 1);
    s.width = t.dims[3], s.height = t.dims[2];
    let n = s.getContext("2d");
    if (n != null) {
      let a, c;
      r?.tensorLayout !== void 0 && r.tensorLayout === "NHWC" ? (a = t.dims[2], c = t.dims[3]) : (a = t.dims[3], c = t.dims[2]);
      let f = r?.format !== void 0 ? r.format : "RGB", i = r?.norm, d, m;
      i === void 0 || i.mean === void 0 ? d = [255, 255, 255, 255] : typeof i.mean == "number" ? d = [i.mean, i.mean, i.mean, i.mean] : (d = [i.mean[0], i.mean[1], i.mean[2], 0], i.mean[3] !== void 0 && (d[3] = i.mean[3])), i === void 0 || i.bias === void 0 ? m = [0, 0, 0, 0] : typeof i.bias == "number" ? m = [i.bias, i.bias, i.bias, i.bias] : (m = [i.bias[0], i.bias[1], i.bias[2], 0], i.bias[3] !== void 0 && (m[3] = i.bias[3]));
      let h = c * a, b = 0, w = h, y = h * 2, O = -1;
      f === "RGBA" ? (b = 0, w = h, y = h * 2, O = h * 3) : f === "RGB" ? (b = 0, w = h, y = h * 2) : f === "RBG" && (b = 0, y = h, w = h * 2);
      for (let v = 0; v < c; v++) for (let U = 0; U < a; U++) {
        let S = (t.data[b++] - m[0]) * d[0], T = (t.data[w++] - m[1]) * d[1], M = (t.data[y++] - m[2]) * d[2], B = O === -1 ? 255 : (t.data[O++] - m[3]) * d[3];
        n.fillStyle = "rgba(" + S + "," + T + "," + M + "," + B + ")", n.fillRect(U, v, 1, 1);
      }
      if ("toDataURL" in s) return s.toDataURL();
      throw new Error("toDataURL is not supported");
    } else throw new Error("Can not access image data");
  }, on2 = (t, r) => {
    let s = typeof document < "u" ? document.createElement("canvas").getContext("2d") : new OffscreenCanvas(1, 1).getContext("2d"), n;
    if (s != null) {
      let a, c, f;
      r?.tensorLayout !== void 0 && r.tensorLayout === "NHWC" ? (a = t.dims[2], c = t.dims[1], f = t.dims[3]) : (a = t.dims[3], c = t.dims[2], f = t.dims[1]);
      let i = r !== void 0 && r.format !== void 0 ? r.format : "RGB", d = r?.norm, m, h;
      d === void 0 || d.mean === void 0 ? m = [255, 255, 255, 255] : typeof d.mean == "number" ? m = [d.mean, d.mean, d.mean, d.mean] : (m = [d.mean[0], d.mean[1], d.mean[2], 255], d.mean[3] !== void 0 && (m[3] = d.mean[3])), d === void 0 || d.bias === void 0 ? h = [0, 0, 0, 0] : typeof d.bias == "number" ? h = [d.bias, d.bias, d.bias, d.bias] : (h = [d.bias[0], d.bias[1], d.bias[2], 0], d.bias[3] !== void 0 && (h[3] = d.bias[3]));
      let b = c * a;
      if (r !== void 0 && (r.format !== void 0 && f === 4 && r.format !== "RGBA" || f === 3 && r.format !== "RGB" && r.format !== "BGR")) throw new Error("Tensor format doesn't match input tensor dims");
      let w = 4, y = 0, O = 1, v = 2, U = 3, S = 0, T = b, M = b * 2, B = -1;
      i === "RGBA" ? (S = 0, T = b, M = b * 2, B = b * 3) : i === "RGB" ? (S = 0, T = b, M = b * 2) : i === "RBG" && (S = 0, M = b, T = b * 2), n = s.createImageData(a, c);
      for (let D = 0; D < c * a; y += w, O += w, v += w, U += w, D++) n.data[y] = (t.data[S++] - h[0]) * m[0], n.data[O] = (t.data[T++] - h[1]) * m[1], n.data[v] = (t.data[M++] - h[2]) * m[2], n.data[U] = B === -1 ? 255 : (t.data[B++] - h[3]) * m[3];
    } else throw new Error("Can not access image data");
    return n;
  };
});
var $t2;
var an2;
var un2;
var fn2;
var cn2;
var ln2;
var dn2 = L2(() => {
  "use strict";
  Ze2();
  $t2 = (t, r) => {
    if (t === void 0) throw new Error("Image buffer must be defined");
    if (r.height === void 0 || r.width === void 0) throw new Error("Image height and width must be defined");
    if (r.tensorLayout === "NHWC") throw new Error("NHWC Tensor layout is not supported yet");
    let { height: s, width: n } = r, a = r.norm ?? { mean: 255, bias: 0 }, c, f;
    typeof a.mean == "number" ? c = [a.mean, a.mean, a.mean, a.mean] : c = [a.mean[0], a.mean[1], a.mean[2], a.mean[3] ?? 255], typeof a.bias == "number" ? f = [a.bias, a.bias, a.bias, a.bias] : f = [a.bias[0], a.bias[1], a.bias[2], a.bias[3] ?? 0];
    let i = r.format !== void 0 ? r.format : "RGBA", d = r.tensorFormat !== void 0 && r.tensorFormat !== void 0 ? r.tensorFormat : "RGB", m = s * n, h = d === "RGBA" ? new Float32Array(m * 4) : new Float32Array(m * 3), b = 4, w = 0, y = 1, O = 2, v = 3, U = 0, S = m, T = m * 2, M = -1;
    i === "RGB" && (b = 3, w = 0, y = 1, O = 2, v = -1), d === "RGBA" ? M = m * 3 : d === "RBG" ? (U = 0, T = m, S = m * 2) : d === "BGR" && (T = 0, S = m, U = m * 2);
    for (let D = 0; D < m; D++, w += b, O += b, y += b, v += b) h[U++] = (t[w] + f[0]) / c[0], h[S++] = (t[y] + f[1]) / c[1], h[T++] = (t[O] + f[2]) / c[2], M !== -1 && v !== -1 && (h[M++] = (t[v] + f[3]) / c[3]);
    return d === "RGBA" ? new j("float32", h, [1, 4, s, n]) : new j("float32", h, [1, 3, s, n]);
  }, an2 = async (t, r) => {
    let s = typeof HTMLImageElement < "u" && t instanceof HTMLImageElement, n = typeof ImageData < "u" && t instanceof ImageData, a = typeof ImageBitmap < "u" && t instanceof ImageBitmap, c = typeof t == "string", f, i = r ?? {}, d = () => {
      if (typeof document < "u") return document.createElement("canvas");
      if (typeof OffscreenCanvas < "u") return new OffscreenCanvas(1, 1);
      throw new Error("Canvas is not supported");
    }, m = (h) => typeof HTMLCanvasElement < "u" && h instanceof HTMLCanvasElement || h instanceof OffscreenCanvas ? h.getContext("2d") : null;
    if (s) {
      let h = d();
      h.width = t.width, h.height = t.height;
      let b = m(h);
      if (b != null) {
        let w = t.height, y = t.width;
        if (r !== void 0 && r.resizedHeight !== void 0 && r.resizedWidth !== void 0 && (w = r.resizedHeight, y = r.resizedWidth), r !== void 0) {
          if (i = r, r.tensorFormat !== void 0) throw new Error("Image input config format must be RGBA for HTMLImageElement");
          i.tensorFormat = "RGBA", i.height = w, i.width = y;
        } else i.tensorFormat = "RGBA", i.height = w, i.width = y;
        b.drawImage(t, 0, 0), f = b.getImageData(0, 0, y, w).data;
      } else throw new Error("Can not access image data");
    } else if (n) {
      let h, b;
      if (r !== void 0 && r.resizedWidth !== void 0 && r.resizedHeight !== void 0 ? (h = r.resizedHeight, b = r.resizedWidth) : (h = t.height, b = t.width), r !== void 0 && (i = r), i.format = "RGBA", i.height = h, i.width = b, r !== void 0) {
        let w = d();
        w.width = b, w.height = h;
        let y = m(w);
        if (y != null) y.putImageData(t, 0, 0), f = y.getImageData(0, 0, b, h).data;
        else throw new Error("Can not access image data");
      } else f = t.data;
    } else if (a) {
      if (r === void 0) throw new Error("Please provide image config with format for Imagebitmap");
      let h = d();
      h.width = t.width, h.height = t.height;
      let b = m(h);
      if (b != null) {
        let w = t.height, y = t.width;
        return b.drawImage(t, 0, 0, y, w), f = b.getImageData(0, 0, y, w).data, i.height = w, i.width = y, $t2(f, i);
      } else throw new Error("Can not access image data");
    } else {
      if (c) return new Promise((h, b) => {
        let w = d(), y = m(w);
        if (!t || !y) return b();
        let O = new Image();
        O.crossOrigin = "Anonymous", O.src = t, O.onload = () => {
          w.width = O.width, w.height = O.height, y.drawImage(O, 0, 0, w.width, w.height);
          let v = y.getImageData(0, 0, w.width, w.height);
          i.height = w.height, i.width = w.width, h($t2(v.data, i));
        };
      });
      throw new Error("Input data provided is not supported - aborted tensor creation");
    }
    if (f !== void 0) return $t2(f, i);
    throw new Error("Input data provided is not supported - aborted tensor creation");
  }, un2 = (t, r) => {
    let { width: s, height: n, download: a, dispose: c } = r, f = [1, n, s, 4];
    return new j({ location: "texture", type: "float32", texture: t, dims: f, download: a, dispose: c });
  }, fn2 = (t, r) => {
    let { dataType: s, dims: n, download: a, dispose: c } = r;
    return new j({ location: "gpu-buffer", type: s ?? "float32", gpuBuffer: t, dims: n, download: a, dispose: c });
  }, cn2 = (t, r) => {
    let { dataType: s, dims: n, download: a, dispose: c } = r;
    return new j({ location: "ml-tensor", type: s ?? "float32", mlTensor: t, dims: n, download: a, dispose: c });
  }, ln2 = (t, r, s) => new j({ location: "cpu-pinned", type: t, data: r, dims: s ?? [r.length] });
});
var be2;
var $e;
var pn2;
var mn2;
var hn2 = L2(() => {
  "use strict";
  be2 = /* @__PURE__ */ new Map([["float32", Float32Array], ["uint8", Uint8Array], ["int8", Int8Array], ["uint16", Uint16Array], ["int16", Int16Array], ["int32", Int32Array], ["bool", Uint8Array], ["float64", Float64Array], ["uint32", Uint32Array], ["int4", Uint8Array], ["uint4", Uint8Array]]), $e = /* @__PURE__ */ new Map([[Float32Array, "float32"], [Uint8Array, "uint8"], [Int8Array, "int8"], [Uint16Array, "uint16"], [Int16Array, "int16"], [Int32Array, "int32"], [Float64Array, "float64"], [Uint32Array, "uint32"]]), pn2 = false, mn2 = () => {
    if (!pn2) {
      pn2 = true;
      let t = typeof BigInt64Array < "u" && BigInt64Array.from, r = typeof BigUint64Array < "u" && BigUint64Array.from, s = globalThis.Float16Array, n = typeof s < "u" && s.from;
      t && (be2.set("int64", BigInt64Array), $e.set(BigInt64Array, "int64")), r && (be2.set("uint64", BigUint64Array), $e.set(BigUint64Array, "uint64")), n ? (be2.set("float16", s), $e.set(s, "float16")) : be2.set("float16", Uint16Array);
    }
  };
});
var wn;
var bn;
var gn2 = L2(() => {
  "use strict";
  Ze2();
  wn = (t) => {
    let r = 1;
    for (let s = 0; s < t.length; s++) {
      let n = t[s];
      if (typeof n != "number" || !Number.isSafeInteger(n)) throw new TypeError(`dims[${s}] must be an integer, got: ${n}`);
      if (n < 0) throw new RangeError(`dims[${s}] must be a non-negative integer, got: ${n}`);
      r *= n;
    }
    return r;
  }, bn = (t, r) => {
    switch (t.location) {
      case "cpu":
        return new j(t.type, t.data, r);
      case "cpu-pinned":
        return new j({ location: "cpu-pinned", data: t.data, type: t.type, dims: r });
      case "texture":
        return new j({ location: "texture", texture: t.texture, type: t.type, dims: r });
      case "gpu-buffer":
        return new j({ location: "gpu-buffer", gpuBuffer: t.gpuBuffer, type: t.type, dims: r });
      case "ml-tensor":
        return new j({ location: "ml-tensor", mlTensor: t.mlTensor, type: t.type, dims: r });
      default:
        throw new Error(`tensorReshape: tensor location ${t.location} is not supported`);
    }
  };
});
var j;
var Ze2 = L2(() => {
  "use strict";
  sn2();
  dn2();
  hn2();
  gn2();
  j = class {
    constructor(r, s, n) {
      mn2();
      let a, c;
      if (typeof r == "object" && "location" in r) switch (this.dataLocation = r.location, a = r.type, c = r.dims, r.location) {
        case "cpu-pinned": {
          let i = be2.get(a);
          if (!i) throw new TypeError(`unsupported type "${a}" to create tensor from pinned buffer`);
          if (!(r.data instanceof i)) throw new TypeError(`buffer should be of type ${i.name}`);
          this.cpuData = r.data;
          break;
        }
        case "texture": {
          if (a !== "float32") throw new TypeError(`unsupported type "${a}" to create tensor from texture`);
          this.gpuTextureData = r.texture, this.downloader = r.download, this.disposer = r.dispose;
          break;
        }
        case "gpu-buffer": {
          if (a !== "float32" && a !== "float16" && a !== "int32" && a !== "int64" && a !== "uint32" && a !== "uint8" && a !== "bool" && a !== "uint4" && a !== "int4") throw new TypeError(`unsupported type "${a}" to create tensor from gpu buffer`);
          this.gpuBufferData = r.gpuBuffer, this.downloader = r.download, this.disposer = r.dispose;
          break;
        }
        case "ml-tensor": {
          if (a !== "float32" && a !== "float16" && a !== "int32" && a !== "int64" && a !== "uint32" && a !== "uint64" && a !== "int8" && a !== "uint8" && a !== "bool" && a !== "uint4" && a !== "int4") throw new TypeError(`unsupported type "${a}" to create tensor from MLTensor`);
          this.mlTensorData = r.mlTensor, this.downloader = r.download, this.disposer = r.dispose;
          break;
        }
        default:
          throw new Error(`Tensor constructor: unsupported location '${this.dataLocation}'`);
      }
      else {
        let i, d;
        if (typeof r == "string") if (a = r, d = n, r === "string") {
          if (!Array.isArray(s)) throw new TypeError("A string tensor's data must be a string array.");
          i = s;
        } else {
          let m = be2.get(r);
          if (m === void 0) throw new TypeError(`Unsupported tensor type: ${r}.`);
          if (Array.isArray(s)) {
            if (r === "float16" && m === Uint16Array || r === "uint4" || r === "int4") throw new TypeError(`Creating a ${r} tensor from number array is not supported. Please use ${m.name} as data.`);
            r === "uint64" || r === "int64" ? i = m.from(s, BigInt) : i = m.from(s);
          } else if (s instanceof m) i = s;
          else if (s instanceof Uint8ClampedArray) if (r === "uint8") i = Uint8Array.from(s);
          else throw new TypeError("A Uint8ClampedArray tensor's data must be type of uint8");
          else if (r === "float16" && s instanceof Uint16Array && m !== Uint16Array) i = new globalThis.Float16Array(s.buffer, s.byteOffset, s.length);
          else throw new TypeError(`A ${a} tensor's data must be type of ${m}`);
        }
        else if (d = s, Array.isArray(r)) {
          if (r.length === 0) throw new TypeError("Tensor type cannot be inferred from an empty array.");
          let m = typeof r[0];
          if (m === "string") a = "string", i = r;
          else if (m === "boolean") a = "bool", i = Uint8Array.from(r);
          else throw new TypeError(`Invalid element type of data array: ${m}.`);
        } else if (r instanceof Uint8ClampedArray) a = "uint8", i = Uint8Array.from(r);
        else {
          let m = $e.get(r.constructor);
          if (m === void 0) throw new TypeError(`Unsupported type for tensor data: ${r.constructor}.`);
          a = m, i = r;
        }
        if (d === void 0) d = [i.length];
        else if (!Array.isArray(d)) throw new TypeError("A tensor's dims must be a number array");
        c = d, this.cpuData = i, this.dataLocation = "cpu";
      }
      let f = wn(c);
      if (this.cpuData && f !== this.cpuData.length && !((a === "uint4" || a === "int4") && Math.ceil(f / 2) === this.cpuData.length)) throw new Error(`Tensor's size(${f}) does not match data length(${this.cpuData.length}).`);
      this.type = a, this.dims = c, this.size = f;
    }
    static async fromImage(r, s) {
      return an2(r, s);
    }
    static fromTexture(r, s) {
      return un2(r, s);
    }
    static fromGpuBuffer(r, s) {
      return fn2(r, s);
    }
    static fromMLTensor(r, s) {
      return cn2(r, s);
    }
    static fromPinnedBuffer(r, s, n) {
      return ln2(r, s, n);
    }
    toDataURL(r) {
      return nn2(this, r);
    }
    toImageData(r) {
      return on2(this, r);
    }
    get data() {
      if (this.ensureValid(), !this.cpuData) throw new Error("The data is not on CPU. Use `getData()` to download GPU data to CPU, or use `texture` or `gpuBuffer` property to access the GPU data directly.");
      return this.cpuData;
    }
    get location() {
      return this.dataLocation;
    }
    get texture() {
      if (this.ensureValid(), !this.gpuTextureData) throw new Error("The data is not stored as a WebGL texture.");
      return this.gpuTextureData;
    }
    get gpuBuffer() {
      if (this.ensureValid(), !this.gpuBufferData) throw new Error("The data is not stored as a WebGPU buffer.");
      return this.gpuBufferData;
    }
    get mlTensor() {
      if (this.ensureValid(), !this.mlTensorData) throw new Error("The data is not stored as a WebNN MLTensor.");
      return this.mlTensorData;
    }
    async getData(r) {
      switch (this.ensureValid(), this.dataLocation) {
        case "cpu":
        case "cpu-pinned":
          return this.data;
        case "texture":
        case "gpu-buffer":
        case "ml-tensor": {
          if (!this.downloader) throw new Error("The current tensor is not created with a specified data downloader.");
          if (this.isDownloading) throw new Error("The current tensor is being downloaded.");
          try {
            this.isDownloading = true;
            let s = await this.downloader();
            return this.downloader = void 0, this.dataLocation = "cpu", this.cpuData = s, r && this.disposer && (this.disposer(), this.disposer = void 0), s;
          } finally {
            this.isDownloading = false;
          }
        }
        default:
          throw new Error(`cannot get data from location: ${this.dataLocation}`);
      }
    }
    dispose() {
      if (this.isDownloading) throw new Error("The current tensor is being downloaded.");
      this.disposer && (this.disposer(), this.disposer = void 0), this.cpuData = void 0, this.gpuTextureData = void 0, this.gpuBufferData = void 0, this.mlTensorData = void 0, this.downloader = void 0, this.isDownloading = void 0, this.dataLocation = "none";
    }
    ensureValid() {
      if (this.dataLocation === "none") throw new Error("The tensor is disposed.");
    }
    reshape(r) {
      if (this.ensureValid(), this.downloader || this.disposer) throw new Error("Cannot reshape a tensor that owns GPU resource.");
      return bn(this, r);
    }
  };
});
var ue2;
var zt = L2(() => {
  "use strict";
  Ze2();
  ue2 = j;
});
var yn;
var En;
var ge;
var ye2;
var Ee2;
var Te;
var Ht2 = L2(() => {
  "use strict";
  Gt2();
  yn = (t, r) => {
    (typeof z.trace > "u" ? !z.wasm.trace : !z.trace) || console.timeStamp(`${t}::ORT::${r}`);
  }, En = (t, r) => {
    let s = new Error().stack?.split(/\r\n|\r|\n/g) || [], n = false;
    for (let a = 0; a < s.length; a++) {
      if (n && !s[a].includes("TRACE_FUNC")) {
        let c = `FUNC_${t}::${s[a].trim().split(" ")[1]}`;
        r && (c += `::${r}`), yn("CPU", c);
        return;
      }
      s[a].includes("TRACE_FUNC") && (n = true);
    }
  }, ge = (t) => {
    (typeof z.trace > "u" ? !z.wasm.trace : !z.trace) || En("BEGIN", t);
  }, ye2 = (t) => {
    (typeof z.trace > "u" ? !z.wasm.trace : !z.trace) || En("END", t);
  }, Ee2 = (t) => {
    (typeof z.trace > "u" ? !z.wasm.trace : !z.trace) || console.time(`ORT::${t}`);
  }, Te = (t) => {
    (typeof z.trace > "u" ? !z.wasm.trace : !z.trace) || console.timeEnd(`ORT::${t}`);
  };
});
var Ke2;
var Tn = L2(() => {
  "use strict";
  Wt2();
  zt();
  Ht2();
  Ke2 = class t {
    constructor(r) {
      this.handler = r;
    }
    async run(r, s, n) {
      ge(), Ee2("InferenceSession.run");
      let a = {}, c = {};
      if (typeof r != "object" || r === null || r instanceof ue2 || Array.isArray(r)) throw new TypeError("'feeds' must be an object that use input names as keys and OnnxValue as corresponding values.");
      let f = true;
      if (typeof s == "object") {
        if (s === null) throw new TypeError("Unexpected argument[1]: cannot be null.");
        if (s instanceof ue2) throw new TypeError("'fetches' cannot be a Tensor");
        if (Array.isArray(s)) {
          if (s.length === 0) throw new TypeError("'fetches' cannot be an empty array.");
          f = false;
          for (let m of s) {
            if (typeof m != "string") throw new TypeError("'fetches' must be a string array or an object.");
            if (this.outputNames.indexOf(m) === -1) throw new RangeError(`'fetches' contains invalid output name: ${m}.`);
            a[m] = null;
          }
          if (typeof n == "object" && n !== null) c = n;
          else if (typeof n < "u") throw new TypeError("'options' must be an object.");
        } else {
          let m = false, h = Object.getOwnPropertyNames(s);
          for (let b of this.outputNames) if (h.indexOf(b) !== -1) {
            let w = s[b];
            (w === null || w instanceof ue2) && (m = true, f = false, a[b] = w);
          }
          if (m) {
            if (typeof n == "object" && n !== null) c = n;
            else if (typeof n < "u") throw new TypeError("'options' must be an object.");
          } else c = s;
        }
      } else if (typeof s < "u") throw new TypeError("Unexpected argument[1]: must be 'fetches' or 'options'.");
      for (let m of this.inputNames) if (typeof r[m] > "u") throw new Error(`input '${m}' is missing in 'feeds'.`);
      if (f) for (let m of this.outputNames) a[m] = null;
      let i = await this.handler.run(r, a, c), d = {};
      for (let m in i) if (Object.hasOwnProperty.call(i, m)) {
        let h = i[m];
        h instanceof ue2 ? d[m] = h : d[m] = new ue2(h.type, h.data, h.dims);
      }
      return Te("InferenceSession.run"), ye2(), d;
    }
    async release() {
      return this.handler.dispose();
    }
    static async create(r, s, n, a) {
      ge(), Ee2("InferenceSession.create");
      let c, f = {};
      if (typeof r == "string") {
        if (c = r, typeof s == "object" && s !== null) f = s;
        else if (typeof s < "u") throw new TypeError("'options' must be an object.");
      } else if (r instanceof Uint8Array) {
        if (c = r, typeof s == "object" && s !== null) f = s;
        else if (typeof s < "u") throw new TypeError("'options' must be an object.");
      } else if (r instanceof ArrayBuffer || typeof SharedArrayBuffer < "u" && r instanceof SharedArrayBuffer) {
        let h = r, b = 0, w = r.byteLength;
        if (typeof s == "object" && s !== null) f = s;
        else if (typeof s == "number") {
          if (b = s, !Number.isSafeInteger(b)) throw new RangeError("'byteOffset' must be an integer.");
          if (b < 0 || b >= h.byteLength) throw new RangeError(`'byteOffset' is out of range [0, ${h.byteLength}).`);
          if (w = r.byteLength - b, typeof n == "number") {
            if (w = n, !Number.isSafeInteger(w)) throw new RangeError("'byteLength' must be an integer.");
            if (w <= 0 || b + w > h.byteLength) throw new RangeError(`'byteLength' is out of range (0, ${h.byteLength - b}].`);
            if (typeof a == "object" && a !== null) f = a;
            else if (typeof a < "u") throw new TypeError("'options' must be an object.");
          } else if (typeof n < "u") throw new TypeError("'byteLength' must be a number.");
        } else if (typeof s < "u") throw new TypeError("'options' must be an object.");
        c = new Uint8Array(h, b, w);
      } else throw new TypeError("Unexpected argument[0]: must be 'path' or 'buffer'.");
      let [i, d] = await Qr2(f), m = await i.createInferenceSessionHandler(c, d);
      return Te("InferenceSession.create"), ye2(), new t(m);
    }
    startProfiling() {
      this.handler.startProfiling();
    }
    endProfiling() {
      this.handler.endProfiling();
    }
    get inputNames() {
      return this.handler.inputNames;
    }
    get outputNames() {
      return this.handler.outputNames;
    }
    get inputMetadata() {
      return this.handler.inputMetadata;
    }
    get outputMetadata() {
      return this.handler.outputMetadata;
    }
  };
});
var qo;
var Sn = L2(() => {
  "use strict";
  Tn();
  qo = Ke2;
});
var On = L2(() => {
  "use strict";
});
var vn = L2(() => {
  "use strict";
});
var An = L2(() => {
  "use strict";
});
var In = L2(() => {
  "use strict";
});
var Vt = {};
Xe(Vt, { InferenceSession: () => qo, TRACE: () => yn, TRACE_EVENT_BEGIN: () => Ee2, TRACE_EVENT_END: () => Te, TRACE_FUNC_BEGIN: () => ge, TRACE_FUNC_END: () => ye2, Tensor: () => ue2, env: () => F, registerBackend: () => Ge });
var pe = L2(() => {
  "use strict";
  Zr2();
  rn2();
  Sn();
  zt();
  On();
  vn();
  Ht2();
  An();
  In();
});
var et2 = L2(() => {
  "use strict";
});
var Dn = {};
Xe(Dn, { default: () => Jo });
var Bn;
var Ln2;
var Jo;
var Pn = L2(() => {
  "use strict";
  jt2();
  Se2();
  tt2();
  Bn = "ort-wasm-proxy-worker", Ln2 = globalThis.self?.name === Bn;
  Ln2 && (self.onmessage = (t) => {
    let { type: r, in: s } = t.data;
    try {
      switch (r) {
        case "init-wasm":
          rt2(s.wasm).then(() => {
            nt2(s).then(() => {
              postMessage({ type: r });
            }, (n) => {
              postMessage({ type: r, err: n });
            });
          }, (n) => {
            postMessage({ type: r, err: n });
          });
          break;
        case "init-ep": {
          let { epName: n, env: a } = s;
          ot2(a, n).then(() => {
            postMessage({ type: r });
          }, (c) => {
            postMessage({ type: r, err: c });
          });
          break;
        }
        case "copy-from": {
          let { buffer: n } = s, a = ze(n);
          postMessage({ type: r, out: a });
          break;
        }
        case "create": {
          let { model: n, options: a } = s;
          st(n, a).then((c) => {
            postMessage({ type: r, out: c });
          }, (c) => {
            postMessage({ type: r, err: c });
          });
          break;
        }
        case "release":
          at2(s), postMessage({ type: r });
          break;
        case "run": {
          let { sessionId: n, inputIndices: a, inputs: c, outputIndices: f, options: i } = s;
          it2(n, a, c, f, new Array(f.length).fill(null), i).then((d) => {
            d.some((m) => m[3] !== "cpu") ? postMessage({ type: r, err: "Proxy does not support non-cpu tensor location." }) : postMessage({ type: r, out: d }, ft([...c, ...d]));
          }, (d) => {
            postMessage({ type: r, err: d });
          });
          break;
        }
        case "end-profiling":
          ut(s), postMessage({ type: r });
          break;
        default:
      }
    } catch (n) {
      postMessage({ type: r, err: n });
    }
  });
  Jo = Ln2 ? null : (t) => new Worker(t ?? te2, { type: "module", name: Bn });
});
var xn = {};
Xe(xn, { default: () => Xo });
var Un;
var Xo;
var Qo;
var Cn = L2(() => {
  "use strict";
  Un = async function(t = {}) {
    var r, s, n = t, a = new Promise((e, o) => {
      r = e, s = o;
    }), c = typeof window == "object", f = typeof WorkerGlobalScope < "u", i = f && self.name?.startsWith("em-pthread");
    n.mountExternalData = (e, o) => {
      e.startsWith("./") && (e = e.substring(2)), (n.Sa || (n.Sa = /* @__PURE__ */ new Map())).set(e, o);
    }, n.unmountExternalData = () => {
      delete n.Sa;
    };
    var d, m, h = globalThis.SharedArrayBuffer ?? new WebAssembly.Memory({ initial: 0, maximum: 0, kb: true }).buffer.constructor, b = (e, o) => {
      throw o;
    }, w = import.meta.url, y = "";
    if (c || f) {
      try {
        y = new URL(".", w).href;
      } catch {
      }
      f && (m = (e) => {
        var o = new XMLHttpRequest();
        return o.open("GET", e, false), o.responseType = "arraybuffer", o.send(null), new Uint8Array(o.response);
      }), d = async (e) => {
        if (Re2(e)) return new Promise((u, l) => {
          var p = new XMLHttpRequest();
          p.open("GET", e, true), p.responseType = "arraybuffer", p.onload = () => {
            p.status == 200 || p.status == 0 && p.response ? u(p.response) : l(p.status);
          }, p.onerror = l, p.send(null);
        });
        var o = await fetch(e, { credentials: "same-origin" });
        if (o.ok) return o.arrayBuffer();
        throw Error(o.status + " : " + o.url);
      };
    }
    var O, v, U, S, T, M, B, D, $, V, C, ce, le2, X = console.log.bind(console), se = console.error.bind(console), Me2 = X, A = se, Q = false, Re2 = (e) => e.startsWith("file://");
    function Z() {
      return v.buffer != T.buffer && ee2(), T;
    }
    function K2() {
      return v.buffer != T.buffer && ee2(), M;
    }
    function W2() {
      return v.buffer != T.buffer && ee2(), B;
    }
    function E2() {
      return v.buffer != T.buffer && ee2(), D;
    }
    function Y() {
      return v.buffer != T.buffer && ee2(), $;
    }
    function Ae2() {
      return v.buffer != T.buffer && ee2(), V;
    }
    function fe() {
      return v.buffer != T.buffer && ee2(), ce;
    }
    if (i) {
      let e = function(o) {
        try {
          var u = o.data, l = u.Ra;
          if (l === "load") {
            let p = [];
            self.onmessage = (g) => p.push(g), self.startWorker = () => {
              postMessage({ Ra: "loaded" });
              for (let g of p) e(g);
              self.onmessage = e;
            };
            for (let g of u.Za) n[g] && !n[g].proxy || (n[g] = (...I) => {
              postMessage({ Ra: "callHandler", Ya: g, args: I });
            }, g == "print" && (Me2 = n[g]), g == "printErr" && (A = n[g]));
            v = u.fb, ee2(), le2(u.gb);
          } else if (l === "run") {
            co2(u.Qa), Ut2(u.Qa, 0, 0, 1, 0, 0), ar2(), It(u.Qa), Fe || (Fe = true);
            try {
              lo2(u.bb, u.Va);
            } catch (p) {
              if (p != "unwind") throw p;
            }
          } else u.target !== "setimmediate" && (l === "checkMailbox" ? Fe && Ye() : l && (A(`worker: received unknown command ${l}`), A(u)));
        } catch (p) {
          throw Vr2(), p;
        }
      };
      var hs2 = e, Fe = false;
      self.onunhandledrejection = (o) => {
        throw o.reason || o;
      }, self.onmessage = e;
    }
    function ee2() {
      var e = v.buffer;
      n.HEAP8 = T = new Int8Array(e), B = new Int16Array(e), n.HEAPU8 = M = new Uint8Array(e), new Uint16Array(e), n.HEAP32 = D = new Int32Array(e), n.HEAPU32 = $ = new Uint32Array(e), V = new Float32Array(e), ce = new Float64Array(e), C = new BigInt64Array(e), new BigUint64Array(e);
    }
    function ae2() {
      i ? startWorker(n) : _.$();
    }
    var ne, ie = 0, N2 = null;
    function k() {
      if (--ie == 0 && N2) {
        var e = N2;
        N2 = null, e();
      }
    }
    function J(e) {
      throw A(e = "Aborted(" + e + ")"), Q = true, e = new WebAssembly.RuntimeError(e + ". Build with -sASSERTIONS for more info."), s(e), e;
    }
    function me() {
      return { a: { j: $o2, b: mo2, E: dr, f: hr, U: wr2, A: br, C: gr, V: yr, S: Er2, L: Tr2, R: Sr2, n: Or2, B: vr2, y: Ar2, T: Ir2, z: _r, _: ho2, O: wo2, w: bo2, F: go2, t: yo2, i: Eo2, N: It, X: To2, I: So2, J: Oo2, K: vo2, G: Ur2, H: xr2, u: Cr2, q: Io2, Z: Lo, o: Do2, k: Po2, Y: _o2, d: Uo2, W: xo2, x: Co2, c: Ao2, e: Mo2, h: Ro2, v: Fo, s: No, r: ko2, P: Fr2, Q: kr2, D: vt2, g: Wr2, m: Gr2, M: $r2, l: zr2, a: v, p: Ot2 } };
    }
    class Ie {
      constructor(o) {
        __publicField(this, "name", "ExitStatus");
        this.message = `Program terminated with exit(${o})`, this.status = o;
      }
    }
    var Tt2 = (e) => {
      e.terminate(), e.onmessage = () => {
      };
    }, St2 = [], rr2 = (e) => {
      de.length == 0 && (ur2(), ir2(de[0]));
      var o = de.pop();
      if (!o) return 6;
      Ne2.push(o), he2[e.Qa] = o, o.Qa = e.Qa;
      var u = { Ra: "run", bb: e.ab, Va: e.Va, Qa: e.Qa };
      return o.postMessage(u, e.Xa), 0;
    }, _e2 = 0, R = (e, o, ...u) => {
      for (var l = 2 * u.length, p = Mt2(), g = Ct2(8 * l), I = g >>> 3, G = 0; G < u.length; G++) {
        var H = u[G];
        typeof H == "bigint" ? (C[I + 2 * G] = 1n, C[I + 2 * G + 1] = H) : (C[I + 2 * G] = 0n, fe()[I + 2 * G + 1 >>> 0] = H);
      }
      return e = jr2(e, 0, l, g, o), Je2(p), e;
    };
    function Ot2(e) {
      if (i) return R(0, 1, e);
      if (S = e, !(0 < _e2)) {
        for (var o of Ne2) Tt2(o);
        for (o of de) Tt2(o);
        de = [], Ne2 = [], he2 = {}, Q = true;
      }
      b(0, new Ie(e));
    }
    function nr2(e) {
      if (i) return R(1, 0, e);
      vt2(e);
    }
    var vt2 = (e) => {
      if (S = e, i) throw nr2(e), "unwind";
      Ot2(e);
    }, de = [], Ne2 = [], or2 = [], he2 = {}, sr2 = (e) => {
      var o = e.Qa;
      delete he2[o], de.push(e), Ne2.splice(Ne2.indexOf(e), 1), e.Qa = 0, Yr2(o);
    };
    function ar2() {
      or2.forEach((e) => e());
    }
    var ir2 = (e) => new Promise((o) => {
      e.onmessage = (p) => {
        var g = (p = p.data).Ra;
        if (p.Ta && p.Ta != Pt2()) {
          var I = he2[p.Ta];
          I ? I.postMessage(p, p.Xa) : A(`Internal error! Worker sent a message "${g}" to target pthread ${p.Ta}, but that thread no longer exists!`);
        } else g === "checkMailbox" ? Ye() : g === "spawnThread" ? rr2(p) : g === "cleanupThread" ? sr2(he2[p.cb]) : g === "loaded" ? (e.loaded = true, o(e)) : p.target === "setimmediate" ? e.postMessage(p) : g === "callHandler" ? n[p.Ya](...p.args) : g && A(`worker sent an unknown command ${g}`);
      }, e.onerror = (p) => {
        throw A(`worker sent an error! ${p.filename}:${p.lineno}: ${p.message}`), p;
      };
      var u, l = [];
      for (u of []) n.propertyIsEnumerable(u) && l.push(u);
      e.postMessage({ Ra: "load", Za: l, fb: v, gb: U });
    });
    function ur2() {
      var e = new Worker((() => {
        let o = URL;
        return import.meta.url > "file:" && import.meta.url < "file;" ? new o("ort.wasm.bundle.min.mjs", import.meta.url) : new URL(import.meta.url);
      })(), { type: "module", workerData: "em-pthread", name: "em-pthread" });
      de.push(e);
    }
    var fr, co2 = (e) => {
      ee2();
      var o = Y()[e + 52 >>> 2 >>> 0];
      e = Y()[e + 56 >>> 2 >>> 0], Xr2(o, o - e), Je2(o);
    }, cr = [], lo2 = (e, o) => {
      _e2 = 0;
      var u = cr[e];
      u || (cr[e] = u = fr.get(e)), e = u(o), 0 < _e2 ? S = e : xt2(e);
    };
    class po2 {
      constructor(o) {
        this.Ua = o - 24;
      }
    }
    function mo2(e, o, u) {
      var l = new po2(e >>>= 0);
      throw o >>>= 0, u >>>= 0, Y()[l.Ua + 16 >>> 2 >>> 0] = 0, Y()[l.Ua + 4 >>> 2 >>> 0] = o, Y()[l.Ua + 8 >>> 2 >>> 0] = u, e;
    }
    function lr2(e, o, u, l) {
      return i ? R(2, 1, e, o, u, l) : dr(e, o, u, l);
    }
    function dr(e, o, u, l) {
      if (e >>>= 0, u >>>= 0, l >>>= 0, h === void 0) return 6;
      var p = [];
      return i && p.length === 0 ? lr2(e, o >>>= 0, u, l) : (e = { ab: u, Qa: e, Va: l, Xa: p }, i ? (e.Ra = "spawnThread", postMessage(e, p), 0) : rr2(e));
    }
    var pr = typeof TextDecoder < "u" ? new TextDecoder() : void 0, mr = (e, o = 0, u = NaN) => {
      var l = (o >>>= 0) + u;
      for (u = o; e[u] && !(u >= l); ) ++u;
      if (16 < u - o && e.buffer && pr) return pr.decode(e.buffer instanceof ArrayBuffer ? e.subarray(o, u) : e.slice(o, u));
      for (l = ""; o < u; ) {
        var p = e[o++];
        if (128 & p) {
          var g = 63 & e[o++];
          if ((224 & p) == 192) l += String.fromCharCode((31 & p) << 6 | g);
          else {
            var I = 63 & e[o++];
            65536 > (p = (240 & p) == 224 ? (15 & p) << 12 | g << 6 | I : (7 & p) << 18 | g << 12 | I << 6 | 63 & e[o++]) ? l += String.fromCharCode(p) : (p -= 65536, l += String.fromCharCode(55296 | p >> 10, 56320 | 1023 & p));
          }
        } else l += String.fromCharCode(p);
      }
      return l;
    }, At = (e, o) => (e >>>= 0) ? mr(K2(), e, o) : "";
    function hr(e, o, u) {
      return i ? R(3, 1, e, o, u) : 0;
    }
    function wr2(e, o) {
      if (i) return R(4, 1, e, o);
    }
    function br(e, o) {
      if (i) return R(5, 1, e, o);
    }
    function gr(e, o, u) {
      if (i) return R(6, 1, e, o, u);
    }
    function yr(e, o, u) {
      return i ? R(7, 1, e, o, u) : 0;
    }
    function Er2(e, o) {
      if (i) return R(8, 1, e, o);
    }
    function Tr2(e, o, u) {
      if (i) return R(9, 1, e, o, u);
    }
    function Sr2(e, o, u, l) {
      if (i) return R(10, 1, e, o, u, l);
    }
    function Or2(e, o, u, l) {
      if (i) return R(11, 1, e, o, u, l);
    }
    function vr2(e, o, u, l) {
      if (i) return R(12, 1, e, o, u, l);
    }
    function Ar2(e) {
      if (i) return R(13, 1, e);
    }
    function Ir2(e, o) {
      if (i) return R(14, 1, e, o);
    }
    function _r(e, o, u) {
      if (i) return R(15, 1, e, o, u);
    }
    var ho2 = () => J("");
    function wo2(e) {
      Ut2(e >>> 0, !f, 1, !c, 131072, false), ar2();
    }
    var Br2 = (e) => {
      if (!Q) try {
        if (e(), !(0 < _e2)) try {
          i ? xt2(S) : vt2(S);
        } catch (o) {
          o instanceof Ie || o == "unwind" || b(0, o);
        }
      } catch (o) {
        o instanceof Ie || o == "unwind" || b(0, o);
      }
    };
    function It(e) {
      e >>>= 0, typeof Atomics.eb == "function" && (Atomics.eb(E2(), e >>> 2, e).value.then(Ye), e += 128, Atomics.store(E2(), e >>> 2, 1));
    }
    var Ye = () => {
      var e = Pt2();
      e && (It(e), Br2(Jr2));
    };
    function bo2(e, o) {
      (e >>>= 0) == o >>> 0 ? setTimeout(Ye) : i ? postMessage({ Ta: e, Ra: "checkMailbox" }) : (e = he2[e]) && e.postMessage({ Ra: "checkMailbox" });
    }
    var _t = [];
    function go2(e, o, u, l, p) {
      for (o >>>= 0, l /= 2, _t.length = l, u = p >>> 0 >>> 3, p = 0; p < l; p++) _t[p] = C[u + 2 * p] ? C[u + 2 * p + 1] : fe()[u + 2 * p + 1 >>> 0];
      return (o ? Hr2[o] : Go[e])(..._t);
    }
    var yo2 = () => {
      _e2 = 0;
    };
    function Eo2(e) {
      e >>>= 0, i ? postMessage({ Ra: "cleanupThread", cb: e }) : sr2(he2[e]);
    }
    function To2(e) {
    }
    function So2(e, o) {
      e = -9007199254740992 > e || 9007199254740992 < e ? NaN : Number(e), o >>>= 0, e = new Date(1e3 * e), E2()[o >>> 2 >>> 0] = e.getUTCSeconds(), E2()[o + 4 >>> 2 >>> 0] = e.getUTCMinutes(), E2()[o + 8 >>> 2 >>> 0] = e.getUTCHours(), E2()[o + 12 >>> 2 >>> 0] = e.getUTCDate(), E2()[o + 16 >>> 2 >>> 0] = e.getUTCMonth(), E2()[o + 20 >>> 2 >>> 0] = e.getUTCFullYear() - 1900, E2()[o + 24 >>> 2 >>> 0] = e.getUTCDay(), e = (e.getTime() - Date.UTC(e.getUTCFullYear(), 0, 1, 0, 0, 0, 0)) / 864e5 | 0, E2()[o + 28 >>> 2 >>> 0] = e;
    }
    var Lr2 = (e) => e % 4 == 0 && (e % 100 != 0 || e % 400 == 0), Dr2 = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335], Pr2 = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    function Oo2(e, o) {
      e = -9007199254740992 > e || 9007199254740992 < e ? NaN : Number(e), o >>>= 0, e = new Date(1e3 * e), E2()[o >>> 2 >>> 0] = e.getSeconds(), E2()[o + 4 >>> 2 >>> 0] = e.getMinutes(), E2()[o + 8 >>> 2 >>> 0] = e.getHours(), E2()[o + 12 >>> 2 >>> 0] = e.getDate(), E2()[o + 16 >>> 2 >>> 0] = e.getMonth(), E2()[o + 20 >>> 2 >>> 0] = e.getFullYear() - 1900, E2()[o + 24 >>> 2 >>> 0] = e.getDay();
      var u = (Lr2(e.getFullYear()) ? Dr2 : Pr2)[e.getMonth()] + e.getDate() - 1 | 0;
      E2()[o + 28 >>> 2 >>> 0] = u, E2()[o + 36 >>> 2 >>> 0] = -60 * e.getTimezoneOffset(), u = new Date(e.getFullYear(), 6, 1).getTimezoneOffset();
      var l = new Date(e.getFullYear(), 0, 1).getTimezoneOffset();
      e = 0 | (u != l && e.getTimezoneOffset() == Math.min(l, u)), E2()[o + 32 >>> 2 >>> 0] = e;
    }
    function vo2(e) {
      e >>>= 0;
      var o = new Date(E2()[e + 20 >>> 2 >>> 0] + 1900, E2()[e + 16 >>> 2 >>> 0], E2()[e + 12 >>> 2 >>> 0], E2()[e + 8 >>> 2 >>> 0], E2()[e + 4 >>> 2 >>> 0], E2()[e >>> 2 >>> 0], 0), u = E2()[e + 32 >>> 2 >>> 0], l = o.getTimezoneOffset(), p = new Date(o.getFullYear(), 6, 1).getTimezoneOffset(), g = new Date(o.getFullYear(), 0, 1).getTimezoneOffset(), I = Math.min(g, p);
      return 0 > u ? E2()[e + 32 >>> 2 >>> 0] = +(p != g && I == l) : 0 < u != (I == l) && (p = Math.max(g, p), o.setTime(o.getTime() + 6e4 * ((0 < u ? I : p) - l))), E2()[e + 24 >>> 2 >>> 0] = o.getDay(), u = (Lr2(o.getFullYear()) ? Dr2 : Pr2)[o.getMonth()] + o.getDate() - 1 | 0, E2()[e + 28 >>> 2 >>> 0] = u, E2()[e >>> 2 >>> 0] = o.getSeconds(), E2()[e + 4 >>> 2 >>> 0] = o.getMinutes(), E2()[e + 8 >>> 2 >>> 0] = o.getHours(), E2()[e + 12 >>> 2 >>> 0] = o.getDate(), E2()[e + 16 >>> 2 >>> 0] = o.getMonth(), E2()[e + 20 >>> 2 >>> 0] = o.getYear(), e = o.getTime(), BigInt(isNaN(e) ? -1 : e / 1e3);
    }
    function Ur2(e, o, u, l, p, g, I) {
      return i ? R(16, 1, e, o, u, l, p, g, I) : -52;
    }
    function xr2(e, o, u, l, p, g) {
      if (i) return R(17, 1, e, o, u, l, p, g);
    }
    var ke2 = {}, Ao2 = () => performance.timeOrigin + performance.now();
    function Cr2(e, o) {
      if (i) return R(18, 1, e, o);
      if (ke2[e] && (clearTimeout(ke2[e].id), delete ke2[e]), !o) return 0;
      var u = setTimeout(() => {
        delete ke2[e], Br2(() => qr2(e, performance.timeOrigin + performance.now()));
      }, o);
      return ke2[e] = { id: u, lb: o }, 0;
    }
    var Be = (e, o, u) => {
      var l = K2();
      if (o >>>= 0, 0 < u) {
        var p = o;
        u = o + u - 1;
        for (var g = 0; g < e.length; ++g) {
          var I = e.charCodeAt(g);
          if (55296 <= I && 57343 >= I && (I = 65536 + ((1023 & I) << 10) | 1023 & e.charCodeAt(++g)), 127 >= I) {
            if (o >= u) break;
            l[o++ >>> 0] = I;
          } else {
            if (2047 >= I) {
              if (o + 1 >= u) break;
              l[o++ >>> 0] = 192 | I >> 6;
            } else {
              if (65535 >= I) {
                if (o + 2 >= u) break;
                l[o++ >>> 0] = 224 | I >> 12;
              } else {
                if (o + 3 >= u) break;
                l[o++ >>> 0] = 240 | I >> 18, l[o++ >>> 0] = 128 | I >> 12 & 63;
              }
              l[o++ >>> 0] = 128 | I >> 6 & 63;
            }
            l[o++ >>> 0] = 128 | 63 & I;
          }
        }
        l[o >>> 0] = 0, e = o - p;
      } else e = 0;
      return e;
    };
    function Io2(e, o, u, l) {
      e >>>= 0, o >>>= 0, u >>>= 0, l >>>= 0;
      var p = (/* @__PURE__ */ new Date()).getFullYear(), g = new Date(p, 0, 1).getTimezoneOffset();
      p = new Date(p, 6, 1).getTimezoneOffset();
      var I = Math.max(g, p);
      Y()[e >>> 2 >>> 0] = 60 * I, E2()[o >>> 2 >>> 0] = +(g != p), e = (o = (G) => {
        var H = Math.abs(G);
        return `UTC${0 <= G ? "-" : "+"}${String(Math.floor(H / 60)).padStart(2, "0")}${String(H % 60).padStart(2, "0")}`;
      })(g), o = o(p), p < g ? (Be(e, u, 17), Be(o, l, 17)) : (Be(e, l, 17), Be(o, u, 17));
    }
    var _o2 = () => Date.now(), Bo2 = 1;
    function Lo(e, o, u) {
      if (!(0 <= e && 3 >= e)) return 28;
      if (e === 0) e = Date.now();
      else {
        if (!Bo2) return 52;
        e = performance.timeOrigin + performance.now();
      }
      return C[u >>> 0 >>> 3] = BigInt(Math.round(1e6 * e)), 0;
    }
    var Bt2 = [];
    function Do2(e, o, u) {
      e >>>= 0, o >>>= 0, u >>>= 0, Bt2.length = 0;
      for (var l; l = K2()[o++ >>> 0]; ) {
        var p = l != 105;
        u += (p &= l != 112) && u % 8 ? 4 : 0, Bt2.push(l == 112 ? Y()[u >>> 2 >>> 0] : l == 106 ? C[u >>> 3] : l == 105 ? E2()[u >>> 2 >>> 0] : fe()[u >>> 3 >>> 0]), u += p ? 8 : 4;
      }
      return Hr2[e](...Bt2);
    }
    var Po2 = () => {
    };
    function Uo2(e, o) {
      return A(At(e >>> 0, o >>> 0));
    }
    var xo2 = () => {
      throw _e2 += 1, "unwind";
    };
    function Co2() {
      return 4294901760;
    }
    var Mo2 = () => navigator.hardwareConcurrency;
    function Ro2() {
      return J("Cannot use emscripten_pc_get_function without -sUSE_OFFSET_CONVERTER"), 0;
    }
    function Fo(e) {
      e >>>= 0;
      var o = K2().length;
      if (e <= o || 4294901760 < e) return false;
      for (var u = 1; 4 >= u; u *= 2) {
        var l = o * (1 + 0.2 / u);
        l = Math.min(l, e + 100663296);
        e: {
          l = (Math.min(4294901760, 65536 * Math.ceil(Math.max(e, l) / 65536)) - v.buffer.byteLength + 65535) / 65536 | 0;
          try {
            v.grow(l), ee2();
            var p = 1;
            break e;
          } catch {
          }
          p = void 0;
        }
        if (p) return true;
      }
      return false;
    }
    var qe2 = () => (J("Cannot use convertFrameToPC (needed by __builtin_return_address) without -sUSE_OFFSET_CONVERTER"), 0), Le2 = {}, Mr2 = (e) => {
      e.forEach((o) => {
        var u = qe2();
        u && (Le2[u] = o);
      });
    };
    function No() {
      var e = Error().stack.toString().split(`
`);
      return e[0] == "Error" && e.shift(), Mr2(e), Le2.Wa = qe2(), Le2.$a = e, Le2.Wa;
    }
    function ko2(e, o, u) {
      if (e >>>= 0, o >>>= 0, Le2.Wa == e) var l = Le2.$a;
      else (l = Error().stack.toString().split(`
`))[0] == "Error" && l.shift(), Mr2(l);
      for (var p = 3; l[p] && qe2() != e; ) ++p;
      for (e = 0; e < u && l[e + p]; ++e) E2()[o + 4 * e >>> 2 >>> 0] = qe2();
      return e;
    }
    var Lt, Dt2 = {}, Rr2 = () => {
      if (!Lt) {
        var e, o = { USER: "web_user", LOGNAME: "web_user", PATH: "/", PWD: "/", HOME: "/home/web_user", LANG: (typeof navigator == "object" && navigator.languages && navigator.languages[0] || "C").replace("-", "_") + ".UTF-8", _: "./this.program" };
        for (e in Dt2) Dt2[e] === void 0 ? delete o[e] : o[e] = Dt2[e];
        var u = [];
        for (e in o) u.push(`${e}=${o[e]}`);
        Lt = u;
      }
      return Lt;
    };
    function Fr2(e, o) {
      if (i) return R(19, 1, e, o);
      e >>>= 0, o >>>= 0;
      var u, l = 0, p = 0;
      for (u of Rr2()) {
        var g = o + l;
        Y()[e + p >>> 2 >>> 0] = g, l += Be(u, g, 1 / 0) + 1, p += 4;
      }
      return 0;
    }
    var Nr2 = (e) => {
      for (var o = 0, u = 0; u < e.length; ++u) {
        var l = e.charCodeAt(u);
        127 >= l ? o++ : 2047 >= l ? o += 2 : 55296 <= l && 57343 >= l ? (o += 4, ++u) : o += 3;
      }
      return o;
    };
    function kr2(e, o) {
      if (i) return R(20, 1, e, o);
      e >>>= 0, o >>>= 0;
      var u = Rr2();
      for (var l of (Y()[e >>> 2 >>> 0] = u.length, e = 0, u)) e += Nr2(l) + 1;
      return Y()[o >>> 2 >>> 0] = e, 0;
    }
    function Wr2(e) {
      return i ? R(21, 1, e) : 52;
    }
    function Gr2(e, o, u, l) {
      return i ? R(22, 1, e, o, u, l) : 52;
    }
    function $r2(e, o, u, l) {
      return i ? R(23, 1, e, o, u, l) : 70;
    }
    var Wo = [null, [], []];
    function zr2(e, o, u, l) {
      if (i) return R(24, 1, e, o, u, l);
      o >>>= 0, u >>>= 0, l >>>= 0;
      for (var p = 0, g = 0; g < u; g++) {
        var I = Y()[o >>> 2 >>> 0], G = Y()[o + 4 >>> 2 >>> 0];
        o += 8;
        for (var H = 0; H < G; H++) {
          var q = e, We2 = K2()[I + H >>> 0], Rt2 = Wo[q];
          We2 === 0 || We2 === 10 ? ((q === 1 ? Me2 : A)(mr(Rt2)), Rt2.length = 0) : Rt2.push(We2);
        }
        p += G;
      }
      return Y()[l >>> 2 >>> 0] = p, 0;
    }
    i || (function() {
      for (var e = n.numThreads - 1; e--; ) ur2();
      St2.push(() => {
        ie++, (function(o) {
          i ? o() : Promise.all(de.map(ir2)).then(o);
        })(() => k());
      });
    })(), i || (v = new WebAssembly.Memory({ initial: 256, maximum: 65536, shared: true }), ee2()), n.wasmBinary && (O = n.wasmBinary), n.stackSave = () => Mt2(), n.stackRestore = (e) => Je2(e), n.stackAlloc = (e) => Ct2(e), n.setValue = function(e, o, u = "i8") {
      switch (u.endsWith("*") && (u = "*"), u) {
        case "i1":
        case "i8":
          Z()[e >>> 0] = o;
          break;
        case "i16":
          W2()[e >>> 1 >>> 0] = o;
          break;
        case "i32":
          E2()[e >>> 2 >>> 0] = o;
          break;
        case "i64":
          C[e >>> 3] = BigInt(o);
          break;
        case "float":
          Ae2()[e >>> 2 >>> 0] = o;
          break;
        case "double":
          fe()[e >>> 3 >>> 0] = o;
          break;
        case "*":
          Y()[e >>> 2 >>> 0] = o;
          break;
        default:
          J(`invalid type for setValue: ${u}`);
      }
    }, n.getValue = function(e, o = "i8") {
      switch (o.endsWith("*") && (o = "*"), o) {
        case "i1":
        case "i8":
          return Z()[e >>> 0];
        case "i16":
          return W2()[e >>> 1 >>> 0];
        case "i32":
          return E2()[e >>> 2 >>> 0];
        case "i64":
          return C[e >>> 3];
        case "float":
          return Ae2()[e >>> 2 >>> 0];
        case "double":
          return fe()[e >>> 3 >>> 0];
        case "*":
          return Y()[e >>> 2 >>> 0];
        default:
          J(`invalid type for getValue: ${o}`);
      }
    }, n.UTF8ToString = At, n.stringToUTF8 = Be, n.lengthBytesUTF8 = Nr2;
    var Go = [Ot2, nr2, lr2, hr, wr2, br, gr, yr, Er2, Tr2, Sr2, Or2, vr2, Ar2, Ir2, _r, Ur2, xr2, Cr2, Fr2, kr2, Wr2, Gr2, $r2, zr2], Hr2 = { 853836: (e, o, u, l, p) => {
      if (n === void 0 || !n.Sa) return 1;
      if ((e = At(Number(e >>> 0))).startsWith("./") && (e = e.substring(2)), !(e = n.Sa.get(e))) return 2;
      if (o = Number(o >>> 0), u = Number(u >>> 0), l = Number(l >>> 0), o + u > e.byteLength) return 3;
      try {
        let g = e.subarray(o, o + u);
        switch (p) {
          case 0:
            K2().set(g, l >>> 0);
            break;
          case 1:
            n.hb ? n.hb(l, g) : n.jb(l, g);
            break;
          default:
            return 4;
        }
        return 0;
      } catch {
        return 4;
      }
    }, 854660: () => typeof wasmOffsetConverter < "u" };
    function $o2() {
      return typeof wasmOffsetConverter < "u";
    }
    var _ = await (async function() {
      function e(l, p) {
        return _ = l.exports, _ = (function() {
          var g = _, I = (H) => () => H() >>> 0, G = (H) => (q) => H(q) >>> 0;
          return (g = Object.assign({}, g)).Aa = I(g.Aa), g.Ca = G(g.Ca), g.Oa = G(g.Oa), g.Pa = I(g.Pa), g.__cxa_get_exception_ptr = G(g.__cxa_get_exception_ptr), g;
        })(), or2.push(_.Da), fr = _.Ea, U = p, k(), _;
      }
      ie++;
      var o = me();
      if (n.instantiateWasm) return new Promise((l) => {
        n.instantiateWasm(o, (p, g) => {
          l(e(p, g));
        });
      });
      if (i) return new Promise((l) => {
        le2 = (p) => {
          var g = new WebAssembly.Instance(p, me());
          l(e(g, p));
        };
      });
      ne ?? (ne = n.locateFile ? n.locateFile ? n.locateFile("ort-wasm-simd-threaded.wasm", y) : y + "ort-wasm-simd-threaded.wasm" : new URL("ort-wasm-simd-threaded.wasm", import.meta.url).href);
      try {
        var u = await (async function(l) {
          var p = ne;
          if (!O && typeof WebAssembly.instantiateStreaming == "function" && !Re2(p)) try {
            var g = fetch(p, { credentials: "same-origin" });
            return await WebAssembly.instantiateStreaming(g, l);
          } catch (I) {
            A(`wasm streaming compile failed: ${I}`), A("falling back to ArrayBuffer instantiation");
          }
          return (async function(I, G) {
            try {
              var H = await (async function(q) {
                if (!O) try {
                  var We2 = await d(q);
                  return new Uint8Array(We2);
                } catch {
                }
                if (q == ne && O) q = new Uint8Array(O);
                else {
                  if (!m) throw "both async and sync fetching of the wasm failed";
                  q = m(q);
                }
                return q;
              })(I);
              return await WebAssembly.instantiate(H, G);
            } catch (q) {
              A(`failed to asynchronously prepare wasm: ${q}`), J(q);
            }
          })(p, l);
        })(o);
        return e(u.instance, u.module);
      } catch (l) {
        return s(l), Promise.reject(l);
      }
    })();
    n._OrtInit = (e, o) => (n._OrtInit = _.aa)(e, o), n._OrtGetLastError = (e, o) => (n._OrtGetLastError = _.ba)(e, o), n._OrtCreateSessionOptions = (e, o, u, l, p, g, I, G, H, q) => (n._OrtCreateSessionOptions = _.ca)(e, o, u, l, p, g, I, G, H, q), n._OrtAppendExecutionProvider = (e, o, u, l, p) => (n._OrtAppendExecutionProvider = _.da)(e, o, u, l, p), n._OrtAddFreeDimensionOverride = (e, o, u) => (n._OrtAddFreeDimensionOverride = _.ea)(e, o, u), n._OrtAddSessionConfigEntry = (e, o, u) => (n._OrtAddSessionConfigEntry = _.fa)(e, o, u), n._OrtReleaseSessionOptions = (e) => (n._OrtReleaseSessionOptions = _.ga)(e), n._OrtCreateSession = (e, o, u) => (n._OrtCreateSession = _.ha)(e, o, u), n._OrtReleaseSession = (e) => (n._OrtReleaseSession = _.ia)(e), n._OrtGetInputOutputCount = (e, o, u) => (n._OrtGetInputOutputCount = _.ja)(e, o, u), n._OrtGetInputOutputMetadata = (e, o, u, l) => (n._OrtGetInputOutputMetadata = _.ka)(e, o, u, l), n._OrtFree = (e) => (n._OrtFree = _.la)(e), n._OrtCreateTensor = (e, o, u, l, p, g) => (n._OrtCreateTensor = _.ma)(e, o, u, l, p, g), n._OrtGetTensorData = (e, o, u, l, p) => (n._OrtGetTensorData = _.na)(e, o, u, l, p), n._OrtReleaseTensor = (e) => (n._OrtReleaseTensor = _.oa)(e), n._OrtCreateRunOptions = (e, o, u, l) => (n._OrtCreateRunOptions = _.pa)(e, o, u, l), n._OrtAddRunConfigEntry = (e, o, u) => (n._OrtAddRunConfigEntry = _.qa)(e, o, u), n._OrtReleaseRunOptions = (e) => (n._OrtReleaseRunOptions = _.ra)(e), n._OrtCreateBinding = (e) => (n._OrtCreateBinding = _.sa)(e), n._OrtBindInput = (e, o, u) => (n._OrtBindInput = _.ta)(e, o, u), n._OrtBindOutput = (e, o, u, l) => (n._OrtBindOutput = _.ua)(e, o, u, l), n._OrtClearBoundOutputs = (e) => (n._OrtClearBoundOutputs = _.va)(e), n._OrtReleaseBinding = (e) => (n._OrtReleaseBinding = _.wa)(e), n._OrtRunWithBinding = (e, o, u, l, p) => (n._OrtRunWithBinding = _.xa)(e, o, u, l, p), n._OrtRun = (e, o, u, l, p, g, I, G) => (n._OrtRun = _.ya)(e, o, u, l, p, g, I, G), n._OrtEndProfiling = (e) => (n._OrtEndProfiling = _.za)(e);
    var Pt2 = () => (Pt2 = _.Aa)();
    n._free = (e) => (n._free = _.Ba)(e), n._malloc = (e) => (n._malloc = _.Ca)(e);
    var Ut2 = (e, o, u, l, p, g) => (Ut2 = _.Fa)(e, o, u, l, p, g), Vr2 = () => (Vr2 = _.Ga)(), jr2 = (e, o, u, l, p) => (jr2 = _.Ha)(e, o, u, l, p), Yr2 = (e) => (Yr2 = _.Ia)(e), xt2 = (e) => (xt2 = _.Ja)(e), qr2 = (e, o) => (qr2 = _.Ka)(e, o), Jr2 = () => (Jr2 = _.La)(), Xr2 = (e, o) => (Xr2 = _.Ma)(e, o), Je2 = (e) => (Je2 = _.Na)(e), Ct2 = (e) => (Ct2 = _.Oa)(e), Mt2 = () => (Mt2 = _.Pa)();
    return (function e() {
      if (0 < ie) N2 = e;
      else if (i) r(n), ae2();
      else {
        for (; 0 < St2.length; ) St2.shift()(n);
        0 < ie ? N2 = e : (n.calledRun = true, Q || (ae2(), r(n)));
      }
    })(), n.PTR_SIZE = 4, a;
  }, Xo = Un, Qo = globalThis.self?.name?.startsWith("em-pthread");
  Qo && Un();
});
var Fn2;
var qt2;
var Zo;
var te2;
var Nn;
var Yt;
var Ko;
var es2;
var kn;
var ts2;
var Mn;
var Wn2;
var Rn;
var Gn2;
var tt2 = L2(() => {
  "use strict";
  et2();
  Fn2 = typeof location > "u" ? void 0 : location.origin, qt2 = import.meta.url > "file:" && import.meta.url < "file;", Zo = () => {
    if (true) {
      if (qt2) {
        let t = URL;
        return new URL(new t("ort.wasm.bundle.min.mjs", import.meta.url).href, Fn2).href;
      }
      return import.meta.url;
    }
  }, te2 = Zo(), Nn = () => {
    if (te2 && !te2.startsWith("blob:")) return te2.substring(0, te2.lastIndexOf("/") + 1);
  }, Yt = (t, r) => {
    try {
      let s = r ?? te2;
      return (s ? new URL(t, s) : new URL(t)).origin === Fn2;
    } catch {
      return false;
    }
  }, Ko = (t, r) => {
    let s = r ?? te2;
    try {
      return (s ? new URL(t, s) : new URL(t)).href;
    } catch {
      return;
    }
  }, es2 = (t, r) => `${r ?? "./"}${t}`, kn = async (t) => {
    let s = await (await fetch(t, { credentials: "same-origin" })).blob();
    return URL.createObjectURL(s);
  }, ts2 = async (t) => (await import(
    /*webpackIgnore:true*/
    t
  )).default, Mn = (Pn(), kt2(Dn)).default, Wn2 = async () => {
    if (!te2) throw new Error("Failed to load proxy worker: cannot determine the script source URL.");
    if (Yt(te2)) return [void 0, Mn()];
    let t = await kn(te2);
    return [t, Mn(t)];
  }, Rn = (Cn(), kt2(xn)).default, Gn2 = async (t, r, s, n) => {
    let a = Rn && !(t || r);
    if (a) if (te2) a = Yt(te2);
    else if (n && !s) a = true;
    else throw new Error("cannot determine the script source URL.");
    if (a) return [void 0, Rn];
    {
      let c = "ort-wasm-simd-threaded.mjs", f = t ?? Ko(c, r), i = s && f && !Yt(f, r), d = i ? await kn(f) : f ?? es2(c, r);
      return [i ? d : void 0, await ts2(d)];
    }
  };
});
var Jt2;
var Xt2;
var ct2;
var $n;
var rs2;
var ns;
var os2;
var rt2;
var x;
var Se2 = L2(() => {
  "use strict";
  tt2();
  Xt2 = false, ct2 = false, $n = false, rs2 = () => {
    if (typeof SharedArrayBuffer > "u") return false;
    try {
      return typeof MessageChannel < "u" && new MessageChannel().port1.postMessage(new SharedArrayBuffer(1)), WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 5, 4, 1, 3, 1, 1, 10, 11, 1, 9, 0, 65, 0, 254, 16, 2, 0, 26, 11]));
    } catch {
      return false;
    }
  }, ns = () => {
    try {
      return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 10, 30, 1, 28, 0, 65, 0, 253, 15, 253, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 253, 186, 1, 26, 11]));
    } catch {
      return false;
    }
  }, os2 = () => {
    try {
      return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 19, 1, 17, 0, 65, 1, 253, 15, 65, 2, 253, 15, 65, 3, 253, 15, 253, 147, 2, 11]));
    } catch {
      return false;
    }
  }, rt2 = async (t) => {
    if (Xt2) return Promise.resolve();
    if (ct2) throw new Error("multiple calls to 'initializeWebAssembly()' detected.");
    if ($n) throw new Error("previous call to 'initializeWebAssembly()' failed.");
    ct2 = true;
    let r = t.initTimeout, s = t.numThreads;
    if (t.simd !== false) {
      if (t.simd === "relaxed") {
        if (!os2()) throw new Error("Relaxed WebAssembly SIMD is not supported in the current environment.");
      } else if (!ns()) throw new Error("WebAssembly SIMD is not supported in the current environment.");
    }
    let n = rs2();
    s > 1 && !n && (typeof self < "u" && !self.crossOriginIsolated && console.warn("env.wasm.numThreads is set to " + s + ", but this will not work unless you enable crossOriginIsolated mode. See https://web.dev/cross-origin-isolation-guide/ for more info."), console.warn("WebAssembly multi-threading is not supported in the current environment. Falling back to single-threading."), t.numThreads = s = 1);
    let a = t.wasmPaths, c = typeof a == "string" ? a : void 0, f = a?.mjs, i = f?.href ?? f, d = a?.wasm, m = d?.href ?? d, h = t.wasmBinary, [b, w] = await Gn2(i, c, s > 1, !!h || !!m), y = false, O = [];
    if (r > 0 && O.push(new Promise((v) => {
      setTimeout(() => {
        y = true, v();
      }, r);
    })), O.push(new Promise((v, U) => {
      let S = { numThreads: s };
      if (h) S.wasmBinary = h;
      else if (m || c) S.locateFile = (T) => m ?? c + T;
      else if (i && i.indexOf("blob:") !== 0) S.locateFile = (T) => new URL(T, i).href;
      else if (b) {
        let T = Nn();
        T && (S.locateFile = (M) => T + M);
      }
      w(S).then((T) => {
        ct2 = false, Xt2 = true, Jt2 = T, v(), b && URL.revokeObjectURL(b);
      }, (T) => {
        ct2 = false, $n = true, U(T);
      });
    })), await Promise.race(O), y) throw new Error(`WebAssembly backend initializing failed due to timeout: ${r}ms`);
  }, x = () => {
    if (Xt2 && Jt2) return Jt2;
    throw new Error("WebAssembly is not initialized yet.");
  };
});
var re;
var He2;
var P2;
var lt = L2(() => {
  "use strict";
  Se2();
  re = (t, r) => {
    let s = x(), n = s.lengthBytesUTF8(t) + 1, a = s._malloc(n);
    return s.stringToUTF8(t, a, n), r.push(a), a;
  }, He2 = (t, r, s, n) => {
    if (typeof t == "object" && t !== null) {
      if (s.has(t)) throw new Error("Circular reference in options");
      s.add(t);
    }
    Object.entries(t).forEach(([a, c]) => {
      let f = r ? r + a : a;
      if (typeof c == "object") He2(c, f + ".", s, n);
      else if (typeof c == "string" || typeof c == "number") n(f, c.toString());
      else if (typeof c == "boolean") n(f, c ? "1" : "0");
      else throw new Error(`Can't handle extra config type: ${typeof c}`);
    });
  }, P2 = (t) => {
    let r = x(), s = r.stackSave();
    try {
      let n = r.PTR_SIZE, a = r.stackAlloc(2 * n);
      r._OrtGetLastError(a, a + n);
      let c = Number(r.getValue(a, n === 4 ? "i32" : "i64")), f = r.getValue(a + n, "*"), i = f ? r.UTF8ToString(f) : "";
      throw new Error(`${t} ERROR_CODE: ${c}, ERROR_MESSAGE: ${i}`);
    } finally {
      r.stackRestore(s);
    }
  };
});
var zn;
var Hn2 = L2(() => {
  "use strict";
  Se2();
  lt();
  zn = (t) => {
    let r = x(), s = 0, n = [], a = t || {};
    try {
      if (t?.logSeverityLevel === void 0) a.logSeverityLevel = 2;
      else if (typeof t.logSeverityLevel != "number" || !Number.isInteger(t.logSeverityLevel) || t.logSeverityLevel < 0 || t.logSeverityLevel > 4) throw new Error(`log severity level is not valid: ${t.logSeverityLevel}`);
      if (t?.logVerbosityLevel === void 0) a.logVerbosityLevel = 0;
      else if (typeof t.logVerbosityLevel != "number" || !Number.isInteger(t.logVerbosityLevel)) throw new Error(`log verbosity level is not valid: ${t.logVerbosityLevel}`);
      t?.terminate === void 0 && (a.terminate = false);
      let c = 0;
      return t?.tag !== void 0 && (c = re(t.tag, n)), s = r._OrtCreateRunOptions(a.logSeverityLevel, a.logVerbosityLevel, !!a.terminate, c), s === 0 && P2("Can't create run options."), t?.extra !== void 0 && He2(t.extra, "", /* @__PURE__ */ new WeakSet(), (f, i) => {
        let d = re(f, n), m = re(i, n);
        r._OrtAddRunConfigEntry(s, d, m) !== 0 && P2(`Can't set a run config entry: ${f} - ${i}.`);
      }), [s, n];
    } catch (c) {
      throw s !== 0 && r._OrtReleaseRunOptions(s), n.forEach((f) => r._free(f)), c;
    }
  };
});
var ss2;
var as2;
var is2;
var dt;
var us2;
var Vn;
var jn2 = L2(() => {
  "use strict";
  Se2();
  lt();
  ss2 = (t) => {
    switch (t) {
      case "disabled":
        return 0;
      case "basic":
        return 1;
      case "extended":
        return 2;
      case "layout":
        return 3;
      case "all":
        return 99;
      default:
        throw new Error(`unsupported graph optimization level: ${t}`);
    }
  }, as2 = (t) => {
    switch (t) {
      case "sequential":
        return 0;
      case "parallel":
        return 1;
      default:
        throw new Error(`unsupported execution mode: ${t}`);
    }
  }, is2 = (t) => {
    t.extra || (t.extra = {}), t.extra.session || (t.extra.session = {});
    let r = t.extra.session;
    r.use_ort_model_bytes_directly || (r.use_ort_model_bytes_directly = "1"), t.executionProviders && t.executionProviders.some((s) => (typeof s == "string" ? s : s.name) === "webgpu") && (t.enableMemPattern = false);
  }, dt = (t, r, s, n) => {
    let a = re(r, n), c = re(s, n);
    x()._OrtAddSessionConfigEntry(t, a, c) !== 0 && P2(`Can't set a session config entry: ${r} - ${s}.`);
  }, us2 = async (t, r, s) => {
    for (let n of r) {
      let a = typeof n == "string" ? n : n.name, c = [];
      switch (a) {
        case "webnn":
          if (a = "WEBNN", typeof n != "string") {
            let b = n?.deviceType;
            b && dt(t, "deviceType", b, s);
          }
          break;
        case "webgpu":
          if (a = "JS", typeof n != "string") {
            let h = n;
            if (h?.preferredLayout) {
              if (h.preferredLayout !== "NCHW" && h.preferredLayout !== "NHWC") throw new Error(`preferredLayout must be either 'NCHW' or 'NHWC': ${h.preferredLayout}`);
              dt(t, "preferredLayout", h.preferredLayout, s);
            }
          }
          break;
        case "wasm":
        case "cpu":
          continue;
        default:
          throw new Error(`not supported execution provider: ${a}`);
      }
      let f = re(a, s), i = c.length, d = 0, m = 0;
      if (i > 0) {
        d = x()._malloc(i * x().PTR_SIZE), s.push(d), m = x()._malloc(i * x().PTR_SIZE), s.push(m);
        for (let h = 0; h < i; h++) x().setValue(d + h * x().PTR_SIZE, c[h][0], "*"), x().setValue(m + h * x().PTR_SIZE, c[h][1], "*");
      }
      await x()._OrtAppendExecutionProvider(t, f, d, m, i) !== 0 && P2(`Can't append execution provider: ${a}.`);
    }
  }, Vn = async (t) => {
    let r = x(), s = 0, n = [], a = t || {};
    is2(a);
    try {
      let c = ss2(a.graphOptimizationLevel ?? "all"), f = as2(a.executionMode ?? "sequential"), i = typeof a.logId == "string" ? re(a.logId, n) : 0, d = a.logSeverityLevel ?? 2;
      if (!Number.isInteger(d) || d < 0 || d > 4) throw new Error(`log severity level is not valid: ${d}`);
      let m = a.logVerbosityLevel ?? 0;
      if (!Number.isInteger(m) || m < 0 || m > 4) throw new Error(`log verbosity level is not valid: ${m}`);
      let h = typeof a.optimizedModelFilePath == "string" ? re(a.optimizedModelFilePath, n) : 0;
      if (s = r._OrtCreateSessionOptions(c, !!a.enableCpuMemArena, !!a.enableMemPattern, f, !!a.enableProfiling, 0, i, d, m, h), s === 0 && P2("Can't create session options."), a.executionProviders && await us2(s, a.executionProviders, n), a.enableGraphCapture !== void 0) {
        if (typeof a.enableGraphCapture != "boolean") throw new Error(`enableGraphCapture must be a boolean value: ${a.enableGraphCapture}`);
        dt(s, "enableGraphCapture", a.enableGraphCapture.toString(), n);
      }
      if (a.freeDimensionOverrides) for (let [b, w] of Object.entries(a.freeDimensionOverrides)) {
        if (typeof b != "string") throw new Error(`free dimension override name must be a string: ${b}`);
        if (typeof w != "number" || !Number.isInteger(w) || w < 0) throw new Error(`free dimension override value must be a non-negative integer: ${w}`);
        let y = re(b, n);
        r._OrtAddFreeDimensionOverride(s, y, w) !== 0 && P2(`Can't set a free dimension override: ${b} - ${w}.`);
      }
      return a.extra !== void 0 && He2(a.extra, "", /* @__PURE__ */ new WeakSet(), (b, w) => {
        dt(s, b, w, n);
      }), [s, n];
    } catch (c) {
      throw s !== 0 && r._OrtReleaseSessionOptions(s) !== 0 && P2("Can't release session options."), n.forEach((f) => r._free(f)), c;
    }
  };
});
var De2;
var pt2;
var Pe2;
var Yn2;
var qn2;
var mt;
var ht;
var Jn2;
var Qt = L2(() => {
  "use strict";
  De2 = (t) => {
    switch (t) {
      case "int8":
        return 3;
      case "uint8":
        return 2;
      case "bool":
        return 9;
      case "int16":
        return 5;
      case "uint16":
        return 4;
      case "int32":
        return 6;
      case "uint32":
        return 12;
      case "float16":
        return 10;
      case "float32":
        return 1;
      case "float64":
        return 11;
      case "string":
        return 8;
      case "int64":
        return 7;
      case "uint64":
        return 13;
      case "int4":
        return 22;
      case "uint4":
        return 21;
      default:
        throw new Error(`unsupported data type: ${t}`);
    }
  }, pt2 = (t) => {
    switch (t) {
      case 3:
        return "int8";
      case 2:
        return "uint8";
      case 9:
        return "bool";
      case 5:
        return "int16";
      case 4:
        return "uint16";
      case 6:
        return "int32";
      case 12:
        return "uint32";
      case 10:
        return "float16";
      case 1:
        return "float32";
      case 11:
        return "float64";
      case 8:
        return "string";
      case 7:
        return "int64";
      case 13:
        return "uint64";
      case 22:
        return "int4";
      case 21:
        return "uint4";
      default:
        throw new Error(`unsupported data type: ${t}`);
    }
  }, Pe2 = (t, r) => {
    let s = [-1, 4, 1, 1, 2, 2, 4, 8, -1, 1, 2, 8, 4, 8, -1, -1, -1, -1, -1, -1, -1, 0.5, 0.5][t], n = typeof r == "number" ? r : r.reduce((a, c) => a * c, 1);
    return s > 0 ? Math.ceil(n * s) : void 0;
  }, Yn2 = (t) => {
    switch (t) {
      case "float16":
        return typeof Float16Array < "u" && Float16Array.from ? Float16Array : Uint16Array;
      case "float32":
        return Float32Array;
      case "uint8":
        return Uint8Array;
      case "int8":
        return Int8Array;
      case "uint16":
        return Uint16Array;
      case "int16":
        return Int16Array;
      case "int32":
        return Int32Array;
      case "bool":
        return Uint8Array;
      case "float64":
        return Float64Array;
      case "uint32":
        return Uint32Array;
      case "int64":
        return BigInt64Array;
      case "uint64":
        return BigUint64Array;
      default:
        throw new Error(`unsupported type: ${t}`);
    }
  }, qn2 = (t) => {
    switch (t) {
      case "verbose":
        return 0;
      case "info":
        return 1;
      case "warning":
        return 2;
      case "error":
        return 3;
      case "fatal":
        return 4;
      default:
        throw new Error(`unsupported logging level: ${t}`);
    }
  }, mt = (t) => t === "float32" || t === "float16" || t === "int32" || t === "int64" || t === "uint32" || t === "uint8" || t === "bool" || t === "uint4" || t === "int4", ht = (t) => t === "float32" || t === "float16" || t === "int32" || t === "int64" || t === "uint32" || t === "uint64" || t === "int8" || t === "uint8" || t === "bool" || t === "uint4" || t === "int4", Jn2 = (t) => {
    switch (t) {
      case "none":
        return 0;
      case "cpu":
        return 1;
      case "cpu-pinned":
        return 2;
      case "texture":
        return 3;
      case "gpu-buffer":
        return 4;
      case "ml-tensor":
        return 5;
      default:
        throw new Error(`unsupported data location: ${t}`);
    }
  };
});
var Ve2;
var Zt = L2(() => {
  "use strict";
  et2();
  Ve2 = async (t) => {
    if (typeof t == "string") if (false) try {
      let { readFile: r } = Nt("node:fs/promises");
      return new Uint8Array(await r(t));
    } catch (r) {
      if (r.code === "ERR_FS_FILE_TOO_LARGE") {
        let { createReadStream: s } = Nt("node:fs"), n = s(t), a = [];
        for await (let c of n) a.push(c);
        return new Uint8Array(Buffer.concat(a));
      }
      throw r;
    }
    else {
      let r = await fetch(t);
      if (!r.ok) throw new Error(`failed to load external data file: ${t}`);
      let s = r.headers.get("Content-Length"), n = s ? parseInt(s, 10) : 0;
      if (n < 1073741824) return new Uint8Array(await r.arrayBuffer());
      {
        if (!r.body) throw new Error(`failed to load external data file: ${t}, no response body.`);
        let a = r.body.getReader(), c;
        try {
          c = new ArrayBuffer(n);
        } catch (i) {
          if (i instanceof RangeError) {
            let d = Math.ceil(n / 65536);
            c = new WebAssembly.Memory({ initial: d, maximum: d }).buffer;
          } else throw i;
        }
        let f = 0;
        for (; ; ) {
          let { done: i, value: d } = await a.read();
          if (i) break;
          let m = d.byteLength;
          new Uint8Array(c, f, m).set(d), f += m;
        }
        return new Uint8Array(c, 0, n);
      }
    }
    else return t instanceof Blob ? new Uint8Array(await t.arrayBuffer()) : t instanceof Uint8Array ? t : new Uint8Array(t);
  };
});
var fs2;
var nt2;
var ot2;
var Ue;
var cs2;
var Xn2;
var ze;
var st;
var at2;
var Qn2;
var it2;
var ut;
var ft;
var jt2 = L2(() => {
  "use strict";
  pe();
  Hn2();
  jn2();
  Qt();
  Se2();
  lt();
  Zt();
  fs2 = (t, r) => {
    x()._OrtInit(t, r) !== 0 && P2("Can't initialize onnxruntime.");
  }, nt2 = async (t) => {
    fs2(t.wasm.numThreads, qn2(t.logLevel));
  }, ot2 = async (t, r) => {
    x().asyncInit?.();
    let s = t.webgpu.adapter;
    if (r === "webgpu") {
      if (typeof navigator > "u" || !navigator.gpu) throw new Error("WebGPU is not supported in current environment");
      if (s) {
        if (typeof s.limits != "object" || typeof s.features != "object" || typeof s.requestDevice != "function") throw new Error("Invalid GPU adapter set in `env.webgpu.adapter`. It must be a GPUAdapter object.");
      } else {
        let n = t.webgpu.powerPreference;
        if (n !== void 0 && n !== "low-power" && n !== "high-performance") throw new Error(`Invalid powerPreference setting: "${n}"`);
        let a = t.webgpu.forceFallbackAdapter;
        if (a !== void 0 && typeof a != "boolean") throw new Error(`Invalid forceFallbackAdapter setting: "${a}"`);
        if (s = await navigator.gpu.requestAdapter({ powerPreference: n, forceFallbackAdapter: a }), !s) throw new Error('Failed to get GPU adapter. You may need to enable flag "--enable-unsafe-webgpu" if you are using Chrome.');
      }
    }
    if (r === "webnn" && (typeof navigator > "u" || !navigator.ml)) throw new Error("WebNN is not supported in current environment");
  }, Ue = /* @__PURE__ */ new Map(), cs2 = (t) => {
    let r = x(), s = r.stackSave();
    try {
      let n = r.PTR_SIZE, a = r.stackAlloc(2 * n);
      r._OrtGetInputOutputCount(t, a, a + n) !== 0 && P2("Can't get session input/output count.");
      let f = n === 4 ? "i32" : "i64";
      return [Number(r.getValue(a, f)), Number(r.getValue(a + n, f))];
    } finally {
      r.stackRestore(s);
    }
  }, Xn2 = (t, r) => {
    let s = x(), n = s.stackSave(), a = 0;
    try {
      let c = s.PTR_SIZE, f = s.stackAlloc(2 * c);
      s._OrtGetInputOutputMetadata(t, r, f, f + c) !== 0 && P2("Can't get session input/output metadata.");
      let d = Number(s.getValue(f, "*"));
      a = Number(s.getValue(f + c, "*"));
      let m = s.HEAP32[a / 4];
      if (m === 0) return [d, 0];
      let h = s.HEAPU32[a / 4 + 1], b = [];
      for (let w = 0; w < h; w++) {
        let y = Number(s.getValue(a + 8 + w * c, "*"));
        b.push(y !== 0 ? s.UTF8ToString(y) : Number(s.getValue(a + 8 + (w + h) * c, "*")));
      }
      return [d, m, b];
    } finally {
      s.stackRestore(n), a !== 0 && s._OrtFree(a);
    }
  }, ze = (t) => {
    let r = x(), s = r._malloc(t.byteLength);
    if (s === 0) throw new Error(`Can't create a session. failed to allocate a buffer of size ${t.byteLength}.`);
    return r.HEAPU8.set(t, s), [s, t.byteLength];
  }, st = async (t, r) => {
    let s, n, a = x();
    Array.isArray(t) ? [s, n] = t : t.buffer === a.HEAPU8.buffer ? [s, n] = [t.byteOffset, t.byteLength] : [s, n] = ze(t);
    let c = 0, f = 0, i = 0, d = [], m = [], h = [];
    try {
      if ([f, d] = await Vn(r), r?.externalData && a.mountExternalData) {
        let B = [];
        for (let D of r.externalData) {
          let $ = typeof D == "string" ? D : D.path;
          B.push(Ve2(typeof D == "string" ? D : D.data).then((V) => {
            a.mountExternalData($, V);
          }));
        }
        await Promise.all(B);
      }
      for (let B of r?.executionProviders ?? []) if ((typeof B == "string" ? B : B.name) === "webnn") {
        if (a.shouldTransferToMLTensor = false, typeof B != "string") {
          let $ = B, V = $?.context, C = $?.gpuDevice, ce = $?.deviceType, le2 = $?.powerPreference;
          V ? a.currentContext = V : C ? a.currentContext = await a.webnnCreateMLContext(C) : a.currentContext = await a.webnnCreateMLContext({ deviceType: ce, powerPreference: le2 });
        } else a.currentContext = await a.webnnCreateMLContext();
        break;
      }
      c = await a._OrtCreateSession(s, n, f), a.webgpuOnCreateSession?.(c), c === 0 && P2("Can't create a session."), a.jsepOnCreateSession?.(), a.currentContext && (a.webnnRegisterMLContext(c, a.currentContext), a.currentContext = void 0, a.shouldTransferToMLTensor = true);
      let [b, w] = cs2(c), y = !!r?.enableGraphCapture, O = [], v = [], U = [], S = [], T = [];
      for (let B = 0; B < b; B++) {
        let [D, $, V] = Xn2(c, B);
        D === 0 && P2("Can't get an input name."), m.push(D);
        let C = a.UTF8ToString(D);
        O.push(C), U.push($ === 0 ? { name: C, isTensor: false } : { name: C, isTensor: true, type: pt2($), shape: V });
      }
      for (let B = 0; B < w; B++) {
        let [D, $, V] = Xn2(c, B + b);
        D === 0 && P2("Can't get an output name."), h.push(D);
        let C = a.UTF8ToString(D);
        v.push(C), S.push($ === 0 ? { name: C, isTensor: false } : { name: C, isTensor: true, type: pt2($), shape: V });
      }
      return Ue.set(c, [c, m, h, null, y, false]), [c, O, v, U, S];
    } catch (b) {
      throw m.forEach((w) => a._OrtFree(w)), h.forEach((w) => a._OrtFree(w)), i !== 0 && a._OrtReleaseBinding(i) !== 0 && P2("Can't release IO binding."), c !== 0 && a._OrtReleaseSession(c) !== 0 && P2("Can't release session."), b;
    } finally {
      a._free(s), f !== 0 && a._OrtReleaseSessionOptions(f) !== 0 && P2("Can't release session options."), d.forEach((b) => a._free(b)), a.unmountExternalData?.();
    }
  }, at2 = (t) => {
    let r = x(), s = Ue.get(t);
    if (!s) throw new Error(`cannot release session. invalid session id: ${t}`);
    let [n, a, c, f, i] = s;
    f && (i && r._OrtClearBoundOutputs(f.handle) !== 0 && P2("Can't clear bound outputs."), r._OrtReleaseBinding(f.handle) !== 0 && P2("Can't release IO binding.")), r.jsepOnReleaseSession?.(t), r.webnnOnReleaseSession?.(t), r.webgpuOnReleaseSession?.(t), a.forEach((d) => r._OrtFree(d)), c.forEach((d) => r._OrtFree(d)), r._OrtReleaseSession(n) !== 0 && P2("Can't release session."), Ue.delete(t);
  }, Qn2 = async (t, r, s, n, a, c, f = false) => {
    if (!t) {
      r.push(0);
      return;
    }
    let i = x(), d = i.PTR_SIZE, m = t[0], h = t[1], b = t[3], w = b, y, O;
    if (m === "string" && (b === "gpu-buffer" || b === "ml-tensor")) throw new Error("String tensor is not supported on GPU.");
    if (f && b !== "gpu-buffer") throw new Error(`External buffer must be provided for input/output index ${c} when enableGraphCapture is true.`);
    if (b === "gpu-buffer") {
      let S = t[2].gpuBuffer;
      O = Pe2(De2(m), h);
      {
        let T = i.jsepRegisterBuffer;
        if (!T) throw new Error('Tensor location "gpu-buffer" is not supported without using WebGPU.');
        y = T(n, c, S, O);
      }
    } else if (b === "ml-tensor") {
      let S = t[2].mlTensor;
      O = Pe2(De2(m), h);
      let T = i.webnnRegisterMLTensor;
      if (!T) throw new Error('Tensor location "ml-tensor" is not supported without using WebNN.');
      y = T(n, S, De2(m), h);
    } else {
      let S = t[2];
      if (Array.isArray(S)) {
        O = d * S.length, y = i._malloc(O), s.push(y);
        for (let T = 0; T < S.length; T++) {
          if (typeof S[T] != "string") throw new TypeError(`tensor data at index ${T} is not a string`);
          i.setValue(y + T * d, re(S[T], s), "*");
        }
      } else {
        let T = i.webnnIsGraphInput, M = i.webnnIsGraphOutput;
        if (m !== "string" && T && M) {
          let B = i.UTF8ToString(a);
          if (T(n, B) || M(n, B)) {
            let D = De2(m);
            O = Pe2(D, h), w = "ml-tensor";
            let $ = i.webnnCreateTemporaryTensor, V = i.webnnUploadTensor;
            if (!$ || !V) throw new Error('Tensor location "ml-tensor" is not supported without using WebNN.');
            let C = await $(n, D, h);
            V(C, new Uint8Array(S.buffer, S.byteOffset, S.byteLength)), y = C;
          } else O = S.byteLength, y = i._malloc(O), s.push(y), i.HEAPU8.set(new Uint8Array(S.buffer, S.byteOffset, O), y);
        } else O = S.byteLength, y = i._malloc(O), s.push(y), i.HEAPU8.set(new Uint8Array(S.buffer, S.byteOffset, O), y);
      }
    }
    let v = i.stackSave(), U = i.stackAlloc(4 * h.length);
    try {
      h.forEach((T, M) => i.setValue(U + M * d, T, d === 4 ? "i32" : "i64"));
      let S = i._OrtCreateTensor(De2(m), y, O, U, h.length, Jn2(w));
      S === 0 && P2(`Can't create tensor for input/output. session=${n}, index=${c}.`), r.push(S);
    } finally {
      i.stackRestore(v);
    }
  }, it2 = async (t, r, s, n, a, c) => {
    let f = x(), i = f.PTR_SIZE, d = Ue.get(t);
    if (!d) throw new Error(`cannot run inference. invalid session id: ${t}`);
    let m = d[0], h = d[1], b = d[2], w = d[3], y = d[4], O = d[5], v = r.length, U = n.length, S = 0, T = [], M = [], B = [], D = [], $ = f.stackSave(), V = f.stackAlloc(v * i), C = f.stackAlloc(v * i), ce = f.stackAlloc(U * i), le2 = f.stackAlloc(U * i);
    try {
      [S, T] = zn(c), Ee2("wasm prepareInputOutputTensor");
      for (let A = 0; A < v; A++) await Qn2(s[A], M, D, t, h[r[A]], r[A], y);
      for (let A = 0; A < U; A++) await Qn2(a[A], B, D, t, b[n[A]], v + n[A], y);
      Te("wasm prepareInputOutputTensor");
      for (let A = 0; A < v; A++) f.setValue(V + A * i, M[A], "*"), f.setValue(C + A * i, h[r[A]], "*");
      for (let A = 0; A < U; A++) f.setValue(ce + A * i, B[A], "*"), f.setValue(le2 + A * i, b[n[A]], "*");
      f.jsepOnRunStart?.(m), f.webnnOnRunStart?.(m);
      let X;
      X = await f._OrtRun(m, C, V, v, le2, U, ce, S), X !== 0 && P2("failed to call OrtRun().");
      let se = [], Me2 = [];
      Ee2("wasm ProcessOutputTensor");
      for (let A = 0; A < U; A++) {
        let Q = Number(f.getValue(ce + A * i, "*"));
        if (Q === B[A]) {
          se.push(a[A]);
          continue;
        }
        let Re2 = f.stackSave(), Z = f.stackAlloc(4 * i), K2 = false, W2, E2 = 0;
        try {
          f._OrtGetTensorData(Q, Z, Z + i, Z + 2 * i, Z + 3 * i) !== 0 && P2(`Can't access output tensor data on index ${A}.`);
          let Ae2 = i === 4 ? "i32" : "i64", fe = Number(f.getValue(Z, Ae2));
          E2 = f.getValue(Z + i, "*");
          let Fe = f.getValue(Z + i * 2, "*"), ee2 = Number(f.getValue(Z + i * 3, Ae2)), ae2 = [];
          for (let N2 = 0; N2 < ee2; N2++) ae2.push(Number(f.getValue(Fe + N2 * i, Ae2)));
          f._OrtFree(Fe) !== 0 && P2("Can't free memory for tensor dims.");
          let ne = ae2.reduce((N2, k) => N2 * k, 1);
          W2 = pt2(fe);
          let ie = w?.outputPreferredLocations[n[A]];
          if (W2 === "string") {
            if (ie === "gpu-buffer" || ie === "ml-tensor") throw new Error("String tensor is not supported on GPU.");
            let N2 = [];
            for (let k = 0; k < ne; k++) {
              let J = f.getValue(E2 + k * i, "*"), me = f.getValue(E2 + (k + 1) * i, "*"), Ie = k === ne - 1 ? void 0 : me - J;
              N2.push(f.UTF8ToString(J, Ie));
            }
            se.push([W2, ae2, N2, "cpu"]);
          } else if (ie === "gpu-buffer" && ne > 0) {
            let N2 = f.jsepGetBuffer;
            if (!N2) throw new Error('preferredLocation "gpu-buffer" is not supported without using WebGPU.');
            let k = N2(E2), J = Pe2(fe, ne);
            if (J === void 0 || !mt(W2)) throw new Error(`Unsupported data type: ${W2}`);
            K2 = true, se.push([W2, ae2, { gpuBuffer: k, download: f.jsepCreateDownloader(k, J, W2), dispose: () => {
              f._OrtReleaseTensor(Q) !== 0 && P2("Can't release tensor.");
            } }, "gpu-buffer"]);
          } else if (ie === "ml-tensor" && ne > 0) {
            let N2 = f.webnnEnsureTensor, k = f.webnnIsGraphInputOutputTypeSupported;
            if (!N2 || !k) throw new Error('preferredLocation "ml-tensor" is not supported without using WebNN.');
            if (Pe2(fe, ne) === void 0 || !ht(W2)) throw new Error(`Unsupported data type: ${W2}`);
            if (!k(t, W2, false)) throw new Error(`preferredLocation "ml-tensor" for ${W2} output is not supported by current WebNN Context.`);
            let me = await N2(t, E2, fe, ae2, false);
            K2 = true, se.push([W2, ae2, { mlTensor: me, download: f.webnnCreateMLTensorDownloader(E2, W2), dispose: () => {
              f.webnnReleaseTensorId(E2), f._OrtReleaseTensor(Q);
            } }, "ml-tensor"]);
          } else if (ie === "ml-tensor-cpu-output" && ne > 0) {
            let N2 = f.webnnCreateMLTensorDownloader(E2, W2)(), k = se.length;
            K2 = true, Me2.push((async () => {
              let J = [k, await N2];
              return f.webnnReleaseTensorId(E2), f._OrtReleaseTensor(Q), J;
            })()), se.push([W2, ae2, [], "cpu"]);
          } else {
            let N2 = Yn2(W2), k = new N2(ne);
            new Uint8Array(k.buffer, k.byteOffset, k.byteLength).set(f.HEAPU8.subarray(E2, E2 + k.byteLength)), se.push([W2, ae2, k, "cpu"]);
          }
        } finally {
          f.stackRestore(Re2), W2 === "string" && E2 && f._free(E2), K2 || f._OrtReleaseTensor(Q);
        }
      }
      w && !y && (f._OrtClearBoundOutputs(w.handle) !== 0 && P2("Can't clear bound outputs."), Ue.set(t, [m, h, b, w, y, false]));
      for (let [A, Q] of await Promise.all(Me2)) se[A][2] = Q;
      return Te("wasm ProcessOutputTensor"), se;
    } finally {
      f.webnnOnRunEnd?.(m), f.stackRestore($), M.forEach((X) => f._OrtReleaseTensor(X)), B.forEach((X) => f._OrtReleaseTensor(X)), D.forEach((X) => f._free(X)), S !== 0 && f._OrtReleaseRunOptions(S), T.forEach((X) => f._free(X));
    }
  }, ut = (t) => {
    let r = x(), s = Ue.get(t);
    if (!s) throw new Error("invalid session id");
    let n = s[0], a = r._OrtEndProfiling(n);
    a === 0 && P2("Can't get an profile file name."), r._OrtFree(a);
  }, ft = (t) => {
    let r = [];
    for (let s of t) {
      let n = s[2];
      !Array.isArray(n) && "buffer" in n && r.push(n.buffer);
    }
    return r;
  };
});
var ve2;
var oe;
var je2;
var bt;
var gt;
var wt2;
var Kt2;
var er2;
var xe;
var Ce;
var ds2;
var Zn2;
var Kn2;
var eo2;
var to2;
var ro2;
var no2;
var oo2;
var tr2 = L2(() => {
  "use strict";
  pe();
  jt2();
  Se2();
  tt2();
  ve2 = () => !!F.wasm.proxy && typeof document < "u", je2 = false, bt = false, gt = false, er2 = /* @__PURE__ */ new Map(), xe = (t, r) => {
    let s = er2.get(t);
    s ? s.push(r) : er2.set(t, [r]);
  }, Ce = () => {
    if (je2 || !bt || gt || !oe) throw new Error("worker not ready");
  }, ds2 = (t) => {
    switch (t.data.type) {
      case "init-wasm":
        je2 = false, t.data.err ? (gt = true, Kt2[1](t.data.err)) : (bt = true, Kt2[0]()), wt2 && (URL.revokeObjectURL(wt2), wt2 = void 0);
        break;
      case "init-ep":
      case "copy-from":
      case "create":
      case "release":
      case "run":
      case "end-profiling": {
        let r = er2.get(t.data.type);
        t.data.err ? r.shift()[1](t.data.err) : r.shift()[0](t.data.out);
        break;
      }
      default:
    }
  }, Zn2 = async () => {
    if (!bt) {
      if (je2) throw new Error("multiple calls to 'initWasm()' detected.");
      if (gt) throw new Error("previous call to 'initWasm()' failed.");
      if (je2 = true, ve2()) return new Promise((t, r) => {
        oe?.terminate(), Wn2().then(([s, n]) => {
          try {
            oe = n, oe.onerror = (c) => r(c), oe.onmessage = ds2, Kt2 = [t, r];
            let a = { type: "init-wasm", in: F };
            !a.in.wasm.wasmPaths && (s || qt2) && (a.in.wasm.wasmPaths = { wasm: new URL("ort-wasm-simd-threaded.wasm", import.meta.url).href }), oe.postMessage(a), wt2 = s;
          } catch (a) {
            r(a);
          }
        }, r);
      });
      try {
        await rt2(F.wasm), await nt2(F), bt = true;
      } catch (t) {
        throw gt = true, t;
      } finally {
        je2 = false;
      }
    }
  }, Kn2 = async (t) => {
    if (ve2()) return Ce(), new Promise((r, s) => {
      xe("init-ep", [r, s]);
      let n = { type: "init-ep", in: { epName: t, env: F } };
      oe.postMessage(n);
    });
    await ot2(F, t);
  }, eo2 = async (t) => ve2() ? (Ce(), new Promise((r, s) => {
    xe("copy-from", [r, s]);
    let n = { type: "copy-from", in: { buffer: t } };
    oe.postMessage(n, [t.buffer]);
  })) : ze(t), to2 = async (t, r) => {
    if (ve2()) {
      if (r?.preferredOutputLocation) throw new Error('session option "preferredOutputLocation" is not supported for proxy.');
      return Ce(), new Promise((s, n) => {
        xe("create", [s, n]);
        let a = { type: "create", in: { model: t, options: { ...r } } }, c = [];
        t instanceof Uint8Array && c.push(t.buffer), oe.postMessage(a, c);
      });
    } else return st(t, r);
  }, ro2 = async (t) => {
    if (ve2()) return Ce(), new Promise((r, s) => {
      xe("release", [r, s]);
      let n = { type: "release", in: t };
      oe.postMessage(n);
    });
    at2(t);
  }, no2 = async (t, r, s, n, a, c) => {
    if (ve2()) {
      if (s.some((f) => f[3] !== "cpu")) throw new Error("input tensor on GPU is not supported for proxy.");
      if (a.some((f) => f)) throw new Error("pre-allocated output tensor is not supported for proxy.");
      return Ce(), new Promise((f, i) => {
        xe("run", [f, i]);
        let d = s, m = { type: "run", in: { sessionId: t, inputIndices: r, inputs: d, outputIndices: n, options: c } };
        oe.postMessage(m, ft(d));
      });
    } else return it2(t, r, s, n, a, c);
  }, oo2 = async (t) => {
    if (ve2()) return Ce(), new Promise((r, s) => {
      xe("end-profiling", [r, s]);
      let n = { type: "end-profiling", in: t };
      oe.postMessage(n);
    });
    ut(t);
  };
});
var so2;
var ps2;
var yt;
var ao2 = L2(() => {
  "use strict";
  pe();
  tr2();
  Qt();
  et2();
  Zt();
  so2 = (t, r) => {
    switch (t.location) {
      case "cpu":
        return [t.type, t.dims, t.data, "cpu"];
      case "gpu-buffer":
        return [t.type, t.dims, { gpuBuffer: t.gpuBuffer }, "gpu-buffer"];
      case "ml-tensor":
        return [t.type, t.dims, { mlTensor: t.mlTensor }, "ml-tensor"];
      default:
        throw new Error(`invalid data location: ${t.location} for ${r()}`);
    }
  }, ps2 = (t) => {
    switch (t[3]) {
      case "cpu":
        return new ue2(t[0], t[2], t[1]);
      case "gpu-buffer": {
        let r = t[0];
        if (!mt(r)) throw new Error(`not supported data type: ${r} for deserializing GPU tensor`);
        let { gpuBuffer: s, download: n, dispose: a } = t[2];
        return ue2.fromGpuBuffer(s, { dataType: r, dims: t[1], download: n, dispose: a });
      }
      case "ml-tensor": {
        let r = t[0];
        if (!ht(r)) throw new Error(`not supported data type: ${r} for deserializing MLTensor tensor`);
        let { mlTensor: s, download: n, dispose: a } = t[2];
        return ue2.fromMLTensor(s, { dataType: r, dims: t[1], download: n, dispose: a });
      }
      default:
        throw new Error(`invalid data location: ${t[3]}`);
    }
  }, yt = class {
    async fetchModelAndCopyToWasmMemory(r) {
      return eo2(await Ve2(r));
    }
    async loadModel(r, s) {
      ge();
      let n;
      typeof r == "string" ? n = await this.fetchModelAndCopyToWasmMemory(r) : n = r, [this.sessionId, this.inputNames, this.outputNames, this.inputMetadata, this.outputMetadata] = await to2(n, s), ye2();
    }
    async dispose() {
      return ro2(this.sessionId);
    }
    async run(r, s, n) {
      ge();
      let a = [], c = [];
      Object.entries(r).forEach((w) => {
        let y = w[0], O = w[1], v = this.inputNames.indexOf(y);
        if (v === -1) throw new Error(`invalid input '${y}'`);
        a.push(O), c.push(v);
      });
      let f = [], i = [];
      Object.entries(s).forEach((w) => {
        let y = w[0], O = w[1], v = this.outputNames.indexOf(y);
        if (v === -1) throw new Error(`invalid output '${y}'`);
        f.push(O), i.push(v);
      });
      let d = a.map((w, y) => so2(w, () => `input "${this.inputNames[c[y]]}"`)), m = f.map((w, y) => w ? so2(w, () => `output "${this.outputNames[i[y]]}"`) : null), h = await no2(this.sessionId, c, d, i, m, n), b = {};
      for (let w = 0; w < h.length; w++) b[this.outputNames[i[w]]] = f[w] ?? ps2(h[w]);
      return ye2(), b;
    }
    startProfiling() {
    }
    endProfiling() {
      oo2(this.sessionId);
    }
  };
});
var uo2 = {};
Xe(uo2, { OnnxruntimeWebAssemblyBackend: () => Et, initializeFlags: () => io2, wasmBackend: () => ms2 });
var io2;
var Et;
var ms2;
var fo2 = L2(() => {
  "use strict";
  pe();
  tr2();
  ao2();
  io2 = () => {
    (typeof F.wasm.initTimeout != "number" || F.wasm.initTimeout < 0) && (F.wasm.initTimeout = 0);
    let t = F.wasm.simd;
    if (typeof t != "boolean" && t !== void 0 && t !== "fixed" && t !== "relaxed" && (console.warn(`Property "env.wasm.simd" is set to unknown value "${t}". Reset it to \`false\` and ignore SIMD feature checking.`), F.wasm.simd = false), typeof F.wasm.proxy != "boolean" && (F.wasm.proxy = false), typeof F.wasm.trace != "boolean" && (F.wasm.trace = false), typeof F.wasm.numThreads != "number" || !Number.isInteger(F.wasm.numThreads) || F.wasm.numThreads <= 0) if (typeof self < "u" && !self.crossOriginIsolated) F.wasm.numThreads = 1;
    else {
      let r = typeof navigator > "u" ? Nt("node:os").cpus().length : navigator.hardwareConcurrency;
      F.wasm.numThreads = Math.min(4, Math.ceil((r || 1) / 2));
    }
  }, Et = class {
    async init(r) {
      io2(), await Zn2(), await Kn2(r);
    }
    async createInferenceSessionHandler(r, s) {
      let n = new yt();
      return await n.loadModel(r, s), n;
    }
  }, ms2 = new Et();
});
pe();
pe();
pe();
var _n = "1.23.2";
{
  let t = (fo2(), kt2(uo2)).wasmBackend;
  Ge("cpu", t, 10), Ge("wasm", t, 10);
}
Object.defineProperty(F.versions, "web", { value: _n, enumerable: true });

// engine-v3/web/decision.mjs
function softmax5(z2, T = 1) {
  const m = Math.max(...z2);
  const e = z2.map((v) => Math.exp((v - m) / T));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / s);
}
function decide(logits, emb, meta) {
  const P3 = meta.policy, C = meta.classes.length;
  const prob = softmax5(Array.from(logits), P3.temperature);
  const known = prob.slice(0, C);
  const order = known.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]);
  const [p1, i1] = order[0], p2 = order[1][0];
  const pUnknown = prob[C];
  let proto = null;
  if (meta.prototypes && emb) {
    const D = emb.length, row = meta.prototypes.subarray(i1 * D, (i1 + 1) * D);
    let dot = 0;
    for (let k = 0; k < D; k++) dot += row[k] * emb[k];
    proto = dot;
  }
  const scores = { p_top1: p1, margin: p1 - p2, p_unknown: pUnknown, proto_cos: proto };
  const top5 = order.slice(0, 5).map(([p, i]) => ({ label: meta.classes[i], p }));
  let status = "accepted";
  if (pUnknown >= P3.max_unknown) status = "unknown";
  else if (p1 < P3.min_top1 || P3.min_margin != null && p1 - p2 < P3.min_margin) status = "uncertain";
  else if (P3.min_proto != null && proto != null && proto < P3.min_proto) status = "unknown";
  return { status, label: status === "accepted" ? meta.classes[i1] : null, best: meta.classes[i1], index: i1, top5, scores };
}

// engine-v3/web/hands.mjs
var PALM = [0, 5, 9, 13, 17];
var TIPS = [0, 4, 8, 12, 16, 20];
var WRIST = [53, 54];
var MAX_GAP = 8;
var seen = (f, s) => Number.isFinite(f[s * 63]);
function palm(f, s) {
  let x2 = 0, y = 0;
  for (const j2 of PALM) {
    x2 += f[(s * 21 + j2) * 3] / 5;
    y += f[(s * 21 + j2) * 3 + 1] / 5;
  }
  return [x2, y];
}
function track(frames2) {
  const last = [null, null], at3 = [-1e6, -1e6];
  const cost = (k, c) => Math.hypot(c[0] - last[k][0], c[1] - last[k][1]);
  return frames2.map((f, t) => {
    const who = [-1, -1], obs = [0, 1].filter((s) => seen(f, s)).map((s) => [s, palm(f, s)]);
    if (!obs.length) return who;
    const live = [0, 1].filter((k) => last[k] && t - at3[k] <= MAX_GAP);
    let pairs;
    if (obs.length === 2) {
      let swap = false;
      if (live.length === 2) swap = cost(0, obs[1][1]) + cost(1, obs[0][1]) < cost(0, obs[0][1]) + cost(1, obs[1][1]);
      else if (live.length === 1) swap = cost(live[0], obs[1 - live[0]][1]) < cost(live[0], obs[live[0]][1]);
      pairs = swap ? [[1, obs[0]], [0, obs[1]]] : [[0, obs[0]], [1, obs[1]]];
    } else {
      const k = live.length === 2 ? cost(0, obs[0][1]) <= cost(1, obs[0][1]) ? 0 : 1 : live.length === 1 ? live[0] : obs[0][0];
      pairs = [[k, obs[0]]];
    }
    for (const [k, [s, c]] of pairs) {
      who[s] = k;
      last[k] = c;
      at3[k] = t;
    }
    return who;
  });
}
function travel(frames2, who, k) {
  let previous = null, total = 0, n = 0;
  frames2.forEach((f, t) => {
    for (const s of [0, 1]) {
      if (who[t][s] !== k) continue;
      if (previous) for (const j2 of TIPS) {
        const a = (s * 21 + j2) * 3, b = (previous[1] * 21 + j2) * 3;
        total += Math.hypot(f[a] - previous[0][b], f[a + 1] - previous[0][b + 1]) / TIPS.length;
      }
      previous = [f, s];
      n++;
    }
  });
  return n ? total + 1e-3 * n : -1;
}
function signingHand(frames2, share = 0.1) {
  const any = frames2.filter((f) => seen(f, 0) || seen(f, 1)).length, two = frames2.filter((f) => seen(f, 0) && seen(f, 1)).length;
  if (two < 2 || two < share * any) return frames2;
  const who = track(frames2), drop = travel(frames2, who, 1) >= travel(frames2, who, 0) ? 0 : 1;
  return frames2.map((f, t) => {
    if (!who[t].includes(drop)) return f;
    const q = f.slice();
    for (const s of [0, 1]) {
      if (who[t][s] !== drop) continue;
      q.fill(NaN, s * 63, s * 63 + 63);
      if (who[t][1 - s] === 1 - drop) q.fill(NaN, WRIST[s] * 3, WRIST[s] * 3 + 3);
    }
    return q;
  });
}

// lib/asl-v31-assets.mjs
var ASL_V31_ASSET_PATH = "/models/asl-v31";
var ASL_V31_POLICY = "strict";
var ASL_V31_MODEL_VERSION = "v3.1";
var ASL_V31_TUNINGS = {
  baseline: { modelFile: "model.onnx", signingHandOnly: false, bridgesStalls: false, middleSquare: false },
  improved: { modelFile: "model-int8.onnx", signingHandOnly: true, bridgesStalls: true, middleSquare: true }
};
var ASL_V31_TUNING_DEFAULT = "baseline";
var ASL_V31_QUICK_START_FILE = "model-int8.onnx";
var ASL_V31_MODEL_FILE = ASL_V31_TUNINGS[ASL_V31_TUNING_DEFAULT].modelFile;
var ASL_CONTINUOUS_DEFAULT = false;
var ASL_V31_ASSET_PINS = {
  "model.onnx": { bytes: 13740990, sha256: "b3e05424f4674d8235ac8bc51970cef6822e12ac629c4a02bca596bc7f5d3090" },
  "model-int8.onnx": { bytes: 3897287, sha256: "30bba4c01d33100c085d4ced73b0690705d12a79321b12e94d0afc6af7cd5ca2" },
  "meta.json": { bytes: 1077990, sha256: "50d59fdada18cc5c43ac61585f3af9c81d828402e2c2ba27c5ebeae86489ad22" },
  "policy-strict.json": { bytes: 535, sha256: "751fd950bde3ab3166653bb1dd4884a155fd831bb92bc4a7a16a6691c5fb48e0" },
  "policy-balanced.json": { bytes: 536, sha256: "feca858e67e0fa5bd89ee3be7ce80bd599a7c9ab0ac8d7f952c52648519e460a" }
};

// lib/asl-v31-diagnostics.ts
function describeDecision(input, policy, handFrames) {
  const { p_top1: pTop1, margin, p_unknown: pUnknown, proto_cos: proto } = input.scores;
  const fixed = (value) => value.toFixed(2);
  let status = input.status;
  let reason = "";
  if (handFrames < policy.min_hand_frames) {
    status = "too-few-hands";
    reason = `only ${handFrames} hand frame${handFrames === 1 ? "" : "s"} in the sign (needs ${policy.min_hand_frames})`;
  } else if (status === "unknown" && pUnknown >= policy.max_unknown) {
    reason = `looks like an unsupported sign (unknown score ${fixed(pUnknown)} \u2265 ${fixed(policy.max_unknown)})`;
  } else if (status === "uncertain" && pTop1 < policy.min_top1) {
    reason = `not confident (top score ${fixed(pTop1)} < ${fixed(policy.min_top1)})`;
  } else if (status === "uncertain") {
    reason = `two signs too close (margin ${fixed(margin)} < ${fixed(policy.min_margin ?? 0)})`;
  } else if (status === "unknown") {
    reason = `unlike training examples of ${input.best} (similarity ${fixed(proto ?? 0)} < ${fixed(policy.min_proto)})`;
  }
  return { status, best: input.best, top3: input.top5.slice(0, 3), pTop1, pUnknown, proto, handFrames, reason };
}
function emptyAslV31Diagnostics() {
  return {
    observations: 0,
    handFrames: 0,
    shoulderFrames: 0,
    segmentsOpened: 0,
    segmentsCompleted: 0,
    segmentsCapped: 0,
    segmentsTooFewHands: 0,
    segmentsSkipped: 0,
    queueDepth: 0,
    queuePeak: 0,
    queueExpired: 0,
    queueOverflow: 0,
    trackingResets: 0,
    lastObservedHands: null,
    model: "not-started",
    modelError: "",
    inferences: 0,
    inferenceFailures: 0,
    lastInferenceMs: null,
    decisions: { accepted: 0, uncertain: 0, unknown: 0, "too-few-hands": 0 },
    continuous: false,
    phrases: 0,
    phraseBatches: 0,
    phraseBatchesDropped: 0,
    phraseSigns: 0,
    suggestionsPosted: 0,
    suggestionsStale: 0,
    lastDecision: null
  };
}

// lib/asl-v31-runtime.ts
var CLASSES = 523;
var EMBEDDING_SIZE = 384;
var POLICY_FILE = `policy-${ASL_V31_POLICY}.json`;
var loaded;
var fetchBinary = onnxBinary("ort-wasm-simd-threaded.wasm");
var startRuntime4 = () => fetchBinary(F);
async function fetchPinned(file, signal) {
  const pin = ASL_V31_ASSET_PINS[file];
  const bytes = await downloadModelBytes(`${ASL_V31_ASSET_PATH}/${file}`, { maxBytes: pin.bytes, signal, retries: 2 });
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const sha = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (bytes.byteLength !== pin.bytes || sha !== pin.sha256) throw new Error(`ASL V3.1 ${file} failed integrity verification`);
  return bytes;
}
async function loadModel5(file) {
  const downloads = new AbortController();
  const [modelBytes, metaBytes, policyBytes] = await Promise.all([
    fetchPinned(file, downloads.signal),
    fetchPinned("meta.json", downloads.signal),
    fetchPinned(POLICY_FILE, downloads.signal),
    startRuntime4()
  ]).catch((error) => {
    downloads.abort(error);
    throw error;
  });
  const decoder = new TextDecoder();
  const meta = JSON.parse(decoder.decode(metaBytes));
  const policy = JSON.parse(decoder.decode(policyBytes));
  const prototypes = new Float32Array(Uint8Array.from(atob(meta.prototypes_b64), (byte) => byte.charCodeAt(0)).buffer);
  if (meta.version !== "v3.1" || meta.model_sha256 !== ASL_V31_ASSET_PINS["model.onnx"].sha256 || meta.classes.length !== CLASSES || new Set(meta.classes).size !== CLASSES || meta.unknown_index !== CLASSES || meta.input.tmax !== TMAX || meta.input.points !== N_POINTS || prototypes.length !== CLASSES * EMBEDDING_SIZE) {
    throw new Error("ASL V3.1 metadata does not match the model contract");
  }
  const compile = new AbortController();
  const timeout = setTimeout(() => compile.abort(new Error("ASL V3.1 initialization timed out")), 9e4);
  try {
    const session = await abortable(
      qo.create(modelBytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all" }),
      compile.signal,
      (value) => {
        void value.release().catch(() => {
        });
      }
    );
    return { session, meta: { classes: meta.classes, policy, prototypes } };
  } finally {
    clearTimeout(timeout);
  }
}
var release = (entry) => void entry?.promise.then(({ session }) => withLandmarkInference(session, {}, () => session.release())).catch(() => {
});
var quick = (file) => file === "model.onnx" && ASL_V31_QUICK_START_FILE !== null;
async function onDevice(file) {
  try {
    return typeof caches === "object" && Boolean(await caches.match(`${ASL_V31_ASSET_PATH}/${file}`));
  } catch {
    return false;
  }
}
function model(tuning2) {
  const own = ASL_V31_TUNINGS[tuning2].modelFile;
  if (loaded && (loaded.file === own || quick(own) && loaded.file === ASL_V31_QUICK_START_FILE)) return loaded.promise;
  return adopt(own);
}
function adopt(file) {
  release(loaded);
  const entry = { file, promise: loadModel5(file) };
  loaded = entry;
  entry.promise.catch(() => {
    if (loaded === entry) loaded = void 0;
  });
  return entry.promise;
}
async function run(session, clips, read) {
  const n = clips.length, frame = N_POINTS * TMAX;
  const x2 = new Float32Array(n * frame * 3), valid = new Float32Array(n * frame), fmask = new Float32Array(n * TMAX);
  clips.forEach((clip, i) => {
    x2.set(clip.x, i * frame * 3);
    valid.set(clip.valid, i * frame);
    fmask.set(clip.fmask, i * TMAX);
  });
  const inputs = {
    x: new ue2("float32", x2, [n, TMAX, N_POINTS, 3]),
    valid: new ue2("float32", valid, [n, TMAX, N_POINTS]),
    fmask: new ue2("float32", fmask, [n, TMAX])
  };
  let results;
  try {
    results = await session.run(inputs);
    const logits = results.logits?.data, embedding = results.embedding?.data;
    if (!(logits instanceof Float32Array) || logits.length !== n * (CLASSES + 1) || !logits.every(Number.isFinite) || !(embedding instanceof Float32Array) || embedding.length !== n * EMBEDDING_SIZE || !embedding.every(Number.isFinite)) {
      throw new Error("ASL V3.1 returned invalid inference outputs");
    }
    return read(logits, embedding);
  } finally {
    Object.values(inputs).forEach((tensor) => tensor.dispose());
    Object.values(results ?? {}).forEach((tensor) => tensor.dispose());
  }
}
var spoken = (label) => label.replace(/-/g, " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
async function warmAslV31Model(tuning2 = ASL_V31_TUNING_DEFAULT) {
  const own = ASL_V31_TUNINGS[tuning2].modelFile;
  if (!loaded && quick(own)) {
    void startRuntime4();
    if (!await onDevice(own) && !loaded) adopt(ASL_V31_QUICK_START_FILE);
  }
  return warm((await model(tuning2)).session);
}
var aslV31Weights = () => loaded?.file ?? null;
var upgrading;
function upgradeAslV31Model(tuning2) {
  const file = ASL_V31_TUNINGS[tuning2].modelFile, before = loaded;
  if (!before || before.file === file || !quick(file) || before.file !== ASL_V31_QUICK_START_FILE) return Promise.resolve(false);
  return upgrading ?? (upgrading = (async () => {
    const promise = loadModel5(file), next = await promise;
    await warm(next.session);
    if (loaded !== before) {
      void next.session.release().catch(() => {
      });
      return false;
    }
    loaded = { file, promise };
    release(before);
    return true;
  })().finally(() => {
    upgrading = void 0;
  }));
}
function warm(session) {
  return withLandmarkInference(session, {}, async () => {
    const blank = {
      x: new Float32Array(TMAX * N_POINTS * 3),
      valid: new Float32Array(TMAX * N_POINTS).fill(1),
      fmask: new Float32Array(TMAX).fill(1),
      span: [0, TMAX - 1],
      frames: TMAX
    };
    let ms3 = Infinity;
    for (let i = 0; i < 3; i++) {
      const started = performance.now();
      await run(session, [blank, blank], () => void 0);
      ms3 = Math.min(ms3, (performance.now() - started) / 2);
    }
    return ms3;
  });
}
async function scoreAslV31Windows(clips, options) {
  const prepared = clips.map((clip) => prepareClip(signingHand(clip)));
  const present = prepared.filter((clip) => clip !== null);
  if (!present.length) return prepared.map(() => null);
  const { session, meta } = await model("improved");
  return withLandmarkInference(session, options, () => run(session, present, (logits, embeddings) => {
    let i = 0;
    return prepared.map((clip) => {
      if (!clip) return null;
      const { best, scores } = decide(
        logits.subarray(i * (CLASSES + 1), (i + 1) * (CLASSES + 1)),
        embeddings.subarray(i * EMBEDDING_SIZE, ++i * EMBEDDING_SIZE),
        meta
      );
      return { label: best, p: scores.p_top1, unknown: scores.p_unknown, proto: scores.proto_cos ?? 0 };
    });
  }));
}
async function recognizeAslV31(frames2, options) {
  const tuning2 = options.tuning ?? ASL_V31_TUNING_DEFAULT;
  const prepared = prepareClip(ASL_V31_TUNINGS[tuning2].signingHandOnly ? signingHand(frames2) : frames2);
  if (!prepared) return null;
  options.signal?.throwIfAborted();
  const { session, meta } = await model(tuning2);
  const handFrames = frames2.filter(hasHand).length;
  if (handFrames < meta.policy.min_hand_frames) {
    options.onDecision?.({
      status: "too-few-hands",
      best: "",
      top3: [],
      pTop1: 0,
      pUnknown: 0,
      proto: null,
      handFrames,
      reason: `only ${handFrames} hand frame${handFrames === 1 ? "" : "s"} in the sign (needs ${meta.policy.min_hand_frames})`
    });
    return null;
  }
  return withLandmarkInference(session, options, () => run(session, [prepared], (logits, embedding) => {
    const decision = decide(logits, embedding, meta);
    options.onDecision?.(describeDecision(decision, meta.policy, handFrames));
    if (decision.status !== "accepted" || !decision.label) return null;
    return {
      label: decision.label,
      text: spoken(decision.label),
      confidence: decision.scores.p_top1,
      candidates: decision.top5.map(({ label, p }) => ({ label, confidence: p })),
      ...options.embedding ? { embedding: embedding.slice() } : {}
    };
  }));
}
var aslV31Text = spoken;

// lib/asl-phrase-decoder.ts
var PHRASE_DEFAULTS = {
  phraseMs: 2400,
  proof: 2,
  step: 4,
  durations: [10, 19, 32],
  look: 6,
  overlap: 0,
  agree: 1,
  minTop1: 0.97,
  minProto: 0.8,
  maxUnknown: 0.02,
  base: 0.5,
  power: 1
};
var FRAME_MS = 1e3 / 15;
var HAND_GAP_MS2 = 500;
var MARGIN_MS2 = 600;
var EDGE_MS = 7 * FRAME_MS;
var MIN_HANDS = 3;
var KEEP_MS = 5200;
var AslPhraseSegmenter = class {
  constructor(options = PHRASE_DEFAULTS) {
    this.samples = [];
    this.active = null;
    this.waiting = false;
    this.ids = 0;
    this.stats = { opened: 0, completed: 0, capped: 0, tooFewHands: 0, phrases: 0, windows: 0 };
    this.restSince = null;
    this.options = options;
  }
  resetStats() {
    for (const key of Object.keys(this.stats)) this.stats[key] = 0;
  }
  reset() {
    this.samples = [];
    this.active = null;
    this.waiting = false;
  }
  /** A personal sign was confirmed: ignore the rest of the current movement. */
  suppressCurrentSegment() {
    const visible = this.samples.at(-1)?.hand ?? false;
    this.reset();
    this.waiting = visible;
    this.restSince = null;
  }
  /** Tells the segmenter which signs of the current movement are committed but not shown yet. */
  noteSigns(phrase, held) {
    var _a2;
    if (this.active?.id === phrase) (_a2 = this.active).proven || (_a2.proven = held.length >= this.options.proof);
  }
  observe(t, f) {
    if (!Number.isFinite(t) || f?.length !== N_POINTS * 3) {
      this.reset();
      return { reason: "hands" };
    }
    if (this.samples.length && t <= this.samples[this.samples.length - 1].t) this.reset();
    const hand4 = hasHand(f), signing = signingEvidence(f), idle = hand4 ? "idle" : "hands";
    if (this.waiting) {
      this.restSince = signing ? null : this.restSince ?? t;
      if (this.restSince === null || t - this.restSince <= HAND_GAP_MS2) return { reason: idle };
      this.waiting = false;
    }
    this.samples.push({ t, f, hand: hand4, signing });
    while (this.samples[0].t < t - KEEP_MS) this.samples.shift();
    if (!this.active && signing) {
      this.active = { id: ++this.ids, start: t, lastHand: t, nextEnd: t + this.options.step * FRAME_MS, released: false };
      this.stats.opened++;
    }
    const active = this.active;
    if (!active) return { reason: idle };
    if (signing) active.lastHand = t;
    if (!signing && t - active.lastHand > HAND_GAP_MS2) {
      this.active = null;
      if (active.released) {
        this.drop(active.lastHand);
        return { reason: "ready", phrase: active.id, ended: true };
      }
      const segment = this.samples.filter((s) => s.t >= active.start - MARGIN_MS2 && s.t <= Math.min(t, active.lastHand + MARGIN_MS2));
      this.drop(active.lastHand);
      const observedHands = segment.filter((s) => s.hand).length;
      if (observedHands < MIN_HANDS) {
        this.stats.tooFewHands++;
        return { reason: "hands" };
      }
      this.stats.completed++;
      return { reason: "ready", clip: resampleTo15Hz(segment), observedHands, phrase: active.id };
    }
    if (!active.released && signing && (active.proven || t - active.start > this.options.phraseMs)) {
      active.released = true;
      this.stats.phrases++;
    }
    const windows = [];
    while (active.nextEnd <= t) {
      if (active.nextEnd > t - KEEP_MS / 2) windows.push(...this.windowsEnding(active.nextEnd, active));
      active.nextEnd += this.options.step * FRAME_MS;
    }
    this.stats.windows += windows.length;
    return { reason: "moving", phrase: active.id, release: active.released, ...windows.length ? { windows } : {} };
  }
  drop(until) {
    this.samples = this.samples.filter((s) => s.t > until);
  }
  windowsEnding(end, active) {
    const out = [];
    if (end - active.lastHand > EDGE_MS) return out;
    for (const frames2 of this.options.durations) {
      const start = end - frames2 * FRAME_MS;
      if (start < active.start - EDGE_MS) break;
      const inside = this.samples.filter((s) => s.t >= start && s.t <= end);
      if (inside.filter((s) => s.hand).length < MIN_HANDS || !inside.some((s) => s.signing && s.t < start + EDGE_MS)) continue;
      const first = this.samples.indexOf(inside[0]);
      const span2 = this.samples.slice(Math.max(0, first - 1), first + inside.length + 1);
      out.push({ start, end, frames: frames2, clip: resampleTo15Hz(span2, start, end - FRAME_MS) });
    }
    return out;
  }
};
var AslPhraseDecoder = class {
  constructor(options = PHRASE_DEFAULTS) {
    this.phrase = -1;
    this.best = null;
    this.last = -Infinity;
    this.seen = [];
    this.held = [];
    this.options = options;
  }
  reset() {
    this.phrase = -1;
    this.best = null;
    this.last = -Infinity;
    this.seen = [];
    this.held = [];
  }
  /** Score windows of one step. Signs are returned only when `release` is set; until then they are held. */
  offer(phrase, windows, scores, release2) {
    if (phrase !== this.phrase) {
      this.reset();
      this.phrase = phrase;
    }
    const { look, overlap, minTop1, minProto, maxUnknown, base, power } = this.options;
    for (let i = 0; i < windows.length; i++) {
      const w = windows[i];
      if (this.best && w.end - this.best.end >= (look - 0.5) * FRAME_MS) this.commit();
      const s = scores[i];
      if (!s || !(s.p >= minTop1) || !(s.unknown < maxUnknown) || !(s.proto >= minProto)) continue;
      const weight = (s.p * (1 - s.unknown) - base) * w.frames ** power;
      if (weight <= 0) continue;
      const candidate = { weight, start: w.start, end: w.end, label: s.label, p: s.p };
      this.seen.push(candidate);
      if (w.start < this.last - (overlap + 0.5) * FRAME_MS) continue;
      if (!this.best || weight > this.best.weight) this.best = candidate;
    }
    return release2 ? this.held.splice(0) : [];
  }
  get current() {
    return this.phrase;
  }
  /** Committed signs that have not been released yet. */
  get pending() {
    return this.held;
  }
  /** The phrase ended: commit the pending best window. */
  finish(phrase) {
    if (phrase !== this.phrase) return [];
    if (this.best) this.commit();
    const out = this.held;
    this.reset();
    return out;
  }
  commit() {
    const best = this.best;
    this.best = null;
    const support = this.seen.filter((c) => c.label === best.label && Math.min(c.end, best.end) - Math.max(c.start, best.start) >= 0.5 * Math.min(c.end - c.start, best.end - best.start)).length;
    this.last = best.end;
    if (support >= this.options.agree) this.held.push({ label: best.label, confidence: best.p, start: best.start, end: best.end, support });
    this.seen = this.seen.filter((c) => c.end > best.end);
  }
};

// lib/asl-phrase-recognizer.ts
var BUDGET = 0.5;
var MAX_WAITING_STEPS = 2;
function affordableDurations(msPerWindow, { durations, step } = PHRASE_DEFAULTS) {
  const affordable = Math.floor(BUDGET * step * (1e3 / 15) / msPerWindow);
  return affordable >= durations.length ? durations : affordable >= 1 ? [durations[durations.length >> 1]] : [];
}
var AslPhraseRecognizer = class {
  constructor(msPerWindow, options = PHRASE_DEFAULTS) {
    this.waiting = [];
    this.running = null;
    this.released = -1;
    this.ended = /* @__PURE__ */ new Set();
    this.epoch = 0;
    this.stats = { batches: 0, windows: 0, droppedBatches: 0, signs: 0 };
    this.options = options;
    this.msPerWindow = msPerWindow;
    this.segmenter = new AslPhraseSegmenter(options);
    this.decoder = new AslPhraseDecoder(options);
  }
  get segmentStats() {
    return this.segmenter.stats;
  }
  /** False once measured inference time no longer leaves room for tracking. */
  get capable() {
    return affordableDurations(this.msPerWindow, this.options).length > 0;
  }
  reset() {
    this.segmenter.reset();
    this.clear();
  }
  resetStats() {
    this.segmenter.resetStats();
    Object.assign(this.stats, { batches: 0, windows: 0, droppedBatches: 0, signs: 0 });
  }
  suppressCurrentSegment() {
    this.segmenter.suppressCurrentSegment();
    this.clear();
  }
  observe(now, features) {
    const seen2 = this.segmenter.observe(now, features);
    const signs = [];
    if (seen2.clip) {
      this.clear();
      return { reason: seen2.reason, clip: seen2.clip, observedHands: seen2.observedHands, signs };
    }
    if (seen2.phrase === void 0) return { reason: seen2.reason, signs };
    if (seen2.windows) {
      const kept = affordableDurations(this.msPerWindow, this.options);
      const windows = seen2.windows.filter((w) => kept.includes(w.frames));
      if (windows.length) this.waiting.push({ epoch: this.epoch, phrase: seen2.phrase, windows });
      if (this.waiting.length > MAX_WAITING_STEPS) {
        this.waiting.shift();
        this.stats.droppedBatches++;
      }
    }
    if (seen2.release && this.released !== seen2.phrase) {
      this.released = seen2.phrase;
      if (this.decoder.current === seen2.phrase) signs.push(...this.decoder.offer(seen2.phrase, [], [], true));
    }
    if (seen2.ended) {
      this.ended.add(seen2.phrase);
      signs.push(...this.finishIfDone(seen2.phrase));
    }
    this.stats.signs += signs.length;
    return { reason: seen2.reason, signs };
  }
  /** The next batch to score, if any. Call `complete` with its result before asking for another. */
  next() {
    if (this.running) return void 0;
    const step = this.waiting.shift();
    this.running = step ?? null;
    return step;
  }
  /** Scores for a batch, in window order; `null` when it failed. Returns the signs that became final. */
  complete(step, scores, elapsedMs) {
    if (this.running === step) this.running = null;
    if (scores && elapsedMs !== void 0) {
      this.msPerWindow += 0.2 * (elapsedMs / step.windows.length - this.msPerWindow);
      this.stats.batches++;
      this.stats.windows += step.windows.length;
    }
    if (step.epoch !== this.epoch) return [];
    const signs = scores ? this.decoder.offer(step.phrase, step.windows, scores, this.released === step.phrase) : [];
    this.segmenter.noteSigns(step.phrase, this.decoder.pending);
    signs.push(...this.finishIfDone(step.phrase));
    this.stats.signs += signs.length;
    return signs;
  }
  finishIfDone(phrase) {
    if (!this.ended.has(phrase) || this.running?.phrase === phrase || this.waiting.some((step) => step.phrase === phrase)) return [];
    this.ended.delete(phrase);
    return this.decoder.finish(phrase);
  }
  clear() {
    this.epoch++;
    this.waiting = [];
    this.ended.clear();
    this.decoder.reset();
  }
};

// workers/recognition.worker.ts
var CONFIDENCE_THRESHOLD = 0.62;
var COOLDOWN_MS = 2600;
var frames = [];
var candidateLabel = null;
var candidateStreak = 0;
var candidateIsModel = false;
var candidateSource;
var lastConfirmation = { label: "", time: 0 };
var personalTemplates = [];
var activeLanguage = "asl";
var useAslV31 = false;
var v3Segmenter = new AslV31Segmenter();
var v3ModelReady = false;
var tuning = ASL_V31_TUNING_DEFAULT;
var continuousWanted = ASL_CONTINUOUS_DEFAULT;
var phrases = null;
var phrasesActive = false;
var V3_QUEUE_LIMIT = 5;
var queuedV3 = [];
var currentSession;
var evidenceWanted = false;
var diagnosticsEnabled = false;
var diagnostics = emptyAslV31Diagnostics();
var lastDecisionAt = 0;
var classifiers = { asl: recognizeAsl1000, bsl: recognizeBsl1064, isl: recognizeIsl263, lse: recognizeLse300 };
var loadedLanguages = /* @__PURE__ */ new Set();
var preparers = { bsl: prepareBsl1064, isl: prepareIsl263, lse: prepareLse300 };
var pending = /* @__PURE__ */ new Map();
var MODEL_LOAD_TIMEOUT_MS = 4e5;
var NORMAL_INFERENCE_TIMEOUT_MS = 2e4;
var MAX_PREDICTION_AGE_MS = 2500;
var latestPrediction = null;
var predictionTimestamp = 0;
var predictionReceivedAt = 0;
var predictionVersion = 0;
var consumedPredictionVersion = 0;
var receivedFrames = 0;
var lastInferenceAt = -Infinity;
var modelGeneration = 0;
var modelProblem = false;
var retryAfter = 0;
var blockedStarter = null;
var starterSeenAt = 0;
var NEW_MOVEMENT_AFTER_WORD_MS = 600;
var evaluatedDeparture;
var handReturnedAfterConfirmation = true;
var handWasAbsent = false;
var latestPersonal = null;
var personalTimestamp = 0;
var personalReceivedAt = 0;
var personalVersion = 0;
var consumedPersonalVersion = 0;
var hadPersonalTracking = false;
var personalProblem = false;
var personalMatcher = new TemplateMatchingClient("personal", (prediction2, timestamp) => {
  latestPersonal = prediction2;
  personalTimestamp = timestamp;
  personalReceivedAt = performance.now();
  personalVersion++;
  personalProblem = false;
}, () => {
  personalProblem = true;
});
var pslMatcher = new TemplateMatchingClient("psl", (prediction2, timestamp) => {
  if (activeLanguage !== "psl") return;
  latestPrediction = prediction2;
  predictionTimestamp = timestamp;
  predictionReceivedAt = performance.now();
  predictionVersion++;
  modelProblem = false;
}, () => {
  modelProblem = true;
});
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
  evaluatedDeparture = void 0;
  handReturnedAfterConfirmation = true;
  handWasAbsent = false;
  hadPersonalTracking = false;
  candidateSource = void 0;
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
function expireV3(now) {
  const wall = performance.now();
  while (queuedV3.length && (now - queuedV3[0].closedAt > MAX_PREDICTION_AGE_MS || wall - queuedV3[0].receivedAt > MAX_PREDICTION_AGE_MS)) {
    queuedV3.shift();
    diagnostics.segmentsSkipped++;
    diagnostics.queueExpired++;
  }
}
var quality = ({ clip }) => ({ frames: clip.length, handFrames: clip.filter(hasHand).length });
function postPhraseSigns(signs, session) {
  const now = frames.at(-1)?.timestamp ?? 0;
  for (const sign of signs) {
    if (now - sign.end > MAX_PREDICTION_AGE_MS) {
      diagnostics.suggestionsStale++;
      continue;
    }
    diagnostics.suggestionsPosted++;
    diagnostics.phraseSigns++;
    self.postMessage({
      type: "suggestion",
      session,
      gloss: sign.label,
      text: aslV31Text(sign.label),
      confidence: sign.confidence,
      timestamp: Date.now(),
      source: "model",
      modelVersion: ASL_V31_MODEL_VERSION,
      continuous: true,
      startedAt: sign.start,
      endedAt: sign.end
    });
  }
}
function submitPhrase(now) {
  const step = phrasesActive ? phrases.next() : void 0;
  if (!step) return;
  const recognizer = phrases;
  const request = { started: now, phase: "inference", controller: new AbortController() };
  pending.set("asl", request);
  const session = currentSession, startedAt = performance.now();
  scoreAslV31Windows(step.windows.map((window2) => window2.clip), { signal: request.controller.signal }).then((scores) => {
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
    retryAfter = (frames.at(-1)?.timestamp ?? now) + 5e3;
  }).finally(() => {
    if (pending.get("asl") !== request) return;
    pending.delete("asl");
    const latest = frames.at(-1);
    if (useAslV31 && latest) submitV3(latest.timestamp);
  });
}
var UPGRADE_DELAY_MS = 3e3;
var UPGRADE_RETRY_MS = 6e4;
var upgradeAt = Infinity;
function upgradeWeights() {
  if (!v3ModelReady || performance.now() < upgradeAt) return;
  upgradeAt = Infinity;
  upgradeAslV31Model(tuning).catch(() => {
    upgradeAt = performance.now() + UPGRADE_RETRY_MS;
  });
}
function submitV3(now) {
  if (pending.has("asl") || now < retryAfter) return;
  expireV3(now);
  const segment = v3ModelReady ? queuedV3.shift() : void 0;
  if (v3ModelReady && !segment) {
    submitPhrase(now);
    return;
  }
  const request = { started: now, phase: segment ? "inference" : "loading", controller: new AbortController() };
  pending.set("asl", request);
  const generation = modelGeneration;
  const startedAt = performance.now();
  if (!segment) diagnostics.model = "loading";
  const task = segment ? recognizeAslV31(segment.clip, { signal: request.controller.signal, tuning, embedding: evidenceWanted, onDecision: (decision) => {
    if (generation !== modelGeneration || request.controller.signal.aborted) return;
    diagnostics.inferences++;
    diagnostics.lastObservedHands = segment.observedHands ?? null;
    diagnostics.lastInferenceMs = performance.now() - startedAt;
    diagnostics.decisions[decision.status]++;
    diagnostics.lastDecision = { ...decision, ageMs: 0 };
    lastDecisionAt = performance.now();
    if (evidenceWanted && decision.status !== "accepted") self.postMessage({
      type: "rejection",
      session: segment.session,
      timestamp: Date.now(),
      modelVersion: ASL_V31_MODEL_VERSION,
      status: decision.status,
      reason: decision.reason,
      endedAt: segment.closedAt,
      candidates: decision.top3.map(({ label, p }) => ({ label, confidence: p })),
      landmarkQuality: quality(segment)
    });
  } }) : warmAslV31Model(tuning).then((msPerWindow) => {
    if (pending.get("asl") !== request) return;
    v3ModelReady = true;
    phrases = msPerWindow > 0 && affordableDurations(msPerWindow).length ? new AslPhraseRecognizer(msPerWindow) : null;
    diagnostics.model = "ready";
    diagnostics.modelError = "";
    upgradeAt = performance.now() + UPGRADE_DELAY_MS;
  });
  task.then((prediction2) => {
    if (generation !== modelGeneration || request.controller.signal.aborted) return;
    modelProblem = false;
    if (!prediction2 || !segment) return;
    if ((frames.at(-1)?.timestamp ?? now) - segment.closedAt > MAX_PREDICTION_AGE_MS || performance.now() - segment.receivedAt > MAX_PREDICTION_AGE_MS) {
      diagnostics.suggestionsStale++;
      return;
    }
    diagnostics.suggestionsPosted++;
    self.postMessage({
      type: "suggestion",
      session: segment.session,
      gloss: prediction2.label,
      text: prediction2.text,
      confidence: prediction2.confidence,
      timestamp: Date.now(),
      source: "model",
      modelVersion: ASL_V31_MODEL_VERSION,
      endedAt: segment.closedAt,
      landmarkQuality: quality(segment),
      ...prediction2.embedding ? { embedding: prediction2.embedding } : {},
      ...prediction2.candidates ? { candidates: prediction2.candidates } : {}
    });
  }).catch((error) => {
    if (generation !== modelGeneration || request.controller.signal.aborted) return;
    if (segment) diagnostics.inferenceFailures++;
    else {
      diagnostics.model = "failed";
      diagnostics.modelError = error instanceof Error ? error.message : String(error);
    }
    modelProblem = true;
    retryAfter = (frames.at(-1)?.timestamp ?? now) + 5e3;
  }).finally(() => {
    if (pending.get("asl") !== request) return;
    pending.delete("asl");
    const latest = frames.at(-1);
    if (useAslV31 && latest && (queuedV3.length || phrasesActive)) submitV3(latest.timestamp);
  });
}
function observeV3(now, features, session) {
  if (phrasesActive && phrases) {
    const seen3 = phrases.observe(now, features);
    postPhraseSigns(seen3.signs, session);
    if (!phrases.capable && seen3.reason !== "moving") {
      phrases.reset();
      phrasesActive = false;
    }
    return seen3;
  }
  const seen2 = v3Segmenter.observe(now, features);
  if (continuousWanted && phrases?.capable && seen2.reason !== "moving" && !seen2.clip) {
    v3Segmenter.reset();
    phrases.reset();
    phrasesActive = true;
  }
  return seen2;
}
function diagnosticsSnapshot() {
  const { opened, completed, capped, tooFewHands } = v3Segmenter.stats;
  const p = phrases?.segmentStats;
  return {
    ...diagnostics,
    weights: aslV31Weights(),
    continuous: phrasesActive,
    phrases: p?.phrases ?? 0,
    phraseBatchesDropped: phrases?.stats.droppedBatches ?? 0,
    segmentsOpened: opened + (p?.opened ?? 0),
    segmentsCompleted: completed + (p?.completed ?? 0),
    segmentsCapped: capped,
    segmentsTooFewHands: tooFewHands + (p?.tooFewHands ?? 0),
    queueDepth: queuedV3.length,
    decisions: { ...diagnostics.decisions },
    lastDecision: diagnostics.lastDecision && { ...diagnostics.lastDecision, ageMs: performance.now() - lastDecisionAt }
  };
}
self.onmessage = async (event) => {
  currentSession = event.data.session;
  if (event.data.type === "templates") {
    activeLanguage = event.data.language;
    useAslV31 = activeLanguage === "asl" && event.data.aslEngine === "v3.1";
    diagnosticsEnabled = event.data.diagnostics === true;
    evidenceWanted = event.data.evidence === true;
    const nextTuning = event.data.aslTuning ?? ASL_V31_TUNING_DEFAULT;
    if (nextTuning !== tuning) {
      tuning = nextTuning;
      v3ModelReady = false;
      phrases = null;
    }
    continuousWanted = tuning === "improved" && (event.data.aslContinuous ?? ASL_CONTINUOUS_DEFAULT);
    phrasesActive = false;
    personalTemplates = templatesForLanguage(event.data.templates, activeLanguage);
    resetSession();
    personalMatcher.configure(personalTemplates);
    return;
  }
  if (event.data.type === "prepare") {
    self.postMessage({ type: "preparing", session: event.data.session });
    if (useAslV31) submitV3(event.data.timestamp);
    else {
      const language = activeLanguage;
      preparers[language]?.().then(() => {
        loadedLanguages.add(language);
      }).catch(() => {
      });
    }
    return;
  }
  if (event.data.type === "reset") {
    resetSession();
    return;
  }
  const now = event.data.frame.timestamp;
  const previousFrame = frames.at(-1);
  if (previousFrame) {
    const gap = now - previousFrame.timestamp;
    if (gap < 0) resetSession();
    else if (gap === 0 || gap > (useAslV31 && ASL_V31_TUNINGS[tuning].bridgesStalls ? MAX_TRACKING_GAP_MS : trackingGapLimit([...frames.slice(-12), event.data.frame]))) {
      if (useAslV31) diagnostics.trackingResets++;
      resetEvidence();
    }
  }
  for (const [language, request] of pending) {
    const deadline = request.phase === "loading" ? MODEL_LOAD_TIMEOUT_MS : NORMAL_INFERENCE_TIMEOUT_MS;
    if (now - request.started < deadline) continue;
    if (request.phase === "loading") {
      request.controller.abort();
      pending.delete(language);
      modelProblem = true;
      retryAfter = now + 3e4;
      if (language === "asl" && useAslV31) {
        diagnostics.model = "failed";
        diagnostics.modelError = "model did not finish loading";
      }
    } else {
      request.controller.abort();
      invalidatePrediction();
      pending.clear();
      self.postMessage({
        type: "fault",
        session: event.data.session,
        message: "The research model stopped responding. Restarting recognition\u2026"
      });
      return;
    }
  }
  receivedFrames += 1;
  frames.push(event.data.frame);
  while (frames.length > (activeLanguage === "asl" ? 120 : 80)) frames.shift();
  const hasHand2 = event.data.frame.hands.some(validHand);
  if (hasHand2 && handWasAbsent) handReturnedAfterConfirmation = true;
  handWasAbsent = !hasHand2;
  if (!hasHand2 && hadPersonalTracking) invalidatePersonal();
  hadPersonalTracking = hasHand2;
  if (latestPersonal && (now - personalTimestamp > MAX_PREDICTION_AGE_MS || performance.now() - personalReceivedAt > MAX_PREDICTION_AGE_MS)) latestPersonal = null;
  if (hasHand2) personalMatcher.submit(frames);
  const personal = latestPersonal;
  const starterAnalysis = activeLanguage === "asl" && !useAslV31 ? analyzeAslStarter(frames) : null;
  const starter = starterAnalysis?.prediction ?? null;
  if (activeLanguage === "asl" && latestPrediction?.label.trim().toUpperCase() === "YES" && starter?.label !== "YES") invalidatePrediction();
  const v3Features = event.data.frame.aslV3Features;
  if (useAslV31 && v3Features) {
    diagnostics.observations++;
    if (hasHand2) diagnostics.handFrames++;
    if (Number.isFinite(v3Features[(42 + 7) * 3]) && Number.isFinite(v3Features[(42 + 8) * 3])) diagnostics.shoulderFrames++;
  }
  const v3Motion = useAslV31 ? observeV3(now, v3Features, event.data.session) : null;
  const observed = activeLanguage === "asl" && !useAslV31 ? analyzeSignMotion(frames) : null;
  const startsInConfirmedTail = observed?.completion === "departure" && !handReturnedAfterConfirmation && observed.sequence[0].timestamp - lastConfirmation.time < NEW_MOVEMENT_AFTER_WORD_MS;
  const motion = startsInConfirmedTail ? { ready: false, sequence: [], reason: "hands" } : v3Motion ? { ready: Boolean(v3Motion.clip), sequence: [], reason: v3Motion.reason } : observed ?? { ...analyzeGenericSignMotion(frames), sequence: frames };
  const departureEnd = observed?.completion === "departure" && !startsInConfirmedTail ? observed.sequence.at(-1)?.timestamp : void 0;
  if (v3Motion) {
    if (v3Motion.clip) {
      expireV3(now);
      if (queuedV3.length >= V3_QUEUE_LIMIT) {
        queuedV3.shift();
        diagnostics.segmentsSkipped++;
        diagnostics.queueOverflow++;
      }
      queuedV3.push({
        clip: v3Motion.clip,
        observedHands: v3Motion.observedHands,
        closedAt: now,
        receivedAt: performance.now(),
        session: event.data.session
      });
      diagnostics.queuePeak = Math.max(diagnostics.queuePeak, queuedV3.length);
    }
    submitV3(now);
    upgradeWeights();
  } else if (!motion.ready || starterAnalysis?.ambiguousOpenPalm) invalidatePrediction();
  else {
    if (latestPrediction && (now - predictionTimestamp > MAX_PREDICTION_AGE_MS || performance.now() - predictionReceivedAt > MAX_PREDICTION_AGE_MS)) invalidatePrediction();
    const language = activeLanguage;
    const classifier = language in classifiers ? classifiers[language] : null;
    if (language === "psl" && frames.length >= 24 && receivedFrames % 6 === 0) pslMatcher.submit([...motion.sequence]);
    const cadence = language === "isl" ? 8 : 6;
    const inferenceDue = language === "asl" ? now - lastInferenceAt >= 250 : receivedFrames % cadence === 0;
    const freshResult = latestPrediction && Number.isFinite(latestPrediction.confidence) && latestPrediction.confidence >= CONFIDENCE_THRESHOLD && consumedPredictionVersion !== predictionVersion;
    if (classifier && MODEL_ADAPTERS[language].status === "experimental" && frames.length >= (language === "asl" ? 6 : 24) && inferenceDue && (departureEnd === void 0 || departureEnd !== evaluatedDeparture) && !freshResult && !pending.has(language) && now >= retryAfter) {
      const request = { started: now, phase: language === "asl" ? "inference" : "loading", controller: new AbortController() };
      pending.set(language, request);
      lastInferenceAt = now;
      const generation = modelGeneration;
      const submittedAt = performance.now();
      classifier([...motion.sequence], { signal: request.controller.signal, onPhase: (phase) => {
        if (pending.get(language) !== request) return;
        request.phase = phase;
        if (phase === "inference") loadedLanguages.add(language);
        request.started = frames.at(-1)?.timestamp ?? now;
      } }).then((prediction2) => {
        if (generation !== modelGeneration || request.controller.signal.aborted) return;
        if ((frames.at(-1)?.timestamp ?? now) - now > MAX_PREDICTION_AGE_MS || performance.now() - submittedAt > MAX_PREDICTION_AGE_MS) return;
        if (departureEnd !== void 0) evaluatedDeparture = departureEnd;
        latestPrediction = prediction2;
        predictionTimestamp = now;
        predictionReceivedAt = performance.now();
        predictionVersion += 1;
        modelProblem = false;
      }).catch(() => {
        if (generation !== modelGeneration || request.controller.signal.aborted) return;
        invalidatePrediction();
        modelProblem = true;
        retryAfter = (frames.at(-1)?.timestamp ?? now) + 5e3;
      }).finally(() => {
        if (pending.get(language) === request) pending.delete(language);
      });
    }
  }
  const direct = personal ?? starter;
  if (direct?.label === blockedStarter) starterSeenAt = now;
  else if (now - starterSeenAt > 500) blockedStarter = null;
  const rawResult = direct?.label === blockedStarter ? null : direct ?? latestPrediction;
  const result = rawResult && Number.isFinite(rawResult.confidence) ? rawResult : null;
  const source = result ? result === personal ? "personal" : result === starter ? "starter" : "model" : void 0;
  const feedback = starterAnalysis?.ambiguousOpenPalm && !personal ? "This movement resembles more than one sign. Pause and try again." : personalProblem ? "Saved signs could not be checked. Retrying shortly\u2026" : modelProblem ? activeLanguage === "asl" && !useAslV31 ? "The research model could not run. Common ASL signs and saved personal signs are still available. Retrying shortly\u2026" : "The research model could not run. Saved personal signs are still available. Retrying shortly\u2026" : motion.reason === "hands" ? "Keep your signing hand in view. Tracking will resume automatically." : motion.reason === "moving" ? "Following your movement\u2026" : result ? "Checking your sign\u2026" : "Ready. Sign naturally, then pause briefly between words.";
  self.postMessage({
    type: "analysis",
    session: event.data.session,
    frameId: event.data.frameId,
    state: frames.length < 6 ? "listening" : result ? "processing" : "uncertain",
    candidate: result?.label ?? null,
    confidence: result?.confidence ?? 0,
    bufferSize: frames.length,
    feedback,
    source,
    motionReason: motion.reason,
    ...(useAslV31 ? !v3ModelReady : activeLanguage in preparers && !loadedLanguages.has(activeLanguage) && !modelProblem) ? { preparing: true } : {},
    ...diagnosticsEnabled && useAslV31 ? { diagnostics: diagnosticsSnapshot() } : {}
  });
  if (!result || result.confidence < CONFIDENCE_THRESHOLD) {
    candidateLabel = null;
    candidateStreak = 0;
    return;
  }
  if (result === latestPrediction) {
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
  if (candidateLabel === result.label && candidateSource === source) candidateStreak += 1;
  else {
    candidateLabel = result.label;
    candidateSource = source;
    candidateStreak = 1;
  }
  if (shouldConfirm({
    confidence: result.confidence,
    threshold: CONFIDENCE_THRESHOLD,
    streak: candidateStreak,
    sameLabel: lastConfirmation.label === result.label,
    elapsedSinceLast: now - lastConfirmation.time,
    cooldown: COOLDOWN_MS
  })) {
    self.postMessage({
      type: "confirmed",
      session: event.data.session,
      text: result.text,
      gloss: result.label,
      confidence: result.confidence,
      timestamp: Date.now(),
      source
    });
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
/*! Bundled license information:

onnxruntime-web/dist/ort.bundle.min.mjs:
onnxruntime-web/dist/ort.wasm.bundle.min.mjs:
  (*!
   * ONNX Runtime Web v1.23.2
   * Copyright (c) Microsoft Corporation. All rights reserved.
   * Licensed under the MIT License.
   *)

onnxruntime-web/dist/ort.bundle.min.mjs:
  (**
   * @license
   * Copyright 2021 Google LLC. All Rights Reserved.
   * Licensed under the Apache License, Version 2.0 (the "License");
   * you may not use this file except in compliance with the License.
   * You may obtain a copy of the License at
   *
   * http://www.apache.org/licenses/LICENSE-2.0
   *
   * Unless required by applicable law or agreed to in writing, software
   * distributed under the License is distributed on an "AS IS" BASIS,
   * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   * See the License for the specific language governing permissions and
   * limitations under the License.
   * =============================================================================
   *)
  (**
   * @license
   * Copyright 2020 Google LLC. All Rights Reserved.
   * Licensed under the Apache License, Version 2.0 (the "License");
   * you may not use this file except in compliance with the License.
   * You may obtain a copy of the License at
   *
   * http://www.apache.org/licenses/LICENSE-2.0
   *
   * Unless required by applicable law or agreed to in writing, software
   * distributed under the License is distributed on an "AS IS" BASIS,
   * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   * See the License for the specific language governing permissions and
   * limitations under the License.
   * =============================================================================
   *)
  (**
   * @license
   * Copyright 2019 Google LLC. All Rights Reserved.
   * Licensed under the Apache License, Version 2.0 (the "License");
   * you may not use this file except in compliance with the License.
   * You may obtain a copy of the License at
   *
   * http://www.apache.org/licenses/LICENSE-2.0
   *
   * Unless required by applicable law or agreed to in writing, software
   * distributed under the License is distributed on an "AS IS" BASIS,
   * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   * See the License for the specific language governing permissions and
   * limitations under the License.
   * =============================================================================
   *)
*/
