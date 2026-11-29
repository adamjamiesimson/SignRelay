import Image from "next/image";
import { useEffect, useRef, type RefObject } from "react";
import { useNearViewport } from "./motion";

export function ParticleHand({ active, hero }: { active: boolean; hero: RefObject<HTMLElement | null> }) {
  const plate = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const near = useNearViewport(plate, active);
  useEffect(() => {
    const surface = canvas.current, scene = plate.current, section = hero.current;
    if (!near || !surface || !scene || !section) return;
    let aborted = false;
    let dispose: (() => void) | undefined;
    const frame = requestAnimationFrame(() => {
      void import("./particle-scene").then(({ mountParticles }) => {
        if (!aborted) dispose = mountParticles(surface, scene, section);
      }).catch(() => {});
    });
    return () => {
      aborted = true;
      cancelAnimationFrame(frame);
      dispose?.();
    };
  }, [hero, near]);

  return (
    <figure className="cine-hand" ref={plate}>
      <div className="cine-hand-grid" aria-hidden="true"><i /><i /><i /><i /></div>
      <span className="cine-hand-cross" aria-hidden="true" />
      <div className="cine-hand-orbit" aria-hidden="true"><i /><i /></div>
      <Image src="/art/particle-hand.webp" alt="" className="cine-hand-poster" width={728} height={728}
        loading="eager" fetchPriority="high" unoptimized />
      {near && <canvas ref={canvas} className="cine-hand-canvas" aria-hidden="true" />}
      <span className="cine-hand-annotation" aria-hidden="true"><i />21 LANDMARKS</span>
      <figcaption><span aria-hidden="true" />Illustrative hand model</figcaption>
    </figure>
  );
}
