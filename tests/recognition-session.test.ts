import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RecognitionSession } from "../lib/recognition-session";
import type { WorkerInput, WorkerMessage } from "../lib/vision-types";

class FakeWorker {
  onmessage: ((event: MessageEvent<WorkerMessage>) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  postMessage = vi.fn<(message: WorkerInput) => void>();
  terminate = vi.fn();
  frames() { return this.postMessage.mock.calls.map(([message]) => message).filter(message => message.type === "frame"); }
  acknowledge(frame = this.frames().at(-1)!, preparing = false) {
    this.onmessage?.({ data: { type: "analysis", session: frame.session, frameId: frame.frameId,
      state: "listening", candidate: null, confidence: 0, bufferSize: 1, preparing,
    } } as MessageEvent<WorkerMessage>);
  }
}

let workers: FakeWorker[], session: RecognitionSession;
const onMessage = vi.fn(), onStatus = vi.fn();
const send = (timestamp: number) => session.postMessage({ type: "frame", frame: { timestamp, hands: [], face: [], pose: [] } });
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  workers = [];
  session = new RecognitionSession(() => { const worker = new FakeWorker(); workers.push(worker); return worker; }, onMessage, onStatus);
});
afterEach(() => { session.terminate(); vi.useRealTimers(); });

describe("ongoing recognition sessions", () => {
  it("bounds a stalled camera queue and resumes using the latest frame", () => {
    for (let index = 0; index < 1000; index++) send(index * 50);
    expect(workers[0].frames()).toHaveLength(1);
    workers[0].acknowledge();
    expect(workers[0].frames()).toHaveLength(2);
    expect(workers[0].frames()[1].frame.timestamp).toBe(49950);
    workers[0].acknowledge();
    send(50000);
    expect(workers[0].frames()).toHaveLength(3);
  });
  it("does not mistake a model that is still starting for a hung worker, but gives up in the end", () => {
    send(1); workers[0].acknowledge(undefined, true);
    send(2); vi.advanceTimersByTime(60000);
    expect(workers).toHaveLength(1);
    workers[0].acknowledge(undefined, true); send(3); vi.advanceTimersByTime(90000);
    expect(workers).toHaveLength(2);
  });
  it("waits for a model that loads ahead of the first frame only once the worker says that it does", () => {
    session.postMessage({ type: "prepare", timestamp: 1 });
    send(1); vi.advanceTimersByTime(8000);
    expect(workers).toHaveLength(2); // It never answered at all.
    session.postMessage({ type: "prepare", timestamp: 2 });
    workers[1].onmessage?.({ data: { type: "preparing", session: 0 } } as MessageEvent<WorkerMessage>);
    send(2); vi.advanceTimersByTime(60000);
    expect(workers).toHaveLength(2);
    workers[1].acknowledge(); send(3); vi.advanceTimersByTime(8000);
    expect(workers).toHaveLength(3);
  });
  it("restarts a hung worker with the selected language and saved templates", () => {
    const templates = [{ id: "saved", language: "bsl" as const, gloss: "HELLO", text: "Hello", createdAt: 1, frames: [[1]] }];
    session.postMessage({ type: "templates", language: "bsl", templates });
    send(1);
    vi.advanceTimersByTime(8000);
    expect(workers[0].terminate).toHaveBeenCalledOnce();
    expect(workers).toHaveLength(2);
    expect(workers[1].postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "templates", language: "bsl", templates }));
    send(9000);
    workers[1].acknowledge();
    expect(onMessage).toHaveBeenCalledOnce();
    expect(onStatus).toHaveBeenLastCalledWith({ state: "running", message: "" });
  });
  it.each(["onerror", "onmessageerror"] as const)("recovers after %s without clearing previous transcript messages", event => {
    send(1); workers[0].acknowledge();
    workers[0][event]?.();
    expect(workers).toHaveLength(2);
    send(50); workers[1].acknowledge();
    expect(onMessage).toHaveBeenCalledTimes(2);
  });
  it("drops late output from an old worker and old language session", () => {
    send(1);
    const oldWorkerMessage = workers[0].onmessage!;
    const oldFrame = workers[0].frames()[0];
    session.postMessage({ type: "templates", language: "isl", templates: [] });
    oldWorkerMessage({ data: { type: "confirmed", session: oldFrame.session, text: "Old", gloss: "OLD", confidence: 0.9, timestamp: 1 } } as MessageEvent<WorkerMessage>);
    expect(onMessage).not.toHaveBeenCalled();
    workers[0].onerror?.();
    oldWorkerMessage({ data: { type: "confirmed", session: oldFrame.session, text: "Old", gloss: "OLD", confidence: 0.9, timestamp: 1 } } as MessageEvent<WorkerMessage>);
    expect(onMessage).not.toHaveBeenCalled();
  });
  it("forwards a current V3.1 suggestion without acknowledging a frame, and drops it after reset", () => {
    session.postMessage({ type: "templates", language: "asl", aslEngine: "v3.1", templates: [] });
    send(50);
    const frame = workers[0].frames()[0];
    const data = { type: "suggestion", session: frame.session, source: "model", text: "Thanks", gloss: "THANK-YOU", confidence: 0.9, timestamp: 1 } as const;
    workers[0].onmessage?.({ data } as MessageEvent<WorkerMessage>);
    expect(onMessage).toHaveBeenCalledOnce();
    expect(onMessage).toHaveBeenCalledWith(data);
    expect(session.stats.answered).toBe(0);
    session.postMessage({ type: "reset" });
    workers[0].onmessage?.({ data } as MessageEvent<WorkerMessage>);
    expect(onMessage).toHaveBeenCalledOnce();
  });
  it("resets queued frames when the camera pauses, without false watchdog restarts", () => {
    send(1); send(50);
    session.postMessage({ type: "reset" });
    vi.advanceTimersByTime(60000);
    expect(workers).toHaveLength(1);
    send(60050);
    workers[0].acknowledge();
    expect(onMessage).toHaveBeenCalledOnce();
  });
  it("recovers a model timeout even when the worker still responds to frames", () => {
    send(1);
    workers[0].onmessage?.({ data: { type: "fault", session: workers[0].frames()[0].session, message: "Model timed out" } } as MessageEvent<WorkerMessage>);
    expect(workers).toHaveLength(2);
    expect(workers[0].terminate).toHaveBeenCalledOnce();
  });
  it("limits automatic restarts and allows an explicit retry", () => {
    for (let attempt = 0; attempt < 3; attempt++) workers.at(-1)!.onerror?.();
    expect(workers).toHaveLength(3);
    expect(onStatus).toHaveBeenLastCalledWith(expect.objectContaining({ state: "failed" }));
    send(1);
    vi.advanceTimersByTime(20000);
    expect(workers).toHaveLength(3);
    session.restart();
    expect(workers).toHaveLength(4);
    send(21000); workers[3].acknowledge();
    expect(onMessage).toHaveBeenCalledOnce();
  });
  it("reports its state and counts every recovery attempt for the ?perf readout", () => {
    expect(session.state).toBe("running");
    expect(session.stats.recoveries).toBe(0);
    workers[0].onerror?.();
    expect(session.state).toBe("recovering");
    send(1); workers[1].acknowledge();
    expect(session.state).toBe("running");
    workers[1].onerror?.(); workers[2].onerror?.();
    expect(session.state).toBe("failed");
    expect(session.stats.recoveries).toBe(3);
    session.resetStats();
    expect(session.stats.recoveries).toBe(0);
  });
  it("does not restart or post after the session is closed", () => {
    send(1);
    session.terminate();
    vi.advanceTimersByTime(60000);
    send(61000); session.restart();
    expect(workers).toHaveLength(1);
    expect(workers[0].terminate).toHaveBeenCalledOnce();
    expect(workers[0].frames()).toHaveLength(1);
  });
});

describe("?perf session counters", () => {
  it("counts offered, forwarded, replaced and answered frames and the forwarded frame's queue wait", () => {
    send(0);
    for (let index = 1; index <= 4; index++) { vi.advanceTimersByTime(50); send(index * 50); }
    expect(session.stats).toMatchObject({ offered: 5, forwarded: 1, replaced: 3, answered: 0, lastQueueAgeMs: 0 });
    vi.advanceTimersByTime(30);
    workers[0].acknowledge(workers[0].frames()[0]);
    expect(session.stats).toMatchObject({ offered: 5, forwarded: 2, replaced: 3, answered: 1, lastQueueAgeMs: 30 });
    session.resetStats();
    expect(session.stats).toEqual({ offered: 0, forwarded: 0, replaced: 0, answered: 0, lastQueueAgeMs: null, recoveries: 0 });
  });
});
