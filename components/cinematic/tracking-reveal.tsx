import Image from "next/image";
import { useEffect, useRef } from "react";
import { BONES, HAND } from "./hand-geometry";
import { useNearViewport } from "./motion";

// Draw the same open hand at three moments along a wrist arc.
function study(lit: boolean) {
  const poses = [[152, 299, -27], [304, 253, 0], [449, 299, 28]];
  const frames = poses.map(([cx, cy, angle], index) => {
    const points = HAND.map(([x, y]) => [x * 167, (-y - .51) * 167]);
    const lines = BONES.map(([a, b]) =>
      `<path d="M${points[a]} L${points[b]}"/>`).join("");
    const joints = points.map(([x, y]) =>
      `<circle cx="${x}" cy="${y}" r="${lit ? 4 : 2.5}" fill="${lit ? "#fffef0" : "#95b5aa"}"/>`).join("");
    return `<g transform="translate(${cx} ${cy + 40}) rotate(${angle})" opacity="${lit ? 1 : index === 1 ? .82 : .27}" stroke="${lit ? "#80ffce" : "#81ab9c"}" stroke-width="${lit ? 2.8 : 1.3}">${lines}${joints}</g>`;
  }).join("");
  const trails = [0, 6, 12].map(offset =>
    `<path d="M42 ${148 + offset} Q300 ${-18 + offset} 548 ${148 + offset}" stroke="#a8ffda" opacity="${lit ? .86 - offset / 20 : .12}" />`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 600 400" fill="none"><rect width="600" height="400" fill="#090d0d"/>${trails}${frames}<path d="M152 339 Q304 247 449 339" stroke="#98e8ca" stroke-dasharray="3 6"/></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

const outline = study(false);
const illuminated = study(true);

export function TrackingReveal({ active, tracking }: { active: boolean; tracking: boolean }) {
  const figure = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLImageElement>(null);
  const near = useNearViewport(figure, active);
  useEffect(() => {
    const surface = canvas.current, image = overlay.current;
    if (!near || tracking || !surface || !image) return;
    let aborted = false;
    let dispose: (() => void) | undefined;
    void import("./fluid-scene").then(({ mountFluid }) => {
      if (!aborted) dispose = mountFluid(surface, image);
    }).catch(() => {});
    return () => { aborted = true; dispose?.(); };
  }, [near, tracking]);

  return (
    <figure className="cine-reveal" ref={figure}>
      <div className="cine-reveal-plate" id="tracking-plate" data-tracking={tracking}>
        <Image src={outline} width={1200} height={800} unoptimized
          alt="Three positions of an open hand tracing an arc from left to right." />
        <Image src={illuminated} width={1200} height={800} ref={overlay} className="cine-reveal-overlay"
          alt="" unoptimized />
        {near && !tracking && <canvas className="cine-reveal-canvas" ref={canvas} aria-hidden="true" />}
      </div>
    </figure>
  );
}
