"use client";

import { useEffect, useRef } from "react";
import type { MotionTrace } from "@/lib/motion-trace";
import { fitCanvas, useCanvasColours, useFrames, useReducedMotion } from "./use-motion";

const NAMES = ["--signal-1", "--signal-2", "--signal-3", "--line-2"] as const;

/** The SignRelay line: flat at rest, shaped by the movement in `trace` while
 * someone signs. Purely visual; the words beside it carry the meaning. */
export function RelayLine({ trace, live, className = "" }: { trace: MotionTrace; live: boolean; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const { colours, version } = useCanvasColours(ref, NAMES);

  const draw = (now: number) => {
    const canvas = ref.current;
    if (!canvas) return;
    const { context, width, height } = fitCanvas(canvas);
    if (!context || !width) return;
    const middle = height / 2, reach = height / 2 - 5;
    context.lineCap = context.lineJoin = "round";
    context.lineWidth = live ? 3 : 1.5;
    const gradient = context.createLinearGradient(0, 0, width, 0);
    gradient.addColorStop(0, colours.current["--signal-1"] || "#0a6fc0");
    gradient.addColorStop(0.6, colours.current["--signal-2"] || "#17b9e6");
    gradient.addColorStop(1, colours.current["--signal-3"] || "#2ad7a8");
    context.strokeStyle = live ? gradient : colours.current["--line-2"] || "#999";
    const end = width - 5;
    const points = live && !reduced ? trace.points(now).map(({ x, y }) => ({ x: x * end, y: middle - y * reach })).filter(point => point.x > 3) : [];
    context.beginPath();
    // A trace that began inside the window grows out of the resting line; an older one runs off the edge.
    const older = points.length > 0 && points[0].x < 12;
    context.moveTo(live ? 3 : 0, older ? points[0].y : middle);
    if (points.length) {
      if (!older) context.lineTo(points[0].x, middle);
      for (let i = 0; i < points.length - 1; i++) {
        const next = points[i + 1];
        context.quadraticCurveTo(points[i].x, points[i].y, (points[i].x + next.x) / 2, (points[i].y + next.y) / 2);
      }
      const last = points[points.length - 1];
      context.lineTo(last.x, last.y);
      context.lineTo(end, last.y);
      context.stroke();
      dot(context, end, last.y, colours.current["--signal-3"]);
    } else {
      context.lineTo(live ? end : width, middle);
      context.stroke();
      if (live) dot(context, end, middle, colours.current["--signal-3"]);
    }
  };

  useFrames(ref, live && !reduced, draw);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const still = () => draw(performance.now());
    still();
    const observer = new ResizeObserver(still);
    observer.observe(canvas);
    return () => observer.disconnect();
  // The still line only changes with these.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, reduced, version]);

  return <canvas ref={ref} className={`relay-line ${className}`} aria-hidden="true" />;
}

function dot(context: CanvasRenderingContext2D, x: number, y: number, colour: string) {
  context.beginPath();
  context.arc(x, y, 4.5, 0, Math.PI * 2);
  context.fillStyle = colour || "#2ad7a8";
  context.fill();
}
