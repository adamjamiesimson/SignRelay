import { describe, expect, it, vi } from "vitest";
import { MemoryBackend } from "../lib/adapt/backend";
import { packClip, type LandmarkClip } from "../lib/adapt/clip";
import { AdaptSession } from "../lib/adapt/session";
import { AdaptStore } from "../lib/adapt/store";
import type { VisionFrame } from "../lib/vision-types";
import { syntheticClip } from "./fixtures/adapt-clips";
import { adaptPort as port } from "./fixtures/adapt-port";

const store = () => AdaptStore.open({ backend: new MemoryBackend(), legacy: null });
const frames = (clip: LandmarkClip, start = 0): VisionFrame[] => clip.map((features, i) => ({ timestamp: start + i * 1000 / 15, hands: [], face: [], pose: [], aslV3Features: features }));
const teach = async (target: AdaptStore, name: "circle" | "slide", language: "asl" | "bsl" = "asl") =>
  (await target.learn({ language, label: name, kind: "community" }, [1, 2, 3].map(seed => ({ clip: packClip(syntheticClip(name, seed)) })), "teach")).sign;

describe("AdaptSession", () => {
  it("finds a sign in a stream of frames and matches it", async () => {
    const data = await store(); const taught = await teach(data, "circle"); await teach(data, "slide");
    const session = new AdaptSession(data, "asl", () => port() as unknown as Worker);
    const result = new Promise<string>(resolve => session.onResult(item => resolve(item.recognition.personal[0].sign.id)));
    for (const frame of frames(syntheticClip("circle", 30, { rest: 14 }))) session.pushFrame(frame);
    expect(await result).toBe(taught.id);
    session.close();
  });
  it("sends takes to the teaching flow instead of recognising them, and learns nothing by itself", async () => {
    const data = await store(), session = new AdaptSession(data, "asl", () => port() as unknown as Worker);
    const takes: LandmarkClip[] = [], results = vi.fn(); session.onResult(results);
    const stop = session.captureTakes(clip => takes.push(clip));
    for (const frame of frames(syntheticClip("circle", 1, { rest: 14 }))) session.pushFrame(frame);
    stop();
    expect(takes).toHaveLength(1);
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(results).not.toHaveBeenCalled(); expect(data.signs()).toEqual([]);
    session.close();
  });
  it("never joins movement from before and after a break in the picture", async () => {
    const data = await store(), session = new AdaptSession(data, "asl", () => port() as unknown as Worker), takes: LandmarkClip[] = [];
    session.captureTakes(clip => takes.push(clip));
    const all = frames(syntheticClip("circle", 1, { rest: 14 })), half = Math.floor(all.length / 4);
    all.forEach((frame, i) => session.pushFrame(i < half ? frame : { ...frame, timestamp: frame.timestamp + 5000 }));
    for (const clip of takes) expect(clip.length).toBeLessThan(all.length);
    expect(takes.length).toBeLessThanOrEqual(1);
    session.close();
  });
  it("says when the movement ended, so an app can drop a late answer", async () => {
    const data = await store(), session = new AdaptSession(data, "asl", () => port() as unknown as Worker);
    const { at, endedAt } = await session.recognise(syntheticClip("circle", 9));
    expect(endedAt).toBeLessThanOrEqual(at); expect(at - endedAt).toBeLessThan(2500);
    session.close();
  });
  it("uses a newly taught sign at once and only in its own language", async () => {
    const data = await store(), asl = new AdaptSession(data, "asl", () => port() as unknown as Worker), bsl = new AdaptSession(data, "bsl", () => port() as unknown as Worker);
    await teach(data, "circle", "bsl");
    expect((await bsl.recognise(syntheticClip("circle", 9))).recognition.personal).toHaveLength(1);
    expect((await asl.recognise(syntheticClip("circle", 9))).recognition.personal).toHaveLength(0);
    asl.close(); bsl.close();
  });
  it("discards a result that arrives after a reset", async () => {
    const data = await store(); await teach(data, "circle");
    const session = new AdaptSession(data, "asl", () => port() as unknown as Worker), results = vi.fn(); session.onResult(results);
    const pending = session.recognise(syntheticClip("circle", 9)); session.reset(); await pending;
    expect(results).not.toHaveBeenCalled(); expect(session.observation).toBeNull();
    session.close();
  });
  it("passes on another recogniser's result for languages without V3.1", async () => {
    const data = await store(), session = new AdaptSession(data, "bsl", () => port() as unknown as Worker);
    session.setGeneralSource(() => ({ label: "HOME", accepted: true, confidence: null, alternatives: [] }));
    expect((await session.recognise(syntheticClip("circle", 9))).recognition.decision).toMatchObject({ outcome: "suggest", reason: "general", choice: { label: "HOME" } });
    session.close();
  });
  it("restarts once after a crash, then reports failure without throwing", async () => {
    const data = await store(), ports = [port(), port({ silent: true })];
    let created = 0;
    const session = new AdaptSession(data, "asl", () => ports[created++] as unknown as Worker);
    await vi.waitFor(() => expect(session.status.state).toBe("ready"));
    ports[0].onerror?.({} as ErrorEvent);
    expect(created).toBe(2); expect(ports[0].terminate).toHaveBeenCalled();
    ports[1].onerror?.({} as ErrorEvent);
    expect(created).toBe(2); expect(session.status.state).toBe("failed");
    await expect(session.recognise(syntheticClip("circle", 1))).rejects.toThrow(/not running/);
    expect(session.pushFrame(frames(syntheticClip("circle", 1))[0]).reason).toBeTruthy();
    session.close();
  });
});
