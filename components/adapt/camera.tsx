"use client";

import { useEffect, useRef, useState } from "react";
import { AslV3Tracker } from "@/lib/asl-v3-tracker";
import type { VisionFrame } from "@/lib/vision-types";
import styles from "./adapt.module.css";

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const HINTS = { hands: "Bring your hands into view.", idle: "Ready. Raise your hands and sign.", moving: "Following your sign…", ready: "Got it." };

/** Camera, hand tracking and an overlay, for the lab and the trial. The app has its own. */
export function Camera({ onFrame, onStop, onReady }: { onFrame: (frame: VisionFrame) => keyof typeof HINTS; onStop: () => void; onReady: (ready: boolean) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);
  const [hideVideo, setHideVideo] = useState(false);
  const [hint, setHint] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!on) return;
    const element = video.current!, abort = new AbortController();
    let stream: MediaStream | null = null, tracker: AslV3Tracker | null = null, handle = 0;
    const stop = (problem: string) => { setError(problem); setOn(false); };
    const run = async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot open a camera here.");
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      if (abort.signal.aborted) { stream.getTracks().forEach(track => track.stop()); return; }
      stream.getVideoTracks()[0].addEventListener("ended", () => stop("The camera was disconnected."), { once: true });
      element.srcObject = stream;
      await element.play();
      setHint("Loading hand tracking…");
      tracker = await AslV3Tracker.create({ signal: abort.signal,
        onFrame: frame => { draw(canvas.current, element, frame.aslV3Features); setHint(HINTS[onFrame(frame)]); },
        onError: (reason, fatal) => { if (fatal) stop(reason.message); } });
      if (abort.signal.aborted) { tracker.close(); return; }
      onReady(true);
      const tick = () => { tracker!.schedule(element, performance.now()); handle = requestAnimationFrame(tick); };
      tick();
    };
    run().catch(reason => { if (!abort.signal.aborted) stop(reason instanceof DOMException && reason.name === "NotAllowedError" ? "Camera access was refused. Allow it in your browser’s site settings." : `The camera could not start: ${(reason as Error).message}`); });
    const surface = canvas.current;
    return () => {
      abort.abort(); cancelAnimationFrame(handle); tracker?.close();
      stream?.getTracks().forEach(track => track.stop());
      element.srcObject = null;
      surface?.getContext("2d")?.clearRect(0, 0, surface.width, surface.height);
      onReady(false); onStop(); setHint("");
    };
  }, [on, onFrame, onStop, onReady]);

  return (
    <div>
      <div className={styles.camera}>
        <video ref={video} playsInline muted data-hidden={hideVideo} aria-label="Camera preview" />
        <canvas ref={canvas} aria-hidden="true" />
        {!on && <button type="button" className="button primary" onClick={() => { setError(""); setOn(true); }}>Start camera</button>}
      </div>
      <div className={styles.cameraRow}>
        <span role="status">{hint}</span>
        {on && <>
          <label><input type="checkbox" checked={hideVideo} onChange={event => setHideVideo(event.target.checked)} /> Show hand points only</label>
          <button type="button" className="button ghost small" onClick={() => setOn(false)}>Stop camera</button>
        </>}
      </div>
      {error && <p className="notice error" role="alert">{error}</p>}
    </div>
  );
}

function draw(canvas: HTMLCanvasElement | null, video: HTMLVideoElement, features: Float32Array | undefined) {
  const context = canvas?.getContext("2d");
  if (!canvas || !context || !video.videoWidth) return;
  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) { canvas.width = video.videoWidth; canvas.height = video.videoHeight; }
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (!features) return;
  const side = Math.max(canvas.width, canvas.height); // features are in units of the longer side
  const point = (index: number) => [features[index * 3] * side, features[index * 3 + 1] * side] as const;
  context.lineCap = "round";
  const line = (a: number, b: number) => {
    const [ax, ay] = point(a), [bx, by] = point(b);
    if (![ax, ay, bx, by].every(Number.isFinite)) return;
    context.beginPath(); context.moveTo(ax, ay); context.lineTo(bx, by); context.stroke();
  };
  context.strokeStyle = "rgba(255,255,255,.55)"; context.lineWidth = side / 160;
  // Shoulders, elbows and wrists in the V3 pose order [0,2,5,7,8,9,10,11,12,13,14,15,16].
  for (const [a, b] of [[7, 8], [7, 9], [9, 11], [8, 10], [10, 12]]) line(42 + a, 42 + b);
  context.strokeStyle = "#fff"; context.lineWidth = side / 220;
  for (const hand of [0, 21]) for (const [a, b] of BONES) line(hand + a, hand + b);
}
