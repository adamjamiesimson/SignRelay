import Image from "next/image";
import { useEffect, useRef, type RefObject } from "react";
import { useNearViewport } from "./motion";
import { BONES, HAND } from "./hand-geometry";

type Props = { active: boolean; hero: RefObject<HTMLElement | null>; landmarks?: boolean };
const projectX = (index: number) => 50 + HAND[index][0] * 46;
const projectY = (index: number) => 50 - HAND[index][1] * 46;

export function ParticleHand({ active, hero, landmarks }: Props) {
  const plate = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const near = useNearViewport(plate, active);
  const manual = landmarks !== undefined;
  useEffect(() => {
    const surface = canvas.current, scene = plate.current, section = hero.current;
    if (!near || !surface || !scene || !section) return;
    let aborted = false;
    let dispose: (() => void) | undefined;
    const frame = requestAnimationFrame(() => {
      void import("./particle-scene").then(({ mountParticles }) => {
        if (!aborted) dispose = mountParticles(surface, scene, section, manual);
      }).catch(() => {});
    });
    return () => {
      aborted = true;
      cancelAnimationFrame(frame);
      dispose?.();
    };
  }, [hero, manual, near]);

  return (
    <figure className="cine-hand" ref={plate} data-landmark-view={manual ? landmarks : undefined}>
      <div className="cine-hand-grid" aria-hidden="true"><i /><i /><i /><i /></div>
      <span className="cine-hand-cross" aria-hidden="true" />
      <div className="cine-hand-orbit" aria-hidden="true"><i /><i /></div>
      <Image src="/art/particle-hand.webp" alt="" className="cine-hand-poster" width={728} height={728}
        loading="eager" fetchPriority="high" unoptimized />
      {near && <canvas ref={canvas} className="cine-hand-canvas" aria-hidden="true" />}
      {landmarks && <svg className="cine-hand-diagram" viewBox="0 0 100 100" role="img" aria-label="A diagram showing 21 hand landmarks and their connections">
        {BONES.map(([a, b]) => <line key={`${a}-${b}`} x1={projectX(a)} y1={projectY(a)} x2={projectX(b)} y2={projectY(b)} />)}
        {HAND.map((_, index) => <circle key={index} cx={projectX(index)} cy={projectY(index)} r={1.15} />)}
      </svg>}
      <span className="cine-hand-annotation" aria-hidden="true"><i />21 LANDMARKS</span>
      <figcaption><span aria-hidden="true" />Illustrative hand model</figcaption>
    </figure>
  );
}
