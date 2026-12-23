import type { VisionFrame } from "./vision-types";

/** The recent movement of the tracked hands as one number over time. It draws
 * the live line; recognition never reads it. */
export class MotionTrace {
  private samples: { at: number; value: number }[] = [];
  private restX = 0.5;
  private restY = 0.5;
  private seen = false;
  static readonly WINDOW_MS = 4500;

  push(at: number, x: number | null, y = 0) {
    if (x === null) { this.seen = false; this.add(at, 0); return; }
    if (!this.seen) { this.restX = x; this.restY = y; this.seen = true; }
    // Slow-moving average as the resting place, so holding still settles to flat.
    this.restX += (x - this.restX) * 0.12;
    this.restY += (y - this.restY) * 0.12;
    const value = (this.restY - y) * 6 + (x - this.restX) * 3.5;
    this.add(at, Math.max(-1, Math.min(1, value)));
  }
  pushFrame(frame: Pick<VisionFrame, "timestamp" | "hands">, at = frame.timestamp) {
    const points = frame.hands.flatMap(hand => hand.landmarks);
    if (!points.length) { this.push(at, null); return; }
    this.push(at, points.reduce((sum, p) => sum + p.x, 0) / points.length, points.reduce((sum, p) => sum + p.y, 0) / points.length);
  }
  clear() { this.samples = []; this.seen = false; }
  private add(at: number, value: number) {
    this.samples.push({ at, value });
    const oldest = at - MotionTrace.WINDOW_MS - 500;
    while (this.samples.length && this.samples[0].at < oldest) this.samples.shift();
  }
  /** Points from oldest (x 0) to now (x 1), y −1 to 1. */
  points(now: number): { x: number; y: number }[] {
    return this.samples.filter(sample => sample.at >= now - MotionTrace.WINDOW_MS && sample.at <= now)
      .map(sample => ({ x: 1 - (now - sample.at) / MotionTrace.WINDOW_MS, y: sample.value }));
  }
}
