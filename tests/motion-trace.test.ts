import { describe, expect, it } from "vitest";
import { MotionTrace } from "../lib/motion-trace";
import { brightness } from "../components/workspace/use-low-light";

const hand = (x: number, y: number) => ({ hands: [{ landmarks: Array.from({ length: 21 }, () => ({ x, y, z: 0 })) }] }) as never as { timestamp: number; hands: never[] };

describe("movement line", () => {
  it("is flat without a hand and while a hand rests", () => {
    const trace = new MotionTrace();
    for (let t = 0; t < 2000; t += 50) trace.pushFrame({ timestamp: t, hands: [] });
    expect(trace.points(2000).every(point => point.y === 0)).toBe(true);
    for (let t = 2000; t < 4000; t += 50) trace.pushFrame({ ...hand(0.5, 0.5), timestamp: t });
    expect(trace.points(4000).every(point => Math.abs(point.y) < 1e-9)).toBe(true);
  });
  it("rises when the hand rises, stays in range and forgets the past", () => {
    const trace = new MotionTrace();
    for (let t = 0; t <= 1000; t += 50) trace.pushFrame({ ...hand(0.5, 0.9 - t / 1500), timestamp: t });
    const points = trace.points(1000);
    expect(points.at(-1)!.y).toBeGreaterThan(0.3);
    expect(points.every(point => Math.abs(point.y) <= 1 && point.x >= 0 && point.x <= 1)).toBe(true);
    expect(trace.points(1000 + MotionTrace.WINDOW_MS + 1)).toEqual([]);
  });
});

it("measures brightness between black and white", () => {
  expect(brightness(new Uint8ClampedArray([0, 0, 0, 255]))).toBe(0);
  expect(brightness(new Uint8ClampedArray([255, 255, 255, 255]))).toBeCloseTo(255);
});
