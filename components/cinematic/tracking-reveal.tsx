import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useNearViewport } from "./motion";

export function TrackingReveal({ active }: { active: boolean }) {
  const [tracking, setTracking] = useState(false);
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
        <Image src="/art/signing-study.webp" width={1152} height={768}
          alt="A signer facing the camera with an open hand held near her chest." unoptimized />
        <Image src="/art/signing-landmarks.webp" width={1152} height={768} ref={overlay} className="cine-reveal-overlay"
          alt={tracking ? "A hand skeleton over the signer’s raised palm, with 21 joint points and a dotted motion path." : ""}
          aria-hidden={!tracking} unoptimized />
        {near && !tracking && <canvas className="cine-reveal-canvas" ref={canvas} aria-hidden="true" />}
        <span className="cine-reveal-label" aria-hidden="true">{tracking ? "LANDMARK VIEW" : "CAMERA VIEW"}</span>
      </div>
      <figcaption>
        <span>Illustrative tracking study</span>
        <button className="cine-quiet" type="button" aria-controls="tracking-plate" aria-pressed={tracking}
          onClick={() => setTracking(show => !show)}>Show landmarks</button>
      </figcaption>
    </figure>
  );
}
