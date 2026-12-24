import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ gesture: vi.fn(), face: vi.fn(), pose: vi.fn() }));
vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: { forVisionTasks: vi.fn(async () => ({})) },
  GestureRecognizer: { createFromOptions: mocks.gesture },
  FaceLandmarker: { createFromOptions: mocks.face },
  PoseLandmarker: { createFromOptions: mocks.pose },
}));
beforeEach(() => { vi.resetAllMocks(); vi.resetModules(); });
afterEach(() => vi.useRealTimers());
describe("vision resources and capture cadence", () => {
  it("releases models that loaded when another model fails to start", async () => {
    const gesture = { close: vi.fn() }, pose = { close: vi.fn() };
    mocks.gesture.mockResolvedValue(gesture);
    mocks.face.mockRejectedValue(new Error("Face model download failed"));
    mocks.pose.mockResolvedValue(pose);
    const { VisionEngine } = await import("../lib/vision-engine");
    await expect(VisionEngine.create()).rejects.toThrow("Face model download failed");
    // Self-hosted and CDN attempts each release what they loaded.
    expect(gesture.close).toHaveBeenCalledTimes(2);
    expect(pose.close).toHaveBeenCalledTimes(2);
  });
  it("loads self-hosted assets first and falls back to the pinned CDN copy", async () => {
    const part = () => ({ close: vi.fn() });
    mocks.gesture.mockImplementation(async (_files, options) => {
      if (options.baseOptions.modelAssetPath.startsWith("/vision/")) throw new Error("404");
      return part();
    });
    mocks.face.mockResolvedValue(part()); mocks.pose.mockResolvedValue(part());
    const { VisionEngine } = await import("../lib/vision-engine");
    const { FilesetResolver } = await import("@mediapipe/tasks-vision");
    const engine = await VisionEngine.create();
    expect(engine.assetSource).toBe("cdn");
    expect(vi.mocked(FilesetResolver.forVisionTasks).mock.calls.map(([path]) => path)).toEqual([
      "/vision/wasm", "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm"]);
    mocks.gesture.mockResolvedValue(part());
    expect((await VisionEngine.create()).assetSource).toBe("self-hosted");
  });
  it.each([[0, 50, 100, 150], [0, 300, 600, 900]])("leaves capacity for hands at fast and slow camera cadence: %j", async (...times) => {
    const gesture = { close: vi.fn(), recognizeForVideo: vi.fn().mockReturnValue({ landmarks: [], handedness: [], gestures: [] }) };
    const face = { close: vi.fn(), detectForVideo: vi.fn().mockReturnValue({ faceLandmarks: [] }) };
    const pose = { close: vi.fn(), detectForVideo: vi.fn().mockReturnValue({ landmarks: [] }) };
    mocks.gesture.mockResolvedValue(gesture); mocks.face.mockResolvedValue(face); mocks.pose.mockResolvedValue(pose);
    const { VisionEngine } = await import("../lib/vision-engine");
    const engine = await VisionEngine.create();
    for (const time of times) engine.process({} as HTMLVideoElement, time);
    expect(gesture.recognizeForVideo).toHaveBeenCalledTimes(4);
    expect(face.detectForVideo).toHaveBeenCalledTimes(2);
    expect(pose.detectForVideo).toHaveBeenCalledTimes(2);
    vi.useFakeTimers();
    engine.close();
    vi.advanceTimersByTime(60000);
    expect(gesture.close).toHaveBeenCalledOnce();
  });
  it("uses the same tasks again after a short break, without coordinates from before it", async () => {
    vi.useFakeTimers();
    const points = (length: number) => Array.from({ length }, (_, index) => ({ x: index / 500, y: 0.4, z: 0 }));
    const gesture = { close: vi.fn(), recognizeForVideo: () => ({ landmarks: [], handedness: [], gestures: [] }) };
    const face = { close: vi.fn(), detectForVideo: vi.fn().mockReturnValueOnce({ faceLandmarks: [points(478)] }).mockReturnValue({ faceLandmarks: [] }) };
    mocks.gesture.mockResolvedValue(gesture); mocks.face.mockResolvedValue(face);
    mocks.pose.mockResolvedValue({ close: vi.fn(), detectForVideo: () => ({ landmarks: [] }) });
    const { VisionEngine } = await import("../lib/vision-engine");
    const engine = await VisionEngine.create();
    expect(engine.process({} as HTMLVideoElement, 0).face).toHaveLength(20);
    engine.close();
    vi.advanceTimersByTime(59000);
    expect(await VisionEngine.create()).toBe(engine);
    vi.advanceTimersByTime(60000);
    expect(gesture.close).not.toHaveBeenCalled(); // in use again
    expect(engine.process({} as HTMLVideoElement, 200).face).toEqual([]);
    expect(mocks.gesture).toHaveBeenCalledTimes(1);
  });
  it("does not use tasks again that have failed", async () => {
    const gesture = { close: vi.fn(), recognizeForVideo: () => { throw new Error("lost"); } };
    mocks.gesture.mockResolvedValue(gesture); mocks.face.mockResolvedValue({ close: vi.fn() }); mocks.pose.mockResolvedValue({ close: vi.fn() });
    const { VisionEngine } = await import("../lib/vision-engine");
    const engine = await VisionEngine.create();
    expect(() => engine.process({} as HTMLVideoElement, 0)).toThrow("lost");
    engine.close();
    expect(gesture.close).toHaveBeenCalledOnce();
    expect(await VisionEngine.create()).not.toBe(engine);
  });
  it("does not shift landmark indices when a task returns an incomplete group", async () => {
    const points = (length: number) => Array.from({ length }, (_, index) => ({ x: index / 500, y: 0.4, z: 0 }));
    const facePoints = points(478), posePoints = points(33);
    const face = { close: vi.fn(), detectForVideo: vi.fn().mockReturnValue({ faceLandmarks: [facePoints] }) };
    const pose = { close: vi.fn(), detectForVideo: vi.fn().mockReturnValue({ landmarks: [posePoints] }) };
    delete facePoints[13];
    posePoints[12].x = Number.NaN;
    mocks.gesture.mockResolvedValue({ close: vi.fn(), recognizeForVideo: () => ({ landmarks: [], handedness: [], gestures: [] }) });
    mocks.face.mockResolvedValue(face);
    mocks.pose.mockResolvedValue(pose);
    const { VisionEngine } = await import("../lib/vision-engine");
    const engine = await VisionEngine.create();
    const source = {} as HTMLVideoElement;
    expect(engine.process(source, 0)).toMatchObject({ face: [], pose: [] });
    face.detectForVideo.mockReturnValue({ faceLandmarks: [points(478)] });
    pose.detectForVideo.mockReturnValue({ landmarks: [points(33)] });
    engine.process(source, 50);
    const recovered = engine.process(source, 150);
    expect(recovered.face[3].x).toBe(13 / 500);
    expect(recovered.pose[12].x).toBe(12 / 500);
    engine.close();
  });
  it("does not reuse cached face and pose coordinates across a long camera gap", async () => {
    const point = { x: 0.3, y: 0.4, z: 0 };
    mocks.gesture.mockResolvedValue({ close: vi.fn(), recognizeForVideo: () => ({ landmarks: [], handedness: [], gestures: [] }) });
    mocks.face.mockResolvedValue({ close: vi.fn(), detectForVideo: () => ({ faceLandmarks: [Array(478).fill(point)] }) });
    mocks.pose.mockResolvedValue({ close: vi.fn(), detectForVideo: () => ({ landmarks: [Array(33).fill(point)] }) });
    const { VisionEngine } = await import("../lib/vision-engine");
    const engine = await VisionEngine.create();
    const source = {} as HTMLVideoElement;
    const initial = engine.process(source, 0);
    expect(initial.face).toHaveLength(20);
    expect(initial.pose).toHaveLength(33);
    expect(engine.process(source, 800)).toMatchObject({ face: [], pose: [] });
    expect(engine.process(source, 850).pose).toHaveLength(33);
    engine.close();
  });
});

it("preserves Tasks handedness and forwards the exact unmirrored source", async () => {
  const points = Array.from({ length: 21 }, () => ({ x: 0.3, y: 0.4, z: 0 }));
  const recognizeForVideo = vi.fn().mockReturnValue({ landmarks: [points, points],
    handedness: [[{ categoryName: "Left" }], [{ categoryName: "Right" }]], gestures: [[], []] });
  mocks.gesture.mockResolvedValue({ recognizeForVideo, close: vi.fn() });
  mocks.face.mockResolvedValue({ detectForVideo: () => ({ faceLandmarks: [] }), close: vi.fn() });
  mocks.pose.mockResolvedValue({ detectForVideo: () => ({ landmarks: [] }), close: vi.fn() });
  const { VisionEngine, taskHandedness } = await import("../lib/vision-engine");
  const engine = await VisionEngine.create(); const source = {} as HTMLVideoElement;
  expect(engine.process(source, 100).hands.map(hand => hand.handedness)).toEqual(["Left", "Right"]);
  expect(recognizeForVideo).toHaveBeenCalledWith(source, 100);
  expect(taskHandedness("unexpected")).toBe("Unknown"); engine.close();
});
