import { FaceLandmarker, FilesetResolver, HandLandmarker, PoseLandmarker, type HandLandmarkerResult, type PoseLandmarkerResult } from "@mediapipe/tasks-vision";
import { cpuTaskCanvas, webGlAvailable } from "../lib/cpu-image-canvas";
import { gatherFrame } from "../engine-v3/web/preprocess.mjs";
import { POSE_SLOTS, type AslV3TrackerInput, type AslV3TrackerOutput, type AslV3TrackerTimings, type TrackerFiles } from "../lib/asl-v3-tracker";
import { MAX_TRACKING_GAP_MS } from "../lib/frame-timing";
import { faceCuePoints } from "../lib/vision-engine";
import { downloadModelBytes } from "../lib/model-download";
import { LOCAL_MODEL_PATH, LOCAL_WASM_PATH, VISION_MODELS } from "../lib/vision-runtime.mjs";
import type { Point, VisionFrame } from "../lib/vision-types";

type Delegate = "CPU" | "GPU";
type TrackingTasks = { hand: HandLandmarker; pose: PoseLandmarker };
type TaskFile = { file: string; bytes: number; sha256: string };

let tasks: TrackingTasks | undefined;
// "pose" role: a second worker instance that runs only the pose landmarker, in parallel
// with hand tracking (see AslV3Tracker). The default role tracks hands, pose and face cues.
let poseOnly: PoseLandmarker | undefined;
let faceTask: FaceLandmarker | undefined;
let canvas: OffscreenCanvas | undefined;
let context: OffscreenCanvasRenderingContext2D | null;
let lastTaskTimestamp = -Infinity;
let lastPoseTimestamp = -Infinity;
let lastFaceTimestamp = -Infinity;
let framesTracked = 0;
// Face cues feed only the overlay, framing indicator and personal templates (V3.1 is
// face-free). Sampling them every 150 ms, sometimes on the same frame as pose, cost the
// camera-rate hand observations that V3.1 accuracy depends on (sprint 2026-11-23). They
// are carried forward for up to MAX_TRACKING_GAP_MS, so every frame still has face cues.
const FACE_INTERVAL_MS = 400;
let lastPose: PoseLandmarkerResult | null = null;
let lastFace: Point[] = [];

async function loadTask(file: TaskFile): Promise<Uint8Array<ArrayBuffer>> {
  const buffer = await downloadModelBytes(new URL(`${LOCAL_MODEL_PATH}/${file.file}`, self.location.origin).href, { maxBytes: file.bytes, retries: 2 });
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  const sha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  if (buffer.byteLength !== file.bytes || sha256 !== file.sha256) throw new Error(`${file.file} fingerprint mismatch`);
  return buffer;
}

type Files = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;
const resolveFiles = () => FilesetResolver.forVisionTasks(new URL(LOCAL_WASM_PATH, self.location.origin).href);
const networkFetch = self.fetch.bind(self);
let program: Uint8Array<ArrayBuffer> | undefined;
/** MediaPipe downloads its program once the models are there, and again for every task. This way it arrives together with
 * the models, and only once. */
function serveProgram(files: Files, bytes: Uint8Array<ArrayBuffer>) {
  program = bytes;
  self.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    return program && url === files.wasmBinaryPath ? Promise.resolve(new Response(program, { headers: { "Content-Type": "application/wasm" } })) : networkFetch(input, init);
  };
}

async function initialize(preferred?: Delegate) {
  if (typeof OffscreenCanvas !== "function") throw new Error("This browser does not provide worker canvas support for ASL tracking");
  const files = await resolveFiles();
  const [programBytes, handBuffer, poseBuffer] = await Promise.all([
    downloadModelBytes(files.wasmBinaryPath, { maxBytes: 32 * 1024 * 1024, retries: 2 }),
    loadTask(VISION_MODELS.hand),
    loadTask(VISION_MODELS.pose),
  ]);
  serveProgram(files, programBytes);
  const webGl = webGlAvailable();
  async function start(delegate: Delegate) {
    const results = await Promise.allSettled([
      HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: handBuffer, delegate }, canvas: cpuTaskCanvas(webGl), runningMode: "VIDEO", numHands: 2,
      }),
      PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: poseBuffer, delegate }, canvas: cpuTaskCanvas(webGl), runningMode: "VIDEO", numPoses: 1,
      }),
    ]);
    const [hand, pose] = results;
    if (hand.status === "fulfilled" && pose.status === "fulfilled") return { hand: hand.value, pose: pose.value };
    for (const result of results) if (result.status === "fulfilled") result.value.close();
    throw hand.status === "rejected" ? hand.reason : pose.status === "rejected" ? pose.reason : new Error("Tracking models could not start");
  }

  let delegate = webGl ? preferred ?? await probeDelegate(start) : "CPU";
  try {
    tasks = await start(delegate);
  } catch (error) {
    if (delegate === "CPU") throw error;
    delegate = "CPU";
    tasks = await start(delegate);
  }
  faceFiles = files;
  return { delegate, files: { program: programBytes.slice(), pose: poseBuffer } };
}

// Face points only feed the overlay, the framing outline and personal signs: V3.1 is face-free. So the face model is
// fetched once tracking runs, and does without for good if it can't be had.
const FACE_AFTER_FRAMES = 30;
let faceFiles: Files | undefined;
let faceBuffer: Uint8Array<ArrayBuffer> | undefined;
let faceWanted = false;
let framesSeen = 0;
/** Starting a task blocks this worker for a moment, so it waits until no hand is in view, or for five seconds of frames. */
function startFace(handsVisible: boolean) {
  const files = faceFiles;
  if (!files) return;
  if (!faceWanted && framesSeen >= FACE_AFTER_FRAMES) {
    faceWanted = true;
    loadTask(VISION_MODELS.face).then(bytes => { faceBuffer = bytes; faceDeadline = framesSeen + 75; }, () => { faceFiles = program = undefined; });
  }
  if (!faceBuffer || (handsVisible && framesSeen < faceDeadline)) return;
  const modelAssetBuffer = faceBuffer;
  faceFiles = faceBuffer = undefined;
  void FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetBuffer, delegate: "CPU" },
    canvas: cpuTaskCanvas(webGlAvailable()),
    runningMode: "VIDEO",
    numFaces: 1,
    minFaceDetectionConfidence: 0.55,
    minFacePresenceConfidence: 0.55,
    minTrackingConfidence: 0.55,
    outputFaceBlendshapes: false,
  }).then(task => { faceTask = task; }, () => {}).finally(() => { program = undefined; });
}
let faceDeadline = Infinity;

async function probeDelegate(start: (delegate: Delegate) => Promise<TrackingTasks>): Promise<Delegate> {
  // Use the lab's neutral frame, three warm-up frames and eight timed frames.
  // A software renderer cannot accelerate the tracking tasks. Avoid its
  // synchronous shader/readback stalls before benchmarking actual hardware.
  const graphics = new OffscreenCanvas(1, 1).getContext("webgl2");
  if (!graphics) return "CPU";
  const rendererInfo = graphics.getExtension("WEBGL_debug_renderer_info");
  const renderer = String(graphics.getParameter(rendererInfo ? rendererInfo.UNMASKED_RENDERER_WEBGL : graphics.RENDERER));
  graphics.getExtension("WEBGL_lose_context")?.loseContext();
  if (/SwiftShader|llvmpipe|softpipe|software|Microsoft Basic Render/i.test(renderer)) return "CPU";

  const probe = new OffscreenCanvas(640, 480);
  const context = probe.getContext("2d");
  if (!context) return "CPU";
  context.fillStyle = "#808080";
  context.fillRect(0, 0, probe.width, probe.height);
  async function time(delegate: Delegate, budgetMs = Infinity) {
    let candidate: TrackingTasks | undefined;
    try {
      candidate = await start(delegate);
      const { hand, pose } = candidate;
      const probeStartedAt = performance.now();
      for (let t = 1; t <= 3; t++) {
        hand.detectForVideo(probe, t);
        pose.detectForVideo(probe, t);
        if (performance.now() - probeStartedAt > budgetMs) return Infinity;
      }
      const startedAt = performance.now();
      for (let t = 4; t <= 11; t++) {
        hand.detectForVideo(probe, t);
        pose.detectForVideo(probe, t);
        if (performance.now() - probeStartedAt > budgetMs) return Infinity;
      }
      return performance.now() - startedAt;
    } catch {
      return Infinity;
    } finally {
      candidate?.hand.close();
      candidate?.pose.close();
    }
  }
  const cpu = await time("CPU");
  // Software WebGL can spend seconds per probe frame. Stop once GPU work
  // exceeds the CPU benchmark budget, with room for hardware shader warm-up.
  const gpu = await time("GPU", Number.isFinite(cpu) ? Math.max(1500, cpu * 2) : 5000);
  return gpu < cpu ? "GPU" : "CPU";
}

function trackerFrame(hands: HandLandmarkerResult, pose: PoseLandmarkerResult | null,
  width: number, height: number, timestamp: number): VisionFrame & { aslV3Features: Float32Array } {
  const toPoint = ({ x, y, z, visibility }: Point): Point => ({ x, y, z, visibility });
  return {
    timestamp,
    hands: hands.landmarks.map((points, index) => {
      const label = hands.handedness[index]?.[0]?.categoryName;
      return {
        landmarks: points.map(toPoint),
        handedness: label === "Left" || label === "Right" ? label : "Unknown",
        gesture: "None",
        gestureScore: 0,
      };
    }),
    face: timestamp - lastFaceTimestamp <= MAX_TRACKING_GAP_MS ? lastFace : [],
    pose: pose?.landmarks[0]?.map(toPoint) ?? [],
    aslV3Features: gatherFrame(hands, pose, null, width, height),
  };
}

async function initializePoseOnly(delegate: Delegate, given?: TrackerFiles) {
  if (typeof OffscreenCanvas !== "function") throw new Error("This browser does not provide worker canvas support for ASL tracking");
  const files = await resolveFiles();
  if (given) serveProgram(files, given.program);
  const poseBuffer = given?.pose ?? await loadTask(VISION_MODELS.pose);
  poseOnly = await PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: poseBuffer, delegate }, canvas: cpuTaskCanvas(), runningMode: "VIDEO", numPoses: 1,
  });
  program = undefined;
}

function draw(image: ImageBitmap, width: number, height: number, timestamp: number) {
  if (!canvas || canvas.width !== width || canvas.height !== height) {
    canvas = new OffscreenCanvas(width, height);
    context = canvas.getContext("2d");
  }
  if (!context || !canvas) throw new Error("Could not read ASL camera frames");
  context.drawImage(image, 0, 0, width, height);
  const taskTimestamp = Math.max(Math.round(timestamp), lastTaskTimestamp + 1);
  lastTaskTimestamp = taskTimestamp;
  return { canvas, taskTimestamp };
}

function trackPose({ image, width, height, timestamp, middleSquare = false }: Extract<AslV3TrackerInput, { type: "frame" }>) {
  if (!poseOnly) throw new Error("ASL pose worker is not initialized");
  const { canvas, taskTimestamp } = draw(image, width, height, timestamp);
  const found = poseOnly.detectForVideo(canvas, taskTimestamp), pose = middleSquare ? matchDepth(found, width, height) : found;
  const toPoint = ({ x, y, z, visibility }: Point): Point => ({ x, y, z, visibility });
  return { points: pose.landmarks[0]?.map(toPoint) ?? [], slots: gatherFrame(null, pose, null, width, height).slice(POSE_SLOTS[0], POSE_SLOTS[1]) };
}

let square: OffscreenCanvas | undefined;
let squareContext: OffscreenCanvasRenderingContext2D | null = null;
/**
 * Hands from the middle square of a landscape frame, in whole-frame coordinates. The palm
 * detector squeezes its input into a small square, so side margins shrink the hands. Depth is
 * relative to the input's width: from a square it gets the scale V3.1 learned from portrait video.
 */
function detectHands(hand: HandLandmarker, frame: OffscreenCanvas, width: number, height: number, timestamp: number): HandLandmarkerResult {
  if (width <= height) return hand.detectForVideo(frame, timestamp);
  if (!square || square.width !== height) { square = new OffscreenCanvas(height, height); squareContext = square.getContext("2d"); }
  if (!squareContext) return hand.detectForVideo(frame, timestamp);
  const left = Math.round((width - height) / 2);
  squareContext.drawImage(frame, left, 0, height, height, 0, 0, height, height);
  const result = hand.detectForVideo(square, timestamp);
  return { ...result, landmarks: result.landmarks.map(points => points.map(point => ({ ...point, x: (point.x * height + left) / width }))) };
}
/** Pose depth on the same scale as the hands above. */
const matchDepth = (pose: PoseLandmarkerResult, width: number, height: number): PoseLandmarkerResult => width <= height ? pose
  : { ...pose, landmarks: pose.landmarks.map(points => points.map(point => ({ ...point, z: point.z * width / height }))) } as PoseLandmarkerResult;

function track({ image, width, height, timestamp, externalPose, middleSquare = false }: Extract<AslV3TrackerInput, { type: "frame" }>) {
  if (!tasks) throw new Error("ASL tracking worker is not initialized");
  const startedAt = performance.now();
  const { canvas, taskTimestamp } = draw(image, width, height, timestamp);
  const drawnAt = performance.now();
  const hands = middleSquare ? detectHands(tasks.hand, canvas, width, height, taskTimestamp) : tasks.hand.detectForVideo(canvas, taskTimestamp);
  const handAt = performance.now();
  // With a parallel pose worker the main thread merges its latest pose; never run it here.
  framesSeen++;
  const runPose = !externalPose && (++framesTracked % 2 === 0 || !lastPose || timestamp - lastPoseTimestamp > MAX_TRACKING_GAP_MS);
  if (runPose) {
    lastPose = null;
    lastPose = tasks.pose.detectForVideo(canvas, taskTimestamp);
    if (middleSquare) lastPose = matchDepth(lastPose, width, height);
    lastPoseTimestamp = timestamp;
  }
  const poseAt = performance.now();
  // Never stack face on a pose frame; a stale face (> FACE_INTERVAL_MS) runs on the next hand-only frame.
  if (faceTask && !runPose && timestamp - lastFaceTimestamp >= FACE_INTERVAL_MS) {
    lastFace = [];
    lastFace = faceCuePoints(faceTask.detectForVideo(canvas, taskTimestamp).faceLandmarks[0] ?? []);
    lastFaceTimestamp = timestamp;
  }
  timings = { draw: drawnAt - startedAt, hand: handAt - drawnAt, pose: poseAt - handAt, face: performance.now() - poseAt,
    hands: hands.landmarks.length };
  return trackerFrame(hands, externalPose ? null : lastPose, width, height, timestamp);
}
let timings: AslV3TrackerTimings | undefined;

self.onmessage = async ({ data }: MessageEvent<AslV3TrackerInput>) => {
  try {
    if (data.type === "init") {
      if (data.role === "pose") {
        await initializePoseOnly(data.delegate ?? "CPU", data.files);
        self.postMessage({ type: "ready", delegate: data.delegate ?? "CPU" } satisfies AslV3TrackerOutput);
        return;
      }
      const { delegate, files } = await initialize(data.delegate);
      self.postMessage({ type: "ready", delegate, files } satisfies AslV3TrackerOutput, [files.program.buffer, files.pose.buffer]);
    } else if (data.type === "reset") {
      framesTracked = 0;
      lastPose = null;
      lastFaceTimestamp = -Infinity;
      lastFace = [];
    } else if (poseOnly) {
      const result = trackPose(data);
      self.postMessage({ type: "pose", id: data.id, timestamp: data.timestamp, ...result } satisfies AslV3TrackerOutput, [result.slots.buffer]);
    } else {
      const startedAt = performance.now();
      const frame = track(data);
      self.postMessage({ type: "frame", id: data.id, frame, trackingMs: performance.now() - startedAt, timings } satisfies AslV3TrackerOutput,
        [frame.aslV3Features.buffer]);
      startFace(frame.hands.length > 0);
    }
  } catch (error) {
    self.postMessage({ type: "error", id: data.type === "frame" ? data.id : undefined,
      message: error instanceof Error ? error.message : String(error) } satisfies AslV3TrackerOutput);
  } finally {
    if (data.type === "frame") data.image.close();
  }
};
/// <reference lib="webworker" />

