"use client";

import { useEffect, useRef } from "react";
import { drawHand } from "@/lib/hand-drawing";
import { landmarks, mixFrame, REST, SIGNS, skeleton, type HandFrame, type SignName } from "@/lib/hand-figure";
import type { MotionTrace } from "@/lib/motion-trace";
import { fitCanvas, useCanvasColours, useFrames, useReducedMotion } from "./use-motion";

const NAMES = ["--hand-ink", "--hand-fill", "--signal-2"] as const;
const RISE = 620, HOLD = 260, SETTLE = 700, PAUSE = 1300;
export type DemoPhase = "signing" | "suggested" | "added";

type Props = {
  /** Signs shown one after another. */
  signs: readonly SignName[];
  playing?: boolean;
  /** Draws the 21 tracked points over the hand. */
  points?: boolean;
  trace?: MotionTrace;
  onPhase?: (sign: SignName, phase: DemoPhase) => void;
  label: string;
  className?: string;
};

const cycle = (sign: SignName) => RISE + HOLD + SIGNS[sign].seconds * 1000 + SETTLE + PAUSE;
const ease = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2; };

/** An illustrated hand performing signs. A drawing with authored motion: never
 * camera output, and always presented as a demonstration. */
export function SigningHand({ signs, playing = true, points = false, trace, onPhase, label, className = "" }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const { colours, version } = useCanvasColours(ref, NAMES);
  const state = useRef({ index: 0, elapsed: 0, last: 0, phase: "" });
  const key = signs.join();
  useEffect(() => { state.current = { index: 0, elapsed: 0, last: 0, phase: "" }; }, [key]);

  const paint = (frame: HandFrame, head: number) => {
    const canvas = ref.current;
    if (!canvas) return;
    const { context, width, height } = fitCanvas(canvas);
    if (!context || !width) return;
    const ink = colours.current["--hand-ink"] || "#10171b", fill = colours.current["--hand-fill"] || "#fff";
    // A square drawing area centred in whatever box it is given.
    const size = Math.min(width, height * 1.02);
    const scale = size * (head > 0 ? 0.25 : 0.31) ;
    context.save();
    context.translate((width - size) / 2, height - size * 0.985);
    const line = Math.max(2, size * 0.0085);
    if (head > 0.01) drawBust(context, size, line, ink, fill, head);
    drawHand(context, frame, size, size, scale, { ink, fill, line, points: colours.current["--signal-2"], pointAlpha: points ? 1 : 0 });
    context.restore();
  };

  const draw = (now: number) => {
    const s = state.current;
    const sign = signs[s.index % signs.length], next = signs[(s.index + 1) % signs.length];
    const step = s.last ? Math.min(64, now - s.last) : 0;
    s.last = now;
    s.elapsed += step;
    const demo = SIGNS[sign], perform = demo.seconds * 1000;
    const t = s.elapsed;
    const first = demo.frame(0), last = demo.frame(1);
    // The figure must not change scale while a sign is on screen.
    const rest = demo.needsHead ? { ...REST, place: { ...REST.place, x: 0.8, y: 0.86 } } : REST;
    let frame: HandFrame, phase: DemoPhase;
    if (t < RISE) { frame = mixFrame(rest, first, ease(t / RISE)); phase = "signing"; }
    else if (t < RISE + HOLD) { frame = first; phase = "signing"; }
    else if (t < RISE + HOLD + perform) { frame = demo.frame((t - RISE - HOLD) / perform); phase = "signing"; }
    else if (t < RISE + HOLD + perform + SETTLE) { frame = mixFrame(last, rest, ease((t - RISE - HOLD - perform) / SETTLE)); phase = "suggested"; }
    else { frame = rest; phase = t < RISE + HOLD + perform + SETTLE + PAUSE * 0.35 ? "suggested" : "added"; }
    if (`${s.index}${phase}` !== s.phase) { s.phase = `${s.index}${phase}`; onPhase?.(sign, phase); }
    // Heads fade in and out between signs instead of popping.
    const enter = Math.min(1, t / 350), leave = Math.min(1, (cycle(sign) - t) / 350);
    const head = demo.needsHead ? Math.min(signs.length > 1 ? enter : 1, signs.length > 1 ? leave : 1) : 0;
    paint(frame, demo.needsHead ? Math.max(0.011, head) : 0);
    if (trace) {
      const all = landmarks(skeleton(frame));
      const sum = all.reduce((acc, [x, y]) => [acc[0] + x, acc[1] + y], [0, 0]);
      const quiet = t < RISE || t > RISE + HOLD + perform + SETTLE;
      trace.push(now, quiet && t > RISE ? null : frame.place.x + (sum[0] / 21) * 0.3, frame.place.y - (sum[1] / 21) * 0.3);
    }
    if (t >= cycle(sign)) { s.index = (s.index + 1) % signs.length; s.elapsed = 0; if (next === sign) s.phase = ""; }
  };

  useFrames(ref, playing && !reduced, draw);
  useEffect(() => {
    if (playing && !reduced) return;
    const canvas = ref.current;
    if (!canvas) return;
    const demo = SIGNS[signs[0]];
    const still = () => paint(demo.frame(demo.needsHead ? 0.4 : 0), demo.needsHead ? 1 : 0);
    still();
    onPhase?.(signs[0], "added");
    const observer = new ResizeObserver(still);
    observer.observe(canvas);
    return () => observer.disconnect();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, reduced, key, version, points]);

  return <canvas ref={ref} className={`signing-hand ${className}`} role="img" aria-label={label} />;
}

/** A head-and-shoulders outline, only where a sign is placed against the head. */
function drawBust(context: CanvasRenderingContext2D, size: number, line: number, ink: string, fill: string, alpha: number) {
  context.save();
  context.globalAlpha = alpha;
  context.lineWidth = line;
  context.lineJoin = context.lineCap = "round";
  context.strokeStyle = ink;
  context.fillStyle = fill;
  const x = (value: number) => value * size, y = (value: number) => value * size;
  context.beginPath();
  context.moveTo(x(0.08), y(1.05));
  context.bezierCurveTo(x(0.09), y(0.84), x(0.2), y(0.8), x(0.35), y(0.765));
  context.lineTo(x(0.36), y(0.66));
  context.lineTo(x(0.54), y(0.66));
  context.lineTo(x(0.55), y(0.765));
  context.bezierCurveTo(x(0.7), y(0.8), x(0.81), y(0.84), x(0.82), y(1.05));
  context.fill();
  context.stroke();
  context.beginPath();
  context.moveTo(x(0.3), y(0.42));
  context.bezierCurveTo(x(0.29), y(0.22), x(0.61), y(0.22), x(0.6), y(0.42));
  context.bezierCurveTo(x(0.6), y(0.58), x(0.53), y(0.71), x(0.45), y(0.71));
  context.bezierCurveTo(x(0.37), y(0.71), x(0.3), y(0.58), x(0.3), y(0.42));
  context.fill();
  context.stroke();
  context.restore();
}
